import { drawVisualizer, type VisualizerLevels } from "../audio/visualizer";
import { drawShapePathCentered } from "./shape-path";
import type { GradientStyle, MotionShaderFill, ShapeClip } from "./types";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface DrawShapeOptions {
  readonly anchor?: { readonly x: number; readonly y: number };
  /** The scale already on `ctx`. A `keepLines` shape is laid out without it, so its lines and corners keep their size. */
  readonly scale?: { readonly x: number; readonly y: number };
  /** The sound at this moment, for a visualizer. */
  readonly levels?: VisualizerLevels;
  readonly shaderFill?: (shader: MotionShaderFill, width: number, height: number) => CanvasImageSource | null;
}

/** The shapes that take their size from `extent`. An arrow does so only with `keepLines`: older ones are the small tile. */
export const shapeHasBox = (shape: Pick<ShapeClip, "extent" | "shapeType" | "style">): boolean =>
  Boolean(shape.extent) && (["rectangle", "circle", "ellipse", "line"].includes(shape.shapeType) || (shape.shapeType === "arrow" && shape.style.keepLines === true));

/** An arrow from left to right. The head goes by the thickness, so a long arrow does not get a long head. */
function arrowPath(ctx: Ctx, cx: number, cy: number, width: number, height: number): void {
  const left = cx - width / 2, right = cx + width / 2, head = right - Math.min(width * 0.7, height * 0.9), shaft = height * 0.17;
  // The tail starts narrow, which reads as pointing even when the head is small.
  ctx.moveTo(left, cy - shaft * 0.45);
  ctx.lineTo(head, cy - shaft);
  ctx.lineTo(head, cy - height / 2);
  ctx.lineTo(right, cy);
  ctx.lineTo(head, cy + height / 2);
  ctx.lineTo(head, cy + shaft);
  ctx.lineTo(left, cy + shaft * 0.45);
  ctx.closePath();
}

function gradientOf(ctx: Ctx, gradient: GradientStyle, w: number, h: number): CanvasGradient {
  const angle = ((gradient.angle || 0) * Math.PI) / 180, dx = (Math.cos(angle) * w) / 2, dy = (Math.sin(angle) * h) / 2;
  const made = gradient.type === "linear" ? ctx.createLinearGradient(-dx, -dy, dx, dy) : ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h) / 2);
  for (const stop of gradient.stops) made.addColorStop(stop.offset, stop.color);
  return made;
}

/** A polygon that was given no points of its own. */
const HEXAGON = Array.from({ length: 6 }, (_, i) => ({ x: 0.5 + Math.cos((i * Math.PI) / 3) / 2, y: 0.5 + Math.sin((i * Math.PI) / 3) / 2 }));

/**
 * Draws a shape at the origin of `ctx`, whose place, rotation, scale and opacity are already set. The one and only
 * drawing of 2D shapes: the preview and the export both use it. Sizes of lines, corners and shadows are pixels of a
 * 1080-line frame.
 */
export function drawShape(ctx: Ctx, shape: ShapeClip, width: number, height: number, options: DrawShapeOptions = {}): void {
  const { style, shapeType } = shape, { anchor, levels } = options;
  const opacity = ctx.globalAlpha, base = Math.min(width, height), unit = base / 1080, size = base * 0.15, half = size / 2;
  const keep = style.keepLines && options.scale ? options.scale : { x: 1, y: 1 };
  if (keep.x === 0 || keep.y === 0) return;
  const box = shapeHasBox(shape) ? { w: shape.extent!.width * unit * Math.abs(keep.x), h: shape.extent!.height * unit * Math.abs(keep.y) } : null;
  const cx = box ? (0.5 - (anchor?.x ?? 0.5)) * box.w : 0, cy = box ? (0.5 - (anchor?.y ?? 0.5)) * box.h : 0;
  ctx.save();
  if (box && style.keepLines) ctx.scale(1 / Math.abs(keep.x), 1 / Math.abs(keep.y));

  if (style.shadow) {
    ctx.shadowColor = style.shadow.color;
    ctx.shadowBlur = style.shadow.blur * unit;
    ctx.shadowOffsetX = style.shadow.offsetX * unit;
    ctx.shadowOffsetY = style.shadow.offsetY * unit;
  }

  if (shape.visualizer) {
    if (levels && box) {
      ctx.globalAlpha = opacity * (style.fill.opacity ?? 1);
      drawVisualizer(ctx, shape.visualizer.kind, levels, cx, cy, box.w, box.h, style.fill.color ?? "#ffffff");
    }
    ctx.restore();
    return;
  }

  ctx.beginPath();
  switch (shapeType) {
    case "rectangle": {
      const w = box?.w ?? size, h = box?.h ?? size, x = cx - w / 2, y = cy - h / 2, r = Math.min((style.cornerRadius ?? 0) * unit, w / 2, h / 2);
      if (r > 0) ctx.roundRect(x, y, w, h, r);
      else ctx.rect(x, y, w, h);
      break;
    }
    case "circle":
    case "ellipse":
      ctx.ellipse(cx, cy, (box?.w ?? size) / 2, (box?.h ?? size) / 2, 0, 0, Math.PI * 2);
      break;
    case "triangle":
      ctx.moveTo(0, -half);
      ctx.lineTo(half, half);
      ctx.lineTo(-half, half);
      ctx.closePath();
      break;
    case "arrow":
      if (box) arrowPath(ctx, cx, cy, box.w, box.h);
      else {
        const head = half - size * 0.3, wide = size * 0.3, shaft = size * 0.15;
        ctx.moveTo(-half, -shaft);
        for (const [x, y] of [[head, -shaft], [head, -wide], [half, 0], [head, wide], [head, shaft], [-half, shaft]]) ctx.lineTo(x, y);
        ctx.closePath();
      }
      break;
    case "line":
      ctx.moveTo(cx - (box?.w ?? size) / 2, cy);
      ctx.lineTo(cx + (box?.w ?? size) / 2, cy);
      break;
    case "star": {
      const points = style.points || 5, inner = half * (style.innerRadius || 0.5);
      ctx.moveTo(0, -half);
      for (let i = 1; i < points * 2; i++) {
        const radius = i % 2 ? inner : half, angle = (i * Math.PI) / points - Math.PI / 2;
        ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      }
      ctx.closePath();
      break;
    }
    case "polygon":
      (shape.points && shape.points.length > 1 ? shape.points : HEXAGON).forEach(({ x, y }, i) => (i ? ctx.lineTo(x * size - half, y * size - half) : ctx.moveTo(x * size - half, y * size - half)));
      ctx.closePath();
      break;
    case "path":
      drawShapePathCentered(ctx, shape, size);
      break;
  }

  if (style.fill.type !== "none") {
    ctx.globalAlpha = opacity * (style.fill.opacity ?? 1);
    const picture = style.fill.type === "shader" && style.fill.shader ? options.shaderFill?.(style.fill.shader, box?.w ?? size, box?.h ?? size) : null;
    if (picture) {
      ctx.save();
      ctx.clip();
      if (box) ctx.drawImage(picture, cx - box.w / 2, cy - box.h / 2, box.w, box.h);
      else ctx.drawImage(picture, -half, -half, size, size);
      ctx.restore();
    } else {
      ctx.fillStyle = style.fill.type === "gradient" && style.fill.gradient ? gradientOf(ctx, style.fill.gradient, box?.w ?? size, box?.h ?? size) : style.fill.color || "#000000";
      ctx.fill();
    }
  }

  if (style.stroke?.width > 0) {
    ctx.globalAlpha = opacity * (style.stroke.opacity ?? 1);
    ctx.strokeStyle = style.stroke.color;
    ctx.lineWidth = style.stroke.width * unit;
    ctx.lineCap = style.stroke.lineCap || "butt";
    ctx.lineJoin = style.stroke.lineJoin || "miter";
    if (style.stroke.dashArray) {
      ctx.setLineDash(style.stroke.dashArray.map((length) => length * unit));
      ctx.lineDashOffset = (style.stroke.dashOffset || 0) * unit;
    }
    ctx.stroke();
  }
  ctx.restore();
}
