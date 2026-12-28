import type { Keyframe } from "@openreel/core";
import { isOneClickKey } from "@openreel/core/editing/one-click-keys";
import type { Project } from "@openreel/core/types/project";
import { translateNow } from "@openreel/i18n/translate";
import { toast } from "../stores/notification-store";
import { useUIStore } from "../stores/ui-store";
import { detectCurrentTransitions, generateKeyframes, type ClipLike, type ClipType, type TransitionPreset } from "./clip-entry-exit-animation";
import { commitSequenceEdit } from "./sequence-commands";

/** How a clip comes in at its start and goes out the same way at its end. */
export const IN_AND_OUT = {
  none: ["none", "none"],
  fade: ["fade", "fade"],
  grow: ["zoom-in", "zoom-out"],
  below: ["slide-down", "slide-down"],
  side: ["slide-left", "slide-left"],
  blur: ["blur", "blur"],
} as const satisfies Record<string, readonly [TransitionPreset, TransitionPreset]>;
export type InAndOut = keyof typeof IN_AND_OUT;

const SECONDS = 0.5;
const OVERLAYS = ["textClips", "shapeClips", "svgClips", "stickerClips"] as const;

const seen = (project: Project, clip: { readonly mediaId: string }): boolean => project.mediaLibrary.items.find((item) => item.id === clip.mediaId)?.type !== "audio";

function animated<C extends ClipLike>(clip: C, look: InAndOut, kind: ClipType, canvas: { width: number; height: number }): C {
  // A short clip still has a moment in which it is just there.
  const [entry, exit] = IN_AND_OUT[look], duration = Math.min(SECONDS, clip.duration / 3);
  const made = generateKeyframes(clip, { preset: entry, duration, easing: "ease-out" }, { preset: exit, duration, easing: "ease-in" }, kind, canvas);
  return { ...clip, keyframes: [...(clip.keyframes ?? []).filter((key: Keyframe) => !isOneClickKey(key)), ...made] };
}

export function withInAndOut(project: Project, ids: ReadonlySet<string>, look: InAndOut): { readonly project: Project; readonly changed: number } {
  const open = new Set(project.timeline.tracks.filter((track) => !track.locked).map((track) => track.id));
  let changed = 0;
  const next = <C extends ClipLike>(clip: C, trackId: string, kind: ClipType): C => {
    if (!ids.has(clip.id) || !open.has(trackId)) return clip;
    changed += 1;
    return animated(clip, look, kind, project.settings);
  };
  const tracks = project.timeline.tracks.map((track) => (track.type === "audio" || !track.clips.some((clip) => ids.has(clip.id)) ? track : { ...track, clips: track.clips.map((clip) => (seen(project, clip) ? next(clip, track.id, "regular") : clip)) }));
  const overlays = Object.fromEntries(OVERLAYS.flatMap((field) => {
    const clips = project[field] as readonly (ClipLike & { trackId: string })[] | undefined;
    if (!clips) return [];
    // A title's own letter animation would play on top of this one.
    return [[field, clips.map((clip) => { const made = next(clip, clip.trackId, field === "textClips" ? "text" : "graphic"); return made === clip || field !== "textClips" ? made : { ...made, animation: undefined }; })]];
  }));
  return { project: { ...project, timeline: { ...project.timeline, tracks }, ...overlays }, changed };
}

/** What a clip has now, or null for something that isn't one of these. */
export function inAndOutOf(clip: ClipLike & { readonly animation?: { readonly preset: string } }): InAndOut | null {
  const { entry, exit } = detectCurrentTransitions(clip);
  if ((clip.animation && clip.animation.preset !== "none") || (entry.preset === "none" && exit.preset === "none" && clip.keyframes?.some(isOneClickKey))) return null;
  return (Object.keys(IN_AND_OUT) as InAndOut[]).find((look) => IN_AND_OUT[look][0] === entry.preset && IN_AND_OUT[look][1] === exit.preset) ?? null;
}

/** On everything that is selected, in one undo step. */
export async function putInAndOut(look: InAndOut): Promise<void> {
  const ids = new Set(useUIStore.getState().selectedItems.map((item) => item.id));
  const result = await commitSequenceEdit("Animate in and out", (project) => {
    const made = withInAndOut(project, ids, look);
    return made.changed ? { ok: true, project: made.project } : { ok: false, message: translateNow("Select a clip on an unlocked track first.") };
  });
  if (!result.ok) toast.warning(translateNow("Animations"), result.message);
}
