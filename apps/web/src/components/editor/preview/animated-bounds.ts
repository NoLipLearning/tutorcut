import { interpretedDisplaySize } from "@openreel/core/media/interpretation";
import type { Keyframe, Transform } from "@openreel/core/types/timeline";
import { resolveCanvasFitDimensions } from "@openreel/core/video/canvas-fit";
import { useProjectStore } from "../../../stores/project-store";
import { useTimelineStore } from "../../../stores/timeline-store";
import { getAnimatedTransform } from "./canvas-renderers";

type Placed = { readonly startTime: number; readonly duration: number; readonly transform: Transform; readonly keyframes?: Keyframe[] };
/** How a title or graphic is turned at the playhead, and how far (in shares of the frame) it is from where it rests. */
export function placedNow(clip: Placed | null | undefined, playhead: number): { readonly x: number; readonly y: number; readonly rotation: number } {
  if (!clip?.keyframes?.length) return { x: 0, y: 0, rotation: clip?.transform.rotation ?? 0 };
  const { position, rotation } = getAnimatedTransform(clip.transform, clip.keyframes, Math.max(0, Math.min(clip.duration, playhead - clip.startTime)));
  return { x: position.x - clip.transform.position.x, y: position.y - clip.transform.position.y, rotation };
}

interface Bounds { x: number; y: number; width: number; height: number }

/** `bounds` is where a clip's picture lies without its keyframes; this is where it lies at the playhead. */
export function useAnimatedBounds(clipId: string | null, bounds: Bounds | null): Bounds | null {
  const project = useProjectStore((state) => state.project);
  const clip = clipId ? project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId) : undefined;
  const moves = !!clip?.keyframes.some((key) => key.property.startsWith("position.") || key.property.startsWith("scale."));
  const playhead = useTimelineStore((state) => (moves ? state.playheadPosition : 0));
  const media = project.mediaLibrary.items.find((item) => item.id === clip?.mediaId);
  if (!bounds || !moves || !clip || !media) return bounds;
  const { transform } = clip, now = getAnimatedTransform(transform, clip.keyframes, Math.max(0, Math.min(clip.duration, playhead - clip.startTime)));
  const display = interpretedDisplaySize(media), fitted = resolveCanvasFitDimensions(transform.fitMode, display.width, display.height, project.settings.width, project.settings.height);
  if (!transform.scale.x || !transform.scale.y || !fitted.height) return bounds;
  const screen = bounds.height / (fitted.height * transform.scale.y), width = (bounds.width * now.scale.x) / transform.scale.x, height = (bounds.height * now.scale.y) / transform.scale.y;
  return {
    x: bounds.x + bounds.width / 2 + (now.position.x - transform.position.x) * screen - width / 2,
    y: bounds.y + bounds.height / 2 + (now.position.y - transform.position.y) * screen - height / 2, width, height,
  };
}
