import type { Transform } from "../types/timeline";

type Placement = Partial<Pick<Transform, "position" | "scale" | "rotation" | "anchor" | "opacity" | "borderRadius" | "fitMode" | "crop">> & {
  readonly rotate3d?: { readonly x?: number; readonly y?: number; readonly z?: number };
};

/**
 * True when a clip shows its whole picture, fitted into the frame, which is how the transition engine lays out its
 * inputs anyway. Any other clip (zoomed, moved, turned, cropped, see-through) has to be laid out before the blend, or
 * it would jump to its plain size for as long as the transition lasts.
 */
export function clipFillsFrameAsIs(transform: Placement | undefined): boolean {
  if (!transform) return true;
  const { position, scale, rotation, anchor, opacity, borderRadius, fitMode, crop, rotate3d } = transform;
  return (position?.x ?? 0) === 0 && (position?.y ?? 0) === 0 && (scale?.x ?? 1) === 1 && (scale?.y ?? 1) === 1
    && (rotation ?? 0) === 0 && (anchor?.x ?? 0.5) === 0.5 && (anchor?.y ?? 0.5) === 0.5 && (opacity ?? 1) === 1
    && !borderRadius && (fitMode ?? "contain") === "contain" && !crop
    && !rotate3d?.x && !rotate3d?.y && !rotate3d?.z;
}
