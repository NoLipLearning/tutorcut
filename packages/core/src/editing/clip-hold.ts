import type { Clip, Effect } from "../types/timeline";
import type { Project } from "../types/project";
import { diffPlan } from "./premiere-edits";
import { prepareClipSplit } from "./clip-fragments";
import { applyTimelineToolEdits, resizeKeys, type Item, type TimelineToolPlan } from "./timeline-tool-edit";

/**
 * Extend frame: the last frame of a clip stays on screen after its footage has run out.
 *
 * `clip.holdTail` is that extra time in timeline seconds and is part of `clip.duration`, so
 * `duration = source span / speed + holdTail`. The held part is silent. A clip without the field has no hold, and
 * nothing about it changes.
 */
const EPS = 1e-6;
/** A piece cut out of the held part still needs a source span; this one lies inside its last frame. */
export const HOLD_SOURCE_SPAN = 1e-3;

export const clipHold = (clip: Pick<Clip, "holdTail" | "duration">): number =>
  Math.min(clip.duration, Math.max(0, clip.holdTail ?? 0));

/** How long the clip's own footage (and so its sound) plays. */
export const clipPlayDuration = (clip: Pick<Clip, "holdTail" | "duration">): number => clip.duration - clipHold(clip);

export function withHold<T extends { holdTail?: number }>(clip: T, hold: number): T {
  const { holdTail: _old, ...rest } = clip;
  return (hold > EPS ? { ...rest, holdTail: hold } : rest) as T;
}

/**
 * Move a held clip's right edge by `delta`: the hold grows or shrinks first. `source` is what is left for the footage
 * itself (zero or negative).
 */
export function resizeHold(clip: Clip, delta: number): { hold: number; source: number } {
  const hold = clipHold(clip);
  if (hold <= EPS) return { hold: 0, source: delta };
  return { hold: Math.max(0, hold + delta), source: Math.min(0, hold + delta) };
}

export interface ExtendFrameOptions {
  clipIds: readonly string[];
  /** Seconds of held picture each clip ends with. */
  hold: number;
  /** Move what follows on the clips' own tracks (Shift+E, magnetic tracks). Off: stop at the next clip. */
  push?: boolean;
}

/** Give clips a held last frame of `hold` seconds. Zero takes it away again. */
export function planExtendFrame(project: Project, options: ExtendFrameOptions): TimelineToolPlan {
  const wanted = new Set(options.clipIds);
  if (!Number.isFinite(options.hold) || options.hold < 0) throw new Error("The held time must be zero or more.");
  const mediaById = new Map(project.mediaLibrary.items.map((item) => [item.id, item]));
  let hold = options.hold;
  for (const track of project.timeline.tracks)
    for (const clip of track.clips) {
      if (!wanted.has(clip.id)) continue;
      if (track.locked) throw new Error("Unlock the target track before editing.");
      if (clip.speedKeyframes?.length || clip.freezeFrames?.length)
        throw new Error("Remove speed ramps and freeze frames before extending the last frame.");
      if (options.push) continue;
      const end = clip.startTime + clip.duration;
      const wall = track.clips.reduce(
        (min, other) => (other.id !== clip.id && other.startTime >= end - EPS ? Math.min(min, other.startTime) : min),
        Infinity,
      );
      hold = Math.min(hold, Math.max(clipHold(clip), wall - clip.startTime - clipPlayDuration(clip)));
    }
  const work: Project = {
    ...project,
    timeline: {
      ...project.timeline,
      tracks: project.timeline.tracks.map((track) => {
        const held = track.clips.filter((clip) => wanted.has(clip.id));
        if (!held.length) return track;
        const growth = held.map((clip) => ({ from: clip.startTime + clip.duration, by: clipPlayDuration(clip) + hold - clip.duration }));
        return {
          ...track,
          clips: track.clips.map((clip) => {
            const shift = options.push ? growth.reduce((sum, g) => (clip.startTime >= g.from - EPS ? sum + g.by : sum), 0) : 0;
            const moved = shift ? { ...clip, startTime: clip.startTime + shift } : clip;
            if (!wanted.has(clip.id)) return moved;
            const duration = clipPlayDuration(clip) + hold;
            const resized = resizeKeys(moved as Item, duration) as Clip;
            // A picture has no footage to run out of: it is simply shown for longer.
            return mediaById.get(clip.mediaId)?.type === "image" || clip.metadata?.motionClip
              ? { ...resized, outPoint: clip.inPoint + duration * Math.abs(clip.speed ?? 1) }
              : withHold(resized, hold);
          }),
        };
      }),
    },
  };
  return diffPlan(project, work, "Extend frame");
}

/**
 * Shift+E: hold the frame at `time` for `seconds`. Inside a clip it is split just after that frame; what follows on the
 * same tracks moves along.
 */
export function planHoldFrameAt(
  project: Project,
  clipIds: readonly string[],
  time: number,
  seconds: number,
  operationId: string,
): TimelineToolPlan {
  const frame = 1 / Math.max(1, project.settings.frameRate || 30);
  const wanted = new Set(clipIds);
  const targets = project.timeline.tracks
    .flatMap((track) => track.clips)
    .filter((clip) => wanted.has(clip.id) && time > clip.startTime - EPS && time < clip.startTime + clip.duration + EPS);
  if (!targets.length) throw new Error("Put the playhead on a clip first.");
  let work = project;
  for (const clip of targets) {
    const cut = Math.floor(time / frame + 1e-3) * frame + frame;
    if (cut < clip.startTime + clip.duration - EPS && cut > clip.startTime + EPS)
      work = applyTimelineToolEdits(work, prepareClipSplit(work, clip.id, cut, operationId).edits);
  }
  const held = work.timeline.tracks.flatMap((t) => t.clips).filter((clip) => targets.some((target) => target.id === clip.id));
  const hold = Math.max(...held.map(clipHold)) + seconds;
  work = applyTimelineToolEdits(work, planExtendFrame(work, { clipIds: held.map((clip) => clip.id), hold, push: true }).edits);
  return diffPlan(project, work, "Extend frame");
}

/**
 * Photo freeze: the frame at `time` stays for `seconds` as a clip of its own with `effect` on it, and the video goes on
 * after it.
 */
export function planFreezePhoto(project: Project, clipIds: readonly string[], time: number, seconds: number, operationId: string, effect: Effect): TimelineToolPlan {
  let work = applyTimelineToolEdits(project, planHoldFrameAt(project, clipIds, time, seconds, operationId).edits);
  const wanted = new Set(clipIds), photos = new Set<string>();
  const isSound = (mediaId: string) => project.mediaLibrary.items.find((item) => item.id === mediaId)?.type === "audio";
  for (const clip of work.timeline.tracks.flatMap((track) => track.clips)) {
    if (!wanted.has(clip.id)) continue;
    const from = clip.startTime + clip.duration - seconds;
    if (time < clip.startTime - EPS || time > clip.startTime + clip.duration + EPS) continue;
    if (from <= clip.startTime + EPS) { photos.add(clip.id); continue; }
    const split = prepareClipSplit(work, clip.id, from, `${operationId}-photo`);
    work = applyTimelineToolEdits(work, split.edits);
    photos.add(split.rightClipId);
  }
  work = { ...work, timeline: { ...work.timeline, tracks: work.timeline.tracks.map((track) => track.type === "audio" ? track : { ...track, clips: track.clips.map((clip) =>
    photos.has(clip.id) && !isSound(clip.mediaId) ? { ...clip, effects: [...clip.effects, { ...effect, id: `${effect.id}-${clip.id}` }] } : clip) }) } };
  return diffPlan(project, work, "Freeze as photo");
}
