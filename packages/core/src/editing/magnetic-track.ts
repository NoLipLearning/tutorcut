import type { Clip, Project } from "../types";
import { diffPlan } from "./premiere-edits";
import { collections, type TimelineToolPlan } from "./timeline-tool-edit";
import { findLinkedPartners, buildLinkIndex } from "./split-edit";

/**
 * Magnetic tracks: the items on the track always sit end to end from the start of the timeline, in their order. Taking
 * one out closes its gap, and dropping one between two others makes room for it. Linked sound on other tracks moves
 * with its picture; every other track stays where it is.
 */
const EPS = 1e-6;

interface Placed {
  id: string;
  start: number;
  duration: number;
  moved: boolean;
}

/** Thrown when linked sound would land on something that is in its way. */
export class MagneticTrackBlockedError extends Error {
  constructor(trackName: string) {
    super(`"${trackName}" has something in the way of the linked sound. Move it, or turn off the magnet.`);
    this.name = "MagneticTrackBlockedError";
  }
}

function itemsOnTrack(project: Project, trackId: string, moved: ReadonlySet<string>): Placed[] {
  const out: Placed[] = [];
  const add = (item: { id: string; startTime: number; duration: number }) =>
    out.push({ id: item.id, start: item.startTime, duration: item.duration, moved: moved.has(item.id) });
  project.timeline.tracks.find((t) => t.id === trackId)?.clips.forEach(add);
  for (const field of Object.values(collections))
    for (const item of (project[field] ?? []) as unknown as Array<{ id: string; trackId?: string; startTime: number; duration: number }>)
      if (item.trackId === trackId) add(item);
  return out;
}

/** The order after a drop: a dropped item goes before the first item whose middle is right of its start. */
function orderOf(items: Placed[], at?: number): Placed[] {
  const byStart = (a: Placed, b: Placed) => a.start - b.start;
  const order = items.filter((i) => !i.moved).sort(byStart);
  const dropped = items.filter((i) => i.moved).sort(byStart);
  if (!dropped.length) return order;
  const position = order.findIndex((i) => i.start + i.duration / 2 > (at ?? dropped[0].start) + EPS);
  order.splice(position < 0 ? order.length : position, 0, ...dropped);
  return order;
}

export function planMagneticLayout(
  project: Project,
  trackId: string,
  options: { movedIds?: Iterable<string>; /** Where the moved items were dropped, when they are not there. */ at?: number; label?: string } = {},
): TimelineToolPlan {
  const label = options.label ?? "Close gaps";
  const track = project.timeline.tracks.find((t) => t.id === trackId);
  if (!track || track.locked) return { label, delta: 0, edits: [] };
  const shifts = new Map<string, number>();
  let cursor = 0;
  for (const item of orderOf(itemsOnTrack(project, trackId, new Set(options.movedIds)), options.at)) {
    if (Math.abs(cursor - item.start) > EPS) shifts.set(item.id, cursor - item.start);
    cursor += item.duration;
  }
  if (!shifts.size) return { label, delta: 0, edits: [] };

  const locked = new Set(project.timeline.tracks.filter((t) => t.locked).map((t) => t.id));
  const index = buildLinkIndex(project.timeline.tracks);
  const touched = new Set<string>();
  for (const clip of track.clips) {
    const shift = shifts.get(clip.id);
    if (!shift) continue;
    for (const partner of findLinkedPartners(clip, project.timeline.tracks, index)) {
      if (shifts.has(partner.clip.id) || locked.has(partner.track.id)) continue;
      shifts.set(partner.clip.id, Math.max(shift, -partner.clip.startTime));
      touched.add(partner.track.id);
    }
  }
  const move = <T extends { id: string; startTime: number }>(item: T): T => {
    const shift = shifts.get(item.id);
    return shift ? { ...item, startTime: Math.max(0, item.startTime + shift) } : item;
  };
  const work: Project = {
    ...project,
    timeline: {
      ...project.timeline,
      tracks: project.timeline.tracks.map((t) =>
        t.clips.some((clip) => shifts.has(clip.id))
          ? { ...t, clips: t.clips.map(move).sort((a: Clip, b: Clip) => a.startTime - b.startTime) }
          : t,
      ),
    },
  };
  for (const field of Object.values(collections)) {
    const items = project[field] as unknown as Array<{ id: string; startTime: number }> | undefined;
    if (items?.some((item) => shifts.has(item.id))) Object.assign(work, { [field]: items.map(move) });
  }
  for (const t of work.timeline.tracks) {
    if (!touched.has(t.id)) continue;
    for (let i = 1; i < t.clips.length; i++) {
      const [a, b] = [t.clips[i - 1], t.clips[i]];
      if (a.startTime + a.duration > b.startTime + 1e-4 && (shifts.has(a.id) || shifts.has(b.id)))
        throw new MagneticTrackBlockedError(t.name);
    }
  }
  return diffPlan(project, work, label);
}
