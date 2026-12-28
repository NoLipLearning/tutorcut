import type { ShapeClip, ShapeLens } from "./types";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * A lens is a shape that shows what lies under it blurred, in squares, lit, enlarged or marked. The shape itself is drawn on a
 * layer of its own and only says where: its place, size, rotation, keyframes, movements and fades all work as for any
 * other shape. The preview and the export both end in `drawLens`.
 */
export function lensOf(clip: { readonly type?: string; readonly style?: unknown }): ShapeLens | undefined {
  return clip.type === "shape" ? (clip as ShapeClip).style?.lens : undefined;
}

/** The shape as the mask of its lens, and its outline, which is drawn over the result. */
export function lensParts(clip: ShapeClip): { mask: ShapeClip; outline: ShapeClip | null } {
  const { lens: _lens, shadow: _shadow, ...style } = clip.style;
  return {
    mask: { ...clip, blendMode: undefined, style: { ...style, fill: { type: "solid", color: "#ffffff", opacity: 1 }, stroke: { ...style.stroke, width: 0 } } },
    outline: style.stroke.width > 0 ? { ...clip, style: { ...style, fill: { ...style.fill, type: "none" } } } : null,
  };
}

const canvasOf = (width: number, height: number): { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } => {
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height))), ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
};
const share = (value: number | undefined, otherwise: number) => Math.max(0, Math.min(100, value !== undefined && Number.isFinite(value) ? value : otherwise)) / 100;

/** Blurs as if the picture went on past its edges, so nothing darkens or shows through there. */
function blurred(source: OffscreenCanvas, radius: number): OffscreenCanvas {
  const { width, height } = source, pad = Math.ceil(radius * 3), wide = canvasOf(width + pad * 2, height + pad * 2), done = canvasOf(width, height);
  for (const [sx, sw, dx, dw] of [[0, 1, 0, pad], [width - 1, 1, pad + width, pad], [0, width, pad, width]])
    for (const [sy, sh, dy, dh] of [[0, 1, 0, pad], [height - 1, 1, pad + height, pad], [0, height, pad, height]]) wide.ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
  done.ctx.filter = `blur(${radius}px)`;
  done.ctx.drawImage(wide.canvas, -pad, -pad);
  return done.canvas;
}

export interface LensPlace {
  /** The middle of the shape, as shares of the frame. */
  readonly x: number;
  readonly y: number;
  /** How visible the shape is at this moment, 0 to 1. */
  readonly opacity: number;
  /** The marker's color. */
  readonly color?: string;
}

/** Changes what `ctx` holds where `mask` (as large as the frame) is filled. */
export function drawLens(ctx: Ctx, mask: CanvasImageSource, lens: ShapeLens, place: LensPlace): void {
  const { width, height } = ctx.canvas, base = Math.min(width, height), amount = share(lens.amount, 50), edge = share(lens.edge, 0);
  if (width < 1 || height < 1 || place.opacity <= 0) return;
  const where = canvasOf(width, height);
  if (edge > 0) where.ctx.filter = `blur(${edge * 0.04 * base}px)`;
  where.ctx.drawImage(mask, 0, 0, width, height);
  where.ctx.filter = "none";
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    if (lens.kind === "light") {
      // Half faded, the shape would only half clear its own place; clearing it again leaves the edge soft and the middle bright.
      const dark = canvasOf(width, height), times = place.opacity >= 0.99 ? 1 : Math.min(12, Math.ceil(3 / place.opacity));
      dark.ctx.fillStyle = `rgba(0, 0, 0, ${amount * place.opacity})`;
      dark.ctx.fillRect(0, 0, width, height);
      dark.ctx.globalCompositeOperation = "destination-out";
      for (let i = 0; i < times; i++) dark.ctx.drawImage(where.canvas, 0, 0);
      ctx.drawImage(dark.canvas, 0, 0);
      return;
    }
    if (lens.kind === "marker") {
      where.ctx.globalCompositeOperation = "source-in";
      where.ctx.fillStyle = place.color ?? "#ffe94a";
      where.ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = amount;
      ctx.globalCompositeOperation = "multiply";
      ctx.drawImage(where.canvas, 0, 0);
      return;
    }
    const copy = canvasOf(width, height);
    copy.ctx.drawImage(ctx.canvas, 0, 0);
    let shown = copy.canvas;
    if (lens.kind === "blur") shown = blurred(copy.canvas, Math.max(0.5, amount * 0.06 * base));
    else if (lens.kind === "pixels") {
      // The squares hang on the middle of the shape, so they travel with it.
      const cell = Math.max(2, (0.01 + amount * 0.09) * base), left = -(((-place.x * width) % cell) + cell) % cell, top = -(((-place.y * height) % cell) + cell) % cell;
      const cols = Math.ceil((width - left) / cell), rows = Math.ceil((height - top) / cell), small = canvasOf(cols * 4, rows * 4), tiny = canvasOf(cols, rows), big = canvasOf(width, height);
      small.ctx.drawImage(copy.canvas, (-left / cell) * 4, (-top / cell) * 4, (width / cell) * 4, (height / cell) * 4);
      tiny.ctx.drawImage(small.canvas, 0, 0, cols, rows);
      // Squares cut by the edge of the frame are averaged with nothing there: make them solid.
      for (let i = 0; i < 6; i++) tiny.ctx.drawImage(tiny.canvas, 0, 0);
      big.ctx.imageSmoothingEnabled = false;
      big.ctx.drawImage(tiny.canvas, left, top, cols * cell, rows * cell);
      shown = big.canvas;
    } else if (lens.kind === "magnify") {
      const zoom = 1 + amount * 4, big = canvasOf(width, height), x = place.x * width, y = place.y * height;
      big.ctx.drawImage(copy.canvas, x - x * zoom, y - y * zoom, width * zoom, height * zoom);
      shown = big.canvas;
    }
    where.ctx.globalCompositeOperation = "source-in";
    where.ctx.drawImage(shown, 0, 0);
    ctx.drawImage(where.canvas, 0, 0);
  } finally {
    ctx.restore();
  }
}
