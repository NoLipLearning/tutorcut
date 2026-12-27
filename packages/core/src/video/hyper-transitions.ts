/** The two "Hyperjumper Style" moves between shots. The timing is here once; the drawing is WGSL or, without it, Canvas2D. */

type Params = Readonly<Record<string, unknown>>;
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

/** Share of the whole way the strip has travelled: a hard start, a little too far, and back. */
function travelled(p: number, overshoot: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const go = 0.72;
  if (p < go) {
    const q = p / go;
    return (1 + overshoot) * (q < 0.5 ? 4 * q ** 3 : 1 - (2 - 2 * q) ** 3 / 2);
  }
  const back = (p - go) / (1 - go);
  return 1 + overshoot * (1 - back * back * (3 - 2 * back));
}

/** Where the strip is (in screens, signed) and how long the smear is, as a share of that distance. */
export function stripWhipAt(params: Params, p: number): { x: number; y: number; blur: number } {
  const overshoot = clamp(num(params.overshoot, 0.06), 0, 0.5);
  const at = travelled(p, overshoot), speed = Math.abs(travelled(Math.min(1, p + 0.07), overshoot) - travelled(Math.max(0, p - 0.07), overshoot));
  const direction = params.direction;
  const signed = direction === "right" || direction === "down" ? at : -at;
  const vertical = direction === "up" || direction === "down";
  return { x: vertical ? 0 : signed, y: vertical ? signed : 0, blur: at > 0 ? (speed * clamp(num(params.blur, 1), 0, 3)) / at : 0 };
}

/** How bright the burst is (1 = white) and which shot it is on. `hold` is the share of the time spent on white. */
export function lightBurstAt(params: Params, p: number): { amount: number; incoming: boolean } {
  const grow = (1 - clamp(num(params.hold, 0.2), 0, 0.95)) / 2;
  if (p < grow) return { amount: p / grow, incoming: false };
  return { amount: clamp((1 - p) / grow, 0, 1), incoming: p >= 0.5 };
}

const spares: OffscreenCanvasRenderingContext2D[] = [];
function spare(level: number, w: number, h: number): OffscreenCanvasRenderingContext2D {
  // Finer steps than 8 bits where the browser has them, so many faint drawings add up without drifting darker.
  const ctx = (spares[level] ??= new OffscreenCanvas(w, h).getContext("2d", { colorType: "float16" } as CanvasRenderingContext2DSettings)!);
  if (ctx.canvas.width !== w || ctx.canvas.height !== h) Object.assign(ctx.canvas, { width: w, height: h });
  return ctx;
}

/**
 * Puts the average of `count` drawings on the canvas, half with half. Adding them one after the other would lose everything
 * the later ones say: at a thirtieth of its strength a drawing changes a color by less than one step.
 */
function average(ctx: Ctx, w: number, h: number, count: number, draw: (ctx: Ctx, i: number) => void, first = 0, level = 0): void {
  if (count === 1) {
    ctx.clearRect(0, 0, w, h);
    return draw(ctx, first);
  }
  const half = Math.ceil(count / 2), other = spare(level, w, h);
  average(ctx, w, h, half, draw, first, level + 1);
  average(other, w, h, count - half, draw, first + half, level + 1);
  ctx.save();
  ctx.globalAlpha = (count - half) / count;
  ctx.drawImage(other.canvas, 0, 0);
  ctx.restore();
}

export function drawStripWhip(ctx: Ctx, outgoing: CanvasImageSource, incoming: CanvasImageSource, w: number, h: number, params: Params, p: number): void {
  const { x, y, blur } = stripWhipAt(params, p);
  const vertical = x === 0, span = vertical ? h : w, at = vertical ? y : x, side = at < 0 ? 1 : -1;
  const strip = spare(11, w, h);
  average(strip, w, h, 32, (ctx, i) => {
    const off = (at - blur * Math.abs(at) * ((i + 0.5) / 32 - 0.5)) * span;
    const put = (image: CanvasImageSource, offset: number, mirrored = false) => {
      ctx.save();
      ctx.translate(vertical ? 0 : offset, vertical ? offset : 0);
      if (mirrored) {
        ctx.translate(vertical ? 0 : w, vertical ? h : 0);
        ctx.scale(vertical ? 1 : -1, vertical ? -1 : 1);
      }
      ctx.drawImage(image, 0, 0, w, h);
      ctx.restore();
    };
    put(outgoing, off);
    // The smear can reach back past the start of the strip.
    if (off * at < 0) put(outgoing, off - side * span, true);
    put(incoming, off + side * span);
    if (Math.abs(off) > span) put(incoming, off + side * 2 * span, true);
  });
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(strip.canvas, 0, 0);
}

export function drawLightBurst(ctx: Ctx, outgoing: CanvasImageSource, incoming: CanvasImageSource, w: number, h: number, params: Params, p: number): void {
  const { amount: a, incoming: second } = lightBurstAt(params, p);
  const image = second ? incoming : outgoing;
  const center = (params.center as { x: number; y: number } | undefined) ?? { x: 0.5, y: 0.45 };
  const cx = w * center.x, cy = h * center.y, stretch = clamp(num(params.stretch, 0.7), 0, 1);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(image, 0, 0, w, h);
  if (a <= 0) return;
  // No streak gets darker than a dim copy of the shot itself.
  const dim = spare(8, w, h), streaks = spare(9, w, h);
  dim.fillStyle = "#000";
  dim.fillRect(0, 0, w, h);
  dim.globalAlpha = 0.4;
  dim.drawImage(image, 0, 0, w, h);
  dim.globalAlpha = 1;
  average(streaks, w, h, 24, (ctx, i) => {
    const scale = 1 / (1 - (stretch * a * 0.92 * (i + 0.5)) / 24);
    ctx.drawImage(image, cx - cx * scale, cy - cy * scale, w * scale, h * scale);
    ctx.globalCompositeOperation = "lighten";
    ctx.drawImage(dim.canvas, 0, 0);
    ctx.globalCompositeOperation = "source-over";
  });
  const bright = spare(10, w, h);
  bright.clearRect(0, 0, w, h);
  bright.drawImage(streaks.canvas, 0, 0);
  bright.globalCompositeOperation = "lighter";
  for (let gain = a * 1.1; gain > 0; gain--) {
    bright.globalAlpha = Math.min(1, gain);
    bright.drawImage(streaks.canvas, 0, 0);
  }
  bright.globalAlpha = 1;
  bright.globalCompositeOperation = "source-over";
  const q = clamp(a / 0.25, 0, 1);
  ctx.save();
  ctx.globalAlpha = q * q * (3 - 2 * q);
  ctx.drawImage(bright.canvas, 0, 0);
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = 1;
  const far = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
  const light = ctx.createRadialGradient(cx, cy, 0, cx, cy, far);
  for (let i = 0; i <= 16; i++) {
    const at = a ** 4 * 1.7 - ((far / h) * (1.6 - 1.6 * a) * i) / 16;
    light.addColorStop(i / 16, `rgba(255,255,255,${clamp(at, 0, 1)})`);
  }
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}
