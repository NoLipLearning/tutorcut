/** The loud hits a clip is heard with: its own sound and everything that plays at the same time. For Sound Fossils. */
import { getSpeedEngine, writeSoundPeaks, type Clip, type Project, type SoundPeak } from "@openreel/core";
import { listenToMedia } from "./look-and-listen";

/** Hits closer together than this are one hit, the louder one. */
const TOGETHER = 0.09;

/** Several lists of hits as one, in order. */
export function joinHits(lists: readonly (readonly SoundPeak[])[]): SoundPeak[] {
  const out: SoundPeak[] = [];
  for (const hit of lists.flat().sort((a, b) => a.time - b.time)) {
    const last = out[out.length - 1];
    if (last && hit.time - last.time < TOGETHER) { if (hit.level > last.level) out[out.length - 1] = hit; }
    else out.push(hit);
  }
  return out;
}

/** Hits of a file (seconds into the file) as seconds on the timeline, only those `clip` plays. */
export function hitsOnTimeline(clip: Pick<Clip, "startTime" | "duration" | "inPoint">, hits: readonly { time: number; strength: number }[], sourceTimeAt: (playback: number) => number, volume: number): SoundPeak[] {
  // The clip can run at a changing speed, so its own clock is walked in small steps.
  const out: SoundPeak[] = [], step = 1 / 60;
  let index = 0, before = clip.inPoint + sourceTimeAt(0);
  while (index < hits.length && hits[index].time < before) index++;
  for (let t = step; t <= clip.duration + step / 2 && index < hits.length; t += step) {
    const now = clip.inPoint + sourceTimeAt(Math.min(t, clip.duration));
    while (index < hits.length && hits[index].time < now) {
      const share = now > before ? (hits[index].time - before) / (now - before) : 0;
      out.push({ time: clip.startTime + t - step + Math.max(0, share) * step, level: Math.min(1, hits[index].strength * volume) });
      index++;
    }
    before = Math.max(before, now);
  }
  return out;
}

/** What to store in the effect's `peaks`; empty when there is nothing to hear. */
export async function listenToClip(project: Project, clipId: string): Promise<string> {
  const tracks = project.timeline.tracks, own = tracks.flatMap((track) => track.clips).find((clip) => clip.id === clipId);
  if (!own) return "";
  const solo = tracks.some((track) => track.solo), end = own.startTime + own.duration, lists: SoundPeak[][] = [];
  for (const track of tracks) {
    if (track.muted || (solo && !track.solo) || (track.type !== "audio" && track.type !== "video")) continue;
    for (const clip of track.clips) {
      const item = project.mediaLibrary.items.find((media) => media.id === clip.mediaId), volume = clip.volume ?? 1;
      if (!item || item.type === "image" || volume <= 0 || clip.startTime >= end || clip.startTime + clip.duration <= own.startTime) continue;
      const heard = await listenToMedia(item).catch(() => null);
      if (heard) lists.push(hitsOnTimeline(clip, heard.hits, (at) => getSpeedEngine().getSourceTimeAtPlaybackTime(clip.id, at), volume));
    }
  }
  return writeSoundPeaks(joinHits(lists).filter((hit) => hit.time >= own.startTime && hit.time < end).map((hit) => ({ ...hit, time: hit.time - own.startTime })));
}
