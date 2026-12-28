import type { ShapeClip, StickerClip, SVGClip, TextClip } from "@openreel/core";
import type { MediaItem, Project } from "@openreel/core/types/project";
import type { Transform } from "@openreel/core/types/timeline";
import { interpretedDisplaySize } from "@openreel/core/media/interpretation";
import { resolveCanvasFitDimensions } from "@openreel/core/video/canvas-fit";
import { getCompoundClipId } from "@openreel/core/timeline/timeline-items";
import { getAnimatedTransform } from "./canvas-renderers";
import { graphicBaseSize } from "./graphic-handles";
import { textSelectionLayout } from "./text-selection-layout";

interface Point { readonly x: number; readonly y: number }
export interface PickedItem { readonly type: "clip" | "text-clip" | "shape-clip"; readonly id: string; readonly trackId: string }

/** How wide the longest line is and how many there are, in pixels of the frame. */
export type MeasureText = (clip: TextClip) => { readonly width: number; readonly lines: number };

/** From the middle of an item, along its own sides. */
function local(point: Point, middle: Point, rotation: number): Point {
  const angle = (-rotation * Math.PI) / 180, x = point.x - middle.x, y = point.y - middle.y;
  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
}

type Timed = { readonly startTime: number; readonly duration: number; readonly transform: Transform; readonly keyframes?: ShapeClip["keyframes"] };
const now = (clip: Timed, time: number): Transform => (clip.keyframes?.length ? getAnimatedTransform(clip.transform, clip.keyframes, time - clip.startTime) : clip.transform);

/** Size at scale 1, in pixels of the frame. */
export function graphicSize(clip: ShapeClip | SVGClip | StickerClip, width: number, height: number) {
  if (clip.type !== "svg") return graphicBaseSize(clip, width, height);
  const { viewBox } = clip as SVGClip, ratio = (viewBox?.width || 200) / (viewBox?.height || 200);
  return ratio > 1 ? { width, height: width / ratio } : { width: height * ratio, height };
}

/**
 * What lies on top at a point of the picture (pixels of the frame), as someone pressing there would see it.
 * Null over nothing, and over things that can't be picked up here: locked tracks, captions and parts of a graphic.
 */
export function itemAtPoint(project: Project, time: number, point: Point, measure: MeasureText, { width, height, par }: { width: number; height: number; par: number }): PickedItem | null {
  const media = new Map(project.mediaLibrary.items.map((item: MediaItem) => [item.id, item]));
  const at = (clip: { startTime: number; duration: number }) => time >= clip.startTime && time < clip.startTime + clip.duration;
  const answer = (type: PickedItem["type"], clip: { id: string; trackId: string; metadata?: unknown }, locked: boolean): PickedItem | null =>
    locked || (clip.metadata as Record<string, unknown> | undefined)?.graphicInstanceId ? null : { type, id: clip.id, trackId: clip.trackId };
  for (const track of project.timeline.tracks) {
    if (track.hidden || track.type === "audio") continue;
    const captions = track.role === "captions" || track.name.trim().toLowerCase() === "captions";
    for (const clip of [...(project.textClips ?? [])].reverse()) {
      if (clip.trackId !== track.id || !at(clip) || !clip.text.trim()) continue;
      const transform = now(clip, time), size = measure(clip), { left, top, ...box } = textSelectionLayout(size.width, size.lines, clip.style.fontSize * clip.style.lineHeight, clip.style, transform);
      const spot = local(point, { x: transform.position.x * width, y: transform.position.y * height }, transform.rotation);
      if (spot.x >= left && spot.x <= left + box.width && spot.y >= top && spot.y <= top + box.height) return captions ? null : answer("text-clip", clip, track.locked);
    }
    const graphics = [...(project.shapeClips ?? []), ...(project.svgClips ?? []), ...(project.stickerClips ?? [])] as (ShapeClip | SVGClip | StickerClip)[];
    for (const clip of graphics.reverse()) {
      if (clip.trackId !== track.id || !at(clip)) continue;
      const transform = now(clip, time), size = graphicSize(clip, width, height), spot = local(point, { x: transform.position.x * width, y: transform.position.y * height }, transform.rotation);
      if (Math.abs(spot.x) <= Math.abs(size.width * transform.scale.x) / 2 && Math.abs(spot.y) <= Math.abs(size.height * transform.scale.y) / 2) return answer("shape-clip", clip, track.locked);
    }
    for (const clip of track.clips) {
      const item = media.get(clip.mediaId), nested = getCompoundClipId(clip) !== null;
      if (!at(clip) || (!nested && (!item || item.type === "audio"))) continue;
      const transform = now(clip as Timed, time), display = item ? interpretedDisplaySize(item) : { width, height }, size = resolveCanvasFitDimensions(transform.fitMode, display.width || width, display.height || height, width, height);
      const spot = local(point, { x: width / 2 + transform.position.x * par, y: height / 2 + transform.position.y }, transform.rotation);
      if (Math.abs(spot.x) <= Math.abs(size.width * transform.scale.x) / 2 && Math.abs(spot.y) <= Math.abs(size.height * transform.scale.y) / 2) return answer("clip", clip, track.locked);
    }
  }
  return null;
}
