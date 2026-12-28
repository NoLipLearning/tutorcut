import { interpretedDisplaySize } from "@openreel/core/media/interpretation";
import { resolveCanvasFitDimensions } from "@openreel/core/video/canvas-fit";
import { useProjectStore } from "../../../stores/project-store";
import { useTimelineStore } from "../../../stores/timeline-store";
import { getAnimatedTransform } from "./canvas-renderers";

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
