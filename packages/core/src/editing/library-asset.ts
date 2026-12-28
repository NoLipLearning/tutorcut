/**
 * Things kept to use again: some clips of a project with everything they need, as a small project of its own, and the
 * way back into another project. Both are pure; the caller stores the files and commits the result as one undo step.
 */
import type { Clip, Keyframe, Track, Transition } from "../types/timeline";
import type { Project } from "../types/project";
import { GRAPHIC_LAYER_MEMBER_KEY } from "../graphic-templates/types";
import { scaleGraphicsToFrame, sameFrameSize } from "../graphic-templates/frame-scale";
import { ensureSequences, withNestProjection } from "../timeline/sequences";

type Overlay = { readonly id: string; readonly trackId: string; readonly startTime: number; readonly duration: number; readonly metadata?: { readonly [key: string]: unknown } };
const OVERLAYS = ["textClips", "shapeClips", "svgClips", "stickerClips"] as const;
type OverlayField = (typeof OVERLAYS)[number];
type Loose = Record<string, unknown>;

const overlaysOf = (project: Project, field: OverlayField): readonly Overlay[] => (project[field] ?? []) as unknown as readonly Overlay[];
const memberOf = (clip: { readonly metadata?: { readonly [key: string]: unknown } }): string | undefined => {
  const owner = clip.metadata?.[GRAPHIC_LAYER_MEMBER_KEY];
  return typeof owner === "string" ? owner : undefined;
};

/** The chosen clips as a project of their own that starts at 0. Null when nothing of them can be kept. */
export function takeLibraryAsset(source: Project, ids: Iterable<string>, name: string): Project | null {
  const project = ensureSequences(source), wanted = new Set(ids);
  // A graphic is only whole with all its parts.
  const graphics = (project.graphicInstances ?? []).filter((one) => wanted.has(one.id) || OVERLAYS.some((field) => overlaysOf(project, field).some((clip) => wanted.has(clip.id) && memberOf(clip) === one.id)));
  const graphicIds = new Set(graphics.map((one) => one.id));
  const takes = (clip: Overlay) => wanted.has(clip.id) || graphicIds.has(memberOf(clip) ?? "");
  const lanes = project.timeline.tracks.map((track) => ({ ...track, clips: track.clips.filter((clip) => wanted.has(clip.id)) }));
  const here = new Set(project.timeline.tracks.map((track) => track.id));
  const picked = OVERLAYS.map((field) => [field, overlaysOf(project, field).filter((clip) => here.has(clip.trackId) && takes(clip))] as const);
  const motions = (project.motionInstances ?? []).filter((one) => wanted.has(one.id));
  const all = [...lanes.flatMap((lane) => lane.clips), ...picked.flatMap(([, clips]) => clips), ...motions];
  if (!all.length) return null;
  const from = Math.min(...all.map((clip) => clip.startTime)), end = Math.max(...all.map((clip) => clip.startTime + clip.duration));
  const early = <T extends { readonly startTime: number }>(clip: T): T => ({ ...clip, startTime: Math.max(0, clip.startTime - from) });
  const used = new Set([...picked.flatMap(([, clips]) => clips.map((clip) => clip.trackId)), ...motions.map((one) => one.trackId), ...graphics.map((one) => one.trackId)]);
  const tracks: Track[] = lanes.filter((lane) => lane.clips.length > 0 || used.has(lane.id)).map((lane) => {
    const kept = new Set(lane.clips.map((clip) => clip.id));
    return { ...lane, locked: false, hidden: false, solo: false, clips: lane.clips.map(early), transitions: lane.transitions.filter((one) => kept.has(one.clipAId) && (!one.clipBId || kept.has(one.clipBId))) };
  });
  const base: Project = {
    ...project, name, timeline: { tracks, subtitles: [], markers: [], duration: end - from } as Project["timeline"],
    ...Object.fromEntries(picked.map(([field, clips]) => [field, clips.map(early)])),
    graphicInstances: graphics.map(early), motionInstances: motions.map(early),
    adjustmentLayers: [], bins: undefined, smartBins: undefined, creation: undefined, savedStyles: undefined, speakers: undefined, effectPresets: undefined, transitionPresets: undefined,
    defaultTransition: undefined, multicamGroups: undefined, nestedInstances: undefined, compoundClips: undefined, openSequenceIds: undefined,
  } as Project;
  // What those clips refer to, and what that refers to in turn. Ids are unique enough to look for them in the text.
  let sequences: NonNullable<Project["sequences"]> = [], shared: Partial<Project> = {}, inner = new Set<string>(), text = "";
  for (let size = -1; size !== text.length;) {
    size = text.length;
    const clips = new Set([...tracks, ...sequences.flatMap((one) => one.timeline.tracks)].flatMap((track) => track.clips.map((clip) => clip.id)));
    for (const [, some] of picked) for (const clip of some) clips.add(clip.id);
    const nested = Object.fromEntries(OVERLAYS.map((field) => [field, overlaysOf(project, field).filter((clip) => inner.has(clip.trackId))])) as Partial<Project>;
    for (const field of OVERLAYS) for (const clip of nested[field] as unknown as readonly Overlay[]) clips.add(clip.id);
    const own = {
      nested, graphics: (project.graphicInstances ?? []).filter((one) => inner.has(one.trackId)), motion: (project.motionInstances ?? []).filter((one) => one.trackId && inner.has(one.trackId)),
      masks: (project.masks ?? []).filter((mask) => clips.has(mask.clipId)), particles: (project.particleEffects ?? []).filter((effect) => clips.has(effect.clipId)),
    };
    text = JSON.stringify([tracks, picked, graphics, motions, sequences, shared, own]);
    const seen = (one: { readonly id: string }) => text.includes(one.id);
    sequences = (project.sequences ?? []).filter((one) => one.id !== project.activeSequenceId && seen(one));
    inner = new Set(sequences.flatMap((one) => one.timeline.tracks.map((track) => track.id)));
    shared = {
      motionCompositions: (project.motionCompositions ?? []).filter(seen), generatedShaders: (project.generatedShaders ?? []).filter(seen),
      linkedCompositions: (project.linkedCompositions ?? []).filter(seen), multicamSources: (project.multicamSources ?? []).filter(seen), masks: own.masks,
      particleEffects: own.particles.map((effect) => (tracks.some((track) => track.clips.some((clip) => clip.id === effect.clipId)) || picked.some(([, some]) => some.some((clip) => clip.id === effect.clipId))
        ? { ...effect, startTime: Math.max(0, effect.startTime - from), ...(effect.clipStartTime !== undefined ? { clipStartTime: Math.max(0, effect.clipStartTime - from) } : {}) } : effect)),
    };
    for (const field of OVERLAYS) (shared as Loose)[field] = [...picked.find(([name]) => name === field)![1].map(early), ...(nested[field] as unknown as readonly Overlay[])];
    shared = { ...shared, graphicInstances: [...graphics.map(early), ...own.graphics], motionInstances: [...motions.map(early), ...own.motion] };
  }
  const active = project.sequences?.find((one) => one.id === project.activeSequenceId);
  return {
    ...base, ...shared, mediaLibrary: { ...project.mediaLibrary, items: project.mediaLibrary.items.filter((item) => text.includes(item.id)) },
    sequences: sequences.length && active ? [{ ...active, timeline: base.timeline, settings: project.settings }, ...sequences] : undefined,
    activeSequenceId: sequences.length ? project.activeSequenceId : undefined,
  };
}

/** Words people wrote are never ids. */
const WRITTEN = new Set(["text", "name", "description", "title"]);

function withNewIds<T>(value: T, renamed: ReadonlyMap<string, string>): T {
  const known = [...renamed.keys()].sort((a, b) => b.length - a.length).map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!known.length) return value;
  const inside = new RegExp(`(?<![\\w-])(?:${known.join("|")})(?![\\w-])`, "g");
  const walk = (part: unknown, key?: string): unknown => {
    if (typeof part === "string") return (key && WRITTEN.has(key)) || part.length > 4000 ? part : part.replace(inside, (id) => renamed.get(id) ?? id);
    if (Array.isArray(part)) return part.map((one) => walk(one, key));
    if (!part || typeof part !== "object" || (Object.getPrototypeOf(part) !== Object.prototype && Object.getPrototypeOf(part) !== null)) return part;
    return Object.fromEntries(Object.entries(part).map(([name, one]) => [name, walk(one, name)]));
  };
  return walk(value) as T;
}

/** A media clip's place is in pixels of the frame, unlike everything else. */
function clipInFrame(clip: Clip, x: number, y: number): Clip {
  const key = (one: Keyframe): Keyframe => (typeof one.value !== "number" ? one : one.property === "position.x" ? { ...one, value: one.value * x } : one.property === "position.y" ? { ...one, value: one.value * y } : one);
  return { ...clip, transform: { ...clip.transform, position: { x: clip.transform.position.x * x, y: clip.transform.position.y * y } }, keyframes: clip.keyframes.map(key) };
}

export interface LibraryPlacement {
  readonly project: Project;
  /** The new clips, for selecting them. */
  readonly items: readonly { readonly id: string; readonly trackId: string; readonly kind: "clip" | "text-clip" | "shape-clip" }[];
}

const newTrack = (id: string, type: "video" | "audio", number: number): Track => ({ id, type, mode: "standard", name: `Track ${number}`, clips: [], transitions: [], locked: false, hidden: false, muted: false, solo: false });

/**
 * Puts a kept asset on the timeline at `startTime`, in front of whatever is there at that time. It uses the rows that
 * are free and makes the ones that are missing. `media` says which media of the project each media of the asset is.
 */
export function placeLibraryAsset(target: Project, asset: Project, startTime: number, media: ReadonlyMap<string, string>, newId: () => string): LibraryPlacement {
  let part = asset;
  const from = asset.settings, to = target.settings;
  if (!sameFrameSize(from, to)) {
    part = scaleGraphicsToFrame(asset, from, to);
    part = { ...part, timeline: { ...part.timeline, tracks: part.timeline.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => clipInFrame(clip, to.width / from.width, to.height / from.height)) })) } };
  }
  const inner = (part.sequences ?? []).filter((one) => one.id !== part.activeSequenceId), rows = [...part.timeline.tracks, ...inner.flatMap((one) => one.timeline.tracks)];
  const renamed = new Map(media), rename = (one: { readonly id: string }) => { if (!renamed.has(one.id)) renamed.set(one.id, newId()); };
  for (const row of rows) { rename(row); row.clips.forEach((clip) => { rename(clip); if (clip.groupId) rename({ id: clip.groupId }); }); row.transitions.forEach(rename); }
  for (const field of OVERLAYS) overlaysOf(part, field).forEach(rename);
  for (const list of [inner, part.graphicInstances, part.motionInstances, part.motionCompositions, part.linkedCompositions, part.multicamSources, part.masks, part.particleEffects]) list?.forEach(rename);
  const { mediaLibrary: _media, settings: _settings, ...rest } = part, fresh = withNewIds(rest, renamed);

  const audio = new Set(asset.mediaLibrary.items.filter((item) => item.type === "audio").map((item) => media.get(item.id) ?? item.id));
  const overlays = OVERLAYS.flatMap((field) => overlaysOf(fresh as Project, field));
  const later = <T extends { readonly startTime: number }>(one: T): T => ({ ...one, startTime: one.startTime + startTime });
  const span = (one: { readonly startTime: number; readonly duration: number }) => [one.startTime, one.startTime + one.duration] as const;
  const busy = new Map<string, (readonly [number, number])[]>();
  for (const track of target.timeline.tracks) busy.set(track.id, track.clips.map(span));
  for (const one of [...OVERLAYS.flatMap((field) => overlaysOf(target, field)), ...(target.motionInstances ?? []), ...(target.adjustmentLayers ?? [])]) if (one.trackId) busy.get(one.trackId)?.push(span(one));
  const meets = (id: string, spans: readonly (readonly [number, number])[]) => (busy.get(id) ?? []).some(([a, b]) => spans.some(([c, d]) => a < d - 1e-6 && c < b - 1e-6));

  const tracks = target.timeline.tracks.map((track) => ({ ...track, clips: [...track.clips], transitions: [...track.transitions] }));
  const lanes = fresh.timeline.tracks.map((lane) => {
    const own = [...overlays, ...(fresh.motionInstances ?? [])].filter((one) => one.trackId === lane.id);
    return { lane, spans: [...lane.clips, ...own].map((one) => span(later(one))), heard: own.length === 0 && lane.clips.length > 0 && lane.clips.every((clip) => audio.has(clip.mediaId)) };
  });
  const placed = new Map<string, string>(), taken = new Set<string>();
  const free = (track: Track, spans: readonly (readonly [number, number])[]) => !track.locked && !track.hidden && !track.magnetic && track.role !== "captions" && !taken.has(track.id) && !meets(track.id, spans);
  const give = (lane: Track, track: Track) => { placed.set(lane.id, track.id); taken.add(track.id); };
  const make = (lane: Track, type: "video" | "audio", at: number) => {
    const made = newTrack(newId(), type, tracks.length + 1);
    tracks.splice(at, 0, made as (typeof tracks)[number]);
    give(lane, made);
  };
  const pictures = lanes.filter((one) => !one.heard), whole = pictures.flatMap((one) => one.spans);
  const covered = tracks.findIndex((track) => track.type !== "audio" && meets(track.id, whole)), firstSound = tracks.findIndex((track) => track.type === "audio");
  // The lowest picture first; every next one goes in front of it.
  let edge = covered >= 0 ? covered : firstSound >= 0 ? firstSound : tracks.length;
  for (const { lane, spans } of [...pictures].reverse()) {
    let at = edge - 1;
    while (at >= 0 && (tracks[at].type === "audio" || !free(tracks[at], spans))) at -= 1;
    if (at >= 0) { give(lane, tracks[at]); edge = at; } else make(lane, "video", edge);
  }
  for (const { lane, spans } of lanes.filter((one) => one.heard)) {
    const track = tracks.find((one) => one.type === "audio" && free(one, spans));
    if (track) give(lane, track); else make(lane, "audio", tracks.length);
  }

  const onto = <T extends { readonly trackId?: string }>(one: T): T => (one.trackId && placed.has(one.trackId) ? { ...one, trackId: placed.get(one.trackId)! } : one);
  const move = <T extends { readonly startTime: number; readonly trackId?: string }>(one: T): T => (one.trackId && placed.has(one.trackId) ? later(onto(one)) : one);
  const outer = new Set([...fresh.timeline.tracks.flatMap((lane) => lane.clips.map((clip) => clip.id)), ...overlays.filter((one) => placed.has(one.trackId)).map((one) => one.id)]);
  for (const lane of fresh.timeline.tracks) {
    const track = tracks.find((one) => one.id === placed.get(lane.id))!;
    (track.clips as Clip[]).push(...lane.clips.map((clip) => move({ ...clip, trackId: lane.id })));
    (track.clips as Clip[]).sort((a, b) => a.startTime - b.startTime);
    (track.transitions as Transition[]).push(...lane.transitions);
  }
  const more = <T,>(have: readonly T[] | undefined, extra: readonly T[] | undefined): T[] | undefined => (extra?.length ? [...(have ?? []), ...extra] : (have as T[] | undefined));
  const ready = inner.length ? ensureSequences(target) : target, nestedNew = (fresh.sequences ?? []).filter((one) => one.id !== fresh.activeSequenceId);
  const known = new Set((target.generatedShaders ?? []).map((one) => one.id)), end = Math.max(0, ...lanes.flatMap((one) => one.spans.map(([, b]) => b)));
  const next = {
    ...ready, modifiedAt: Date.now(), timeline: { ...ready.timeline, tracks, duration: Math.max(ready.timeline.duration, end) },
    ...Object.fromEntries(OVERLAYS.map((field) => [field, more(overlaysOf(ready, field), overlaysOf(fresh as Project, field).map(move))])),
    graphicInstances: more(ready.graphicInstances, fresh.graphicInstances?.map(move)), motionInstances: more(ready.motionInstances, fresh.motionInstances?.map(move)),
    motionCompositions: more(ready.motionCompositions, fresh.motionCompositions), linkedCompositions: more(ready.linkedCompositions, fresh.linkedCompositions),
    multicamSources: more(ready.multicamSources, fresh.multicamSources), masks: more(ready.masks, fresh.masks),
    particleEffects: more(ready.particleEffects, fresh.particleEffects?.map((one) => (outer.has(one.clipId) ? { ...later(one), ...(one.clipStartTime !== undefined ? { clipStartTime: one.clipStartTime + startTime } : {}) } : one))),
    generatedShaders: more(ready.generatedShaders, fresh.generatedShaders?.filter((one) => !known.has(one.id))),
    ...(nestedNew.length ? { sequences: [...(ready.sequences ?? []), ...nestedNew] } : {}),
  } as Project;
  const kindOf = (field: OverlayField) => (field === "textClips" ? "text-clip" as const : "shape-clip" as const);
  return {
    project: nestedNew.length ? withNestProjection(next) : next,
    items: [
      ...fresh.timeline.tracks.flatMap((lane) => lane.clips.map((clip) => ({ id: clip.id, trackId: placed.get(lane.id)!, kind: "clip" as const }))),
      ...OVERLAYS.flatMap((field) => overlaysOf(fresh as Project, field).filter((one) => placed.has(one.trackId)).map((one) => ({ id: one.id, trackId: placed.get(one.trackId)!, kind: kindOf(field) }))),
    ],
  };
}
