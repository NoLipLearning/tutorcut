import type { Clip, MediaItem, Project } from "../types";
import { withHold } from "./clip-hold";
import { createMediaClip, diffPlan } from "./premiere-edits";
import { findLinkedPartners } from "./split-edit";
import type { TimelineToolPlan } from "./timeline-tool-edit";

/** What belonged to the old footage and means nothing for the new one. */
const FOOTAGE = ["speed", "reversed", "speedKeyframes", "freezeFrames", "objectRemoval", "holdTail", "audioTrackIndex"];

/**
 * Put other media in a clip's place. It keeps its place, length, size, effects and animation. Media that is too short
 * holds its last frame for the rest.
 */
export function planReplaceMedia(project: Project, clipId: string, media: MediaItem): TimelineToolPlan {
  const { tracks } = project.timeline;
  const clip = tracks.flatMap((track) => track.clips).find((item) => item.id === clipId);
  if (!clip) throw new Error("This timeline item is no longer available.");
  const typeOf = (item: Clip) =>
    tracks.find((track) => track.id === item.trackId)?.type === "audio" ? "audio" : project.mediaLibrary.items.find((entry) => entry.id === item.mediaId)?.type;
  if ((typeOf(clip) === "audio") !== (media.type === "audio"))
    throw new Error(media.type === "audio" ? "Sound can only replace sound." : "Only sound can replace sound.");
  const hasSound = media.type === "audio" || (media.type === "video" && (media.metadata.channels ?? 0) > 0);
  const partners = findLinkedPartners(clip, tracks).map((partner) => partner.clip).filter((item) => item.mediaId === clip.mediaId);
  const wanted = new Set([clip.id, ...partners.map((item) => item.id)]);
  const source = createMediaClip(media, clip.trackId, clip.id);
  const work: Project = {
    ...project,
    timeline: {
      ...project.timeline,
      tracks: tracks.map((track) => {
        if (!track.clips.some((item) => wanted.has(item.id))) return track;
        if (track.locked) throw new Error("Unlock the target track before editing.");
        return {
          ...track,
          clips: track.clips
            .filter((item) => !wanted.has(item.id) || item.id === clip.id || hasSound)
            .map((item) => {
              if (!wanted.has(item.id)) return item;
              const length = media.type === "image" ? item.duration : Math.min(item.duration, source.duration);
              const kept = Object.fromEntries(Object.entries(item).filter(([key]) => !FOOTAGE.includes(key))) as unknown as Clip;
              return withHold({ ...kept, mediaId: media.id, inPoint: source.inPoint, outPoint: source.inPoint + length }, item.duration - length);
            }),
        };
      }),
    },
  };
  return diffPlan(project, work, "Replace media");
}
