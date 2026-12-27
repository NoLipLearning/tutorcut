import type { Clip, Effect, Project } from "../types";
import type { TextClip } from "../text/types";
import { diffPlan } from "./premiere-edits";
import { collections, type TimelineToolPlan } from "./timeline-tool-edit";

/**
 * Copy properties: the size, position, look and sound of one item, to put on others. Timing, animation and the media
 * itself are not part of it. Text gives its style to text; everything visual shares size and position.
 */
const LOOK = ["blendMode", "blendOpacity", "colorGrading", "chromaKey"] as const;
const SOUND = ["volume", "fade", "audioEffects", "audioType"] as const;

export interface CopiedProperties {
  transform?: Clip["transform"];
  look?: Partial<Pick<Clip, (typeof LOOK)[number]>> & { effects: Effect[] };
  sound?: Partial<Pick<Clip, (typeof SOUND)[number]>>;
  textStyle?: TextClip["style"];
}

type Visual = { id: string; trackId?: string; transform?: Clip["transform"]; effects?: Effect[] };

const isSoundOnly = (project: Project, clip: Clip): boolean =>
  project.timeline.tracks.find((track) => track.id === clip.trackId)?.type === "audio" ||
  project.mediaLibrary.items.find((item) => item.id === clip.mediaId)?.type === "audio" ||
  // The sound part of a video, placed on a standard track.
  clip.transform?.opacity === 0;

const hasSound = (project: Project, clip: Clip): boolean => {
  const media = project.mediaLibrary.items.find((item) => item.id === clip.mediaId);
  return media ? media.type === "audio" || (media.type === "video" && (media.metadata.channels ?? 0) > 0) : false;
};

const pick = <T extends object, K extends keyof T>(from: T, keys: readonly K[]): Partial<Pick<T, K>> => {
  const out: Partial<Pick<T, K>> = {};
  for (const key of keys) if (from[key] !== undefined) out[key] = structuredClone(from[key]);
  return out;
};

/** `ids`: the item and its linked partners, the item itself first. Null when there is nothing to copy. */
export function captureProperties(project: Project, ids: readonly string[]): CopiedProperties | null {
  const clips = ids.flatMap((id) => project.timeline.tracks.flatMap((t) => t.clips).filter((clip) => clip.id === id));
  const picture = clips.find((clip) => !isSoundOnly(project, clip));
  const sound = clips.find((clip) => isSoundOnly(project, clip)) ?? clips.find((clip) => hasSound(project, clip));
  const out: CopiedProperties = {};
  if (picture) {
    out.transform = structuredClone(picture.transform);
    out.look = { ...pick(picture, LOOK), effects: structuredClone(picture.effects) };
  }
  if (sound) out.sound = pick(sound, SOUND);
  if (!clips.length)
    for (const [kind, field] of Object.entries(collections)) {
      const item = (project[field] as unknown as Visual[] | undefined)?.find((entry) => ids.includes(entry.id));
      if (!item?.transform) continue;
      out.transform = structuredClone(item.transform);
      out.look = { effects: structuredClone(item.effects ?? []) };
      if (kind === "text") out.textStyle = structuredClone((item as unknown as TextClip).style);
      break;
    }
  return Object.keys(out).length ? out : null;
}

export function planPasteProperties(
  project: Project,
  copied: CopiedProperties,
  ids: readonly string[],
  newId: () => string,
): TimelineToolPlan {
  const wanted = new Set(ids);
  const fresh = (effects: readonly Effect[]) => effects.map((effect) => ({ ...structuredClone(effect), id: newId() }));
  const without = <T extends object>(item: T, keys: readonly string[]) =>
    Object.fromEntries(Object.entries(item).filter(([key]) => !keys.includes(key))) as T;
  const linkedSound = ids.some((id) => project.timeline.tracks.some((t) => t.clips.some((clip) => clip.id === id && isSoundOnly(project, clip))));
  const work: Project = {
    ...project,
    timeline: {
      ...project.timeline,
      tracks: project.timeline.tracks.map((track) => {
        if (!track.clips.some((clip) => wanted.has(clip.id))) return track;
        if (track.locked) throw new Error("Unlock the target track before editing.");
        return {
          ...track,
          clips: track.clips.map((clip) => {
            if (!wanted.has(clip.id)) return clip;
            const soundOnly = isSoundOnly(project, clip);
            let next: Clip = clip;
            if (!soundOnly && copied.transform) next = { ...next, transform: structuredClone(copied.transform) };
            if (!soundOnly && copied.look) next = { ...without(next, LOOK), ...structuredClone(copied.look), effects: fresh(copied.look.effects) };
            if (copied.sound && (soundOnly || (!linkedSound && hasSound(project, clip))))
              next = { ...without(next, ["fade", "audioType"]), ...structuredClone(copied.sound), audioEffects: fresh(copied.sound.audioEffects ?? []) };
            return next;
          }),
        };
      }),
    },
  };
  for (const [kind, field] of Object.entries(collections)) {
    const items = project[field] as unknown as Visual[] | undefined;
    if (!items?.some((item) => wanted.has(item.id)) || !copied.transform) continue;
    if (kind === "adjustment" || kind === "motion") continue;
    Object.assign(work, {
      [field]: items.map((item) =>
        wanted.has(item.id)
          ? {
              ...item,
              transform: structuredClone(copied.transform),
              ...(copied.look && (item.effects?.length || copied.look.effects.length) ? { effects: fresh(copied.look.effects) } : {}),
              ...(kind === "text" && copied.textStyle ? { style: structuredClone(copied.textStyle) } : {}),
            }
          : item,
      ),
    });
  }
  return diffPlan(project, work, "Paste properties");
}
