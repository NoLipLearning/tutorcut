import type { Clip, ClipFade, Keyframe, Project } from "../types";
import { clipHold } from "./clip-hold";
import { diffPlan } from "./premiere-edits";
import type { TimelineToolPlan } from "./timeline-tool-edit";

/**
 * Stitch: put cut pieces back together. Pieces of one recording that continue each other and look the same become one
 * clip again. Neighbours with something cut out between them cannot be one clip, so they are grouped instead and still
 * select, move and delete as one.
 */
const TIME = 1e-3;

const FRAMING = new Set(["id", "trackId", "startTime", "duration", "inPoint", "outPoint", "keyframes", "fade", "automation", "metadata", "groupId", "markers", "emphasisAnimation", "holdTail"]);

/** Everything about a clip except where it sits, as text. Effect ids differ between pieces. */
function lookOf(clip: Clip): string {
  const plain = Object.entries(clip)
    .filter(([key, value]) => !FRAMING.has(key) && value !== undefined)
    .map(([key, value]) => [key, key === "effects" || key === "audioEffects" ? (value as Clip["effects"]).map(({ id: _i, metadata: _m, ...rest }) => rest) : value] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return JSON.stringify(plain);
}

/** Masks and particles that belong to a clip, without their own ids. */
function attached(project: Project, clipId: string): string {
  const strip = (items: ReadonlyArray<{ id: string; clipId?: string }> | undefined) =>
    (items ?? []).filter((item) => item.clipId === clipId).map(({ id: _i, clipId: _c, ...rest }) => rest);
  return JSON.stringify([strip(project.masks as never), strip(project.particleEffects as never)]);
}

function continues(project: Project, a: Clip, b: Clip): boolean {
  if (a.mediaId !== b.mediaId || clipHold(a) > 0 || Math.abs(a.startTime + a.duration - b.startTime) > TIME) return false;
  if (a.speedKeyframes?.length || a.freezeFrames?.length || a.objectRemoval || b.objectRemoval) return false;
  const image = project.mediaLibrary.items.find((item) => item.id === a.mediaId)?.type === "image";
  const joined = a.reversed ? Math.abs(b.outPoint - a.inPoint) : Math.abs(a.outPoint - b.inPoint);
  if (!image && joined > TIME) return false;
  return lookOf(a) === lookOf(b) && attached(project, a.id) === attached(project, b.id);
}

type Clock = { offset: number; duration: number };

function joinFades(a: Clip, b: Clip, duration: number): ClipFade | undefined {
  if (!a.fade && !b.fade) return undefined;
  const incoming: Clock = a.fade?.origin && a.fade.origin.fadeIn !== false ? a.fade.origin : { offset: 0, duration: a.duration };
  const origin = b.fade?.origin && b.fade.origin.fadeOut !== false ? (b.fade.origin.out ?? b.fade.origin) : { offset: 0, duration: b.duration };
  const outgoing: Clock = { offset: origin.offset - a.duration, duration: origin.duration };
  const fade = { fadeIn: a.fade?.fadeIn ?? 0, fadeOut: b.fade?.fadeOut ?? 0 };
  // Each fade counts from its own edge, so a start at 0 and an end at the clip's end need no clock.
  const plainIn = !fade.fadeIn || Math.abs(incoming.offset) < TIME;
  const plainOut = !fade.fadeOut || Math.abs(outgoing.offset + outgoing.duration - duration) < TIME;
  if (plainIn && plainOut) return fade;
  const clock = ({ offset, duration: length }: Clock): Clock => ({ offset, duration: length });
  return { ...fade, origin: { ...clock(incoming), out: clock(outgoing) } };
}

function joinKeys(a: Clip, b: Clip): Keyframe[] {
  const shifted = b.keyframes.map((key) => ({ ...key, time: key.time + a.duration }));
  const text = (keys: readonly Keyframe[]) =>
    JSON.stringify(keys.map(({ id: _i, ...key }) => ({ ...key, time: Math.round(key.time * 1000) })).sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1)));
  if (text(a.keyframes) === text(shifted)) return a.keyframes;
  const used = new Set(a.keyframes.map((key) => key.id));
  return [
    ...a.keyframes.filter((key) => key.time <= a.duration),
    ...shifted.filter((key) => key.time >= a.duration).map((key) => (used.has(key.id) ? { ...key, id: `${key.id}:joined` } : key)),
  ];
}

function joinAutomation(a: Clip, b: Clip): Clip["automation"] {
  if (!a.automation && !b.automation) return undefined;
  const lane = (name: "volume" | "pan", base: number) => {
    const first = a.automation?.[name], second = b.automation?.[name];
    if (!first && !second) return {};
    const flat = (duration: number) => [{ time: 0, value: base }, { time: duration, value: base }];
    const points = [
      ...(first?.length ? first : flat(a.duration)),
      ...(second?.length ? second : flat(b.duration)).map((point) => ({ ...point, time: point.time + a.duration })),
    ];
    // The split added a point on each side of the cut; one of the two is enough.
    return { [name]: points.filter((point, i) => i === 0 || Math.abs(point.time - points[i - 1].time) > 1e-6 || Math.abs(point.value - points[i - 1].value) > 1e-6) };
  };
  return { ...lane("volume", a.volume), ...lane("pan", 0) };
}

function join(a: Clip, b: Clip): Clip {
  const duration = a.duration + b.duration;
  const { fade: _f, automation: _a, holdTail: _h, ...rest } = a;
  const fade = joinFades(a, b, duration), automation = joinAutomation(a, b);
  const markers = [...(a.markers ?? []), ...(b.markers ?? []).filter((m) => !a.markers?.some((own) => own.time === m.time && own.label === m.label))];
  return {
    ...rest,
    duration,
    inPoint: Math.min(a.inPoint, b.inPoint),
    outPoint: a.reversed ? a.outPoint : Math.max(a.outPoint, b.outPoint),
    keyframes: joinKeys(a, b),
    ...(fade ? { fade } : {}),
    ...(automation ? { automation } : {}),
    ...(b.holdTail ? { holdTail: b.holdTail } : {}),
    ...(markers.length ? { markers } : {}),
  };
}

export function planStitch(project: Project, clipIds: readonly string[], groupId: string): TimelineToolPlan & { joined: number; grouped: number } {
  const wanted = new Set(clipIds);
  let joined = 0, grouped = 0;
  const gone = new Map<string, string>();
  const tracks = project.timeline.tracks.map((track) => {
    const chosen = track.clips.filter((clip) => wanted.has(clip.id)).sort((a, b) => a.startTime - b.startTime);
    if (chosen.length < 2) return track;
    if (track.locked) throw new Error("Unlock the target track before editing.");
    const pieces: Clip[] = [];
    let last: Clip | null = null;
    for (const clip of chosen) {
      // Transitions are effects at the cut: they keep the two sides apart.
      const divided = last && track.transitions.some((t) => (t.clipAId === last!.id || gone.get(t.clipAId) === last!.id) && t.clipBId === clip.id);
      if (last && !divided && continues(project, last, clip)) {
        gone.set(clip.id, last.id);
        last = join(last, clip);
        pieces[pieces.length - 1] = last;
        joined++;
      } else {
        last = clip;
        pieces.push(clip);
      }
    }
    if (pieces.length > 1) grouped += pieces.length;
    const byId = new Map(pieces.map((clip) => [clip.id, pieces.length > 1 ? { ...clip, groupId } : clip]));
    const target = (id: string) => gone.get(id) ?? id;
    return {
      ...track,
      clips: track.clips.filter((clip) => !gone.has(clip.id)).map((clip) => byId.get(clip.id) ?? clip),
      transitions: track.transitions.map((t) =>
        gone.has(t.clipAId) || (t.clipBId && gone.has(t.clipBId))
          ? { ...t, clipAId: target(t.clipAId), ...(t.clipBId ? { clipBId: target(t.clipBId) } : {}) }
          : t,
      ),
    };
  });
  if (!joined && !grouped) throw new Error("Select two or more pieces on the same track to stitch.");
  const work = { ...project, timeline: { ...project.timeline, tracks } } as Project;
  for (const field of ["masks", "particleEffects"] as const) {
    const items = project[field] as ReadonlyArray<{ clipId?: string }> | undefined;
    if (items?.some((item) => item.clipId && gone.has(item.clipId)))
      Object.assign(work, { [field]: items.filter((item) => !(item.clipId && gone.has(item.clipId))) });
  }
  return { ...diffPlan(project, work, "Stitch"), joined, grouped };
}
