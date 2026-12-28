import { shapeHasBox, type ShapeClip, type StickerClip, type SVGClip } from "@openreel/core";
import type { HandlePosition } from "./types";

interface Point { readonly x: number; readonly y: number }
export interface GraphicBox {
  /** Position as shares of the frame, rotation in degrees. */
  readonly position: Point;
  readonly scale: Point;
  readonly rotation: number;
  readonly anchor: Point;
  /** Size at scale 1, in pixels of the frame. */
  readonly base: { readonly width: number; readonly height: number };
}
interface Frame { readonly width: number; readonly height: number }

const SMALLEST = 8;
const turned = ({ x, y }: Point, degrees: number): Point => {
  const angle = (degrees * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
};
const moved = (box: GraphicBox, by: Point, frame: Frame): Point => ({ x: box.position.x + by.x / frame.width, y: box.position.y + by.y / frame.height });

/** The box after one handle was dragged by `delta` pixels of the frame: that side follows the pointer, the side across stays where it is. */
export function resizedGraphic(box: GraphicBox, handle: HandlePosition, delta: Point, frame: Frame, keepAspect: boolean): { position: Point; scale: Point } {
  const side = { x: handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0, y: handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0 };
  const local = turned(delta, -box.rotation), old = { x: box.base.width * Math.abs(box.scale.x), y: box.base.height * Math.abs(box.scale.y) };
  const grown = (axis: "x" | "y") => Math.max(SMALLEST, old[axis] + side[axis] * local[axis]);
  let size: Point = { x: grown("x"), y: grown("y") };
  if (keepAspect) {
    const byX = size.x / old.x, byY = size.y / old.y, grow = side.x && side.y ? (Math.abs(byX - 1) > Math.abs(byY - 1) ? byX : byY) : side.x ? byX : byY;
    const factor = Math.max(grow, SMALLEST / Math.min(old.x, old.y));
    size = { x: old.x * factor, y: old.y * factor };
  }
  const shift = (axis: "x" | "y") => (size[axis] - old[axis]) * (side[axis] > 0 ? box.anchor[axis] : side[axis] < 0 ? box.anchor[axis] - 1 : box.anchor[axis] - 0.5);
  return {
    position: moved(box, turned({ x: shift("x"), y: shift("y") }, box.rotation), frame),
    scale: { x: (size.x / box.base.width) * Math.sign(box.scale.x || 1), y: (size.y / box.base.height) * Math.sign(box.scale.y || 1) },
  };
}

/** Where an arrow or a line starts and ends, in pixels of the frame. */
export function graphicEnds(box: GraphicBox, frame: Frame): { from: Point; to: Point } {
  const width = box.base.width * box.scale.x, middle = (0.5 - box.anchor.y) * box.base.height * box.scale.y;
  const at = (share: number): Point => { const p = turned({ x: (share - box.anchor.x) * width, y: middle }, box.rotation); return { x: box.position.x * frame.width + p.x, y: box.position.y * frame.height + p.y }; };
  return { from: at(0), to: at(1) };
}

/** The arrow or line between two points, as thick as it was. */
export function graphicBetween(box: GraphicBox, from: Point, to: Point, frame: Frame): { position: Point; scale: Point; rotation: number } {
  const length = Math.max(SMALLEST, Math.hypot(to.x - from.x, to.y - from.y)), rotation = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  const anchor = turned({ x: box.anchor.x * length, y: (box.anchor.y - 0.5) * box.base.height * box.scale.y }, rotation);
  return { position: { x: (from.x + anchor.x) / frame.width, y: (from.y + anchor.y) / frame.height }, scale: { x: length / box.base.width, y: box.scale.y }, rotation };
}

/** Unscaled size in project pixels, as canvas-renderers draws it, so the selection box fits the shape. */
export const graphicBaseSize = (clip: ShapeClip | SVGClip | StickerClip, canvasWidth: number, canvasHeight: number) => {
  if (!("shapeType" in clip)) return { width: 200, height: 200 };
  const base = Math.min(canvasWidth, canvasHeight);
  const box = shapeHasBox(clip) ? clip.extent : null;
  return box
    ? { width: (box.width * base) / 1080, height: (box.height * base) / 1080 }
    : { width: base * 0.15, height: base * 0.15 };
};
