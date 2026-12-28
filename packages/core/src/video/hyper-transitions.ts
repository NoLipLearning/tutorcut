/** The "Hyperjumper Style" moves between shots. The timing is here once; the drawing is WGSL or, without it, Canvas2D. */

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

const spot = (seed: number, i: number) => {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(i, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Between -1 and 1, changing smoothly every `size` rows. */
const drift = (seed: number, row: number, size: number) => {
  const at = row / size, i = Math.floor(at), f = at - i, q = f * f * (3 - 2 * f);
  return (spot(seed, i) * (1 - q) + spot(seed, i + 1) * q) * 2 - 1;
};

export interface TornSmear {
  readonly vertical: boolean;
  /** 1: the new shot comes in from the end (right, bottom), -1: from the start. */
  readonly side: number;
  /** Where the two shots meet, before the tear of a row moves it. */
  readonly front: number;
  /** Length of a color patch, and where the first one starts. */
  readonly cell: number;
  readonly start: number;
  /** Share of a patch that is picture; the rest is that much stretched. 1 is the untouched shot. */
  readonly keep: number;
  /** How far colors run together across the smear. */
  readonly soft: number;
  /** How far red and blue come apart along the smear. */
  readonly split: number;
  /** Per row: how far it is torn out of line, how far its picture jumped, and how wide the white of the torn paper is. */
  readonly rows: Float32Array<ArrayBuffer>;
}

/** The picture dragged into long color patches whose ends are torn into shreds; the next shot rips in the same way. In pixels. */
export function tornSmearAt(params: Params, p: number, w: number, h: number): TornSmear {
  const direction = params.direction, vertical = direction === "up" || direction === "down", span = vertical ? h : w, wide = vertical ? w : h;
  const side = direction === "right" || direction === "down" ? -1 : 1, tear = clamp(num(params.tear, 0.6), 0, 1), long = clamp(num(params.length, 0.8), 0, 1);
  const ramp = clamp(Math.min(p, 1 - p) / 0.22, 0, 1), pull = ramp * ramp * (3 - 2 * ramp);
  // Whole pixels, so an edge is as sharp on the canvas as it is on the graphics card.
  const cell = Math.max(2, Math.round(span * (0.1 + 0.55 * clamp(num(params.patch, 0.4), 0, 1)))), count = 216, rows = new Float32Array(count * 3);
  const size = 0.35 * Math.pow(7, clamp(num(params.size, 0.54), 0, 1)), pieces = clamp(num(params.pieces, 0), 0, 1), seed = Math.floor(num(params.seed, 0)) * 101, paper = clamp(num(params.paper, 0), 0, 1);
  const seam = clamp(Math.min(p, 1 - p) / 0.12, 0, 1);
  for (let row = 0; row < count; row++) {
    // Broad teeth, shreds in them, and hairs on those.
    let torn = tear * span * (0.13 * drift(3 + seed, row, 34 * size) + 0.1 * drift(5 + seed, row, 7 * size) + 0.075 * drift(7 + seed, row, Math.max(1, 1.6 * size)) * spot(9 + seed, row >> 3));
    if (pieces > 0) {
      // Strips of the old shot that hang on after the tear has passed, and then snap away one by one; others go ahead of it.
      const strip = Math.floor((row + 5 * drift(19 + seed, row, 5)) / Math.max(2, 9 * size)), roll = spot(23 + seed, strip);
      if (roll < pieces * 0.75) {
        const early = spot(29 + seed, strip) < 0.35, from = early ? 0.1 : 0.2, snap = 0.45 + 0.42 * spot(31 + seed, strip), out = clamp((p - from) / 0.2, 0, 1), back = clamp((p - snap) / 0.07, 0, 1);
        torn += side * (early ? -0.32 : 0.62) * (0.5 + 0.5 * spot(37 + seed, strip)) * span * out * (1 - back * back);
      }
    }
    rows[row * 3] = Math.round(torn);
    // Now and then a whole band has jumped: the sharp steps.
    const band = Math.floor((row + 6 * drift(11 + seed, row >> 5, 1)) / (13 * size));
    rows[row * 3 + 1] = spot(13 + seed, band) < 0.3 ? tear * pull * span * 0.22 * (spot(17 + seed, band) - 0.5) : 0;
    rows[row * 3 + 2] = Math.round(paper * seam * wide * 0.022 * (0.35 + 0.65 * spot(41 + seed, row)) * (0.4 + 0.6 * spot(43 + seed, row >> 2)));
  }
  const reach = 0.32, go = -reach + (1 + 2 * reach) * p;
  return {
    vertical, side, cell, rows, front: Math.round(span * (side > 0 ? 1 - go : go)), start: Math.round(-side * span * 0.55 * p),
    keep: 1 - pull * 0.97 * Math.pow(long, 0.35), soft: pull * wide * 0.05 * Math.min(1, long * 1.25), split: Math.round(pull * span * 0.06 * clamp(num(params.colors, 0), 0, 1)),
  };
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

export function drawTornSmear(ctx: Ctx, outgoing: CanvasImageSource, incoming: CanvasImageSource, w: number, h: number, params: Params, p: number): void {
  const { vertical, side, front, cell, start, keep, soft, split, rows } = tornSmearAt(params, p, w, h), span = vertical ? h : w, wide = vertical ? w : h, count = rows.length / 3;
  // Both shots with their colors run together across the smear, once for all rows.
  const shots = [outgoing, incoming].map((image, i) => {
    const run = spare(12 + i, w, h);
    average(run, w, h, soft < 0.5 ? 1 : 8, (to, n) => {
      const off = soft < 0.5 ? 0 : -soft * ((n + 0.5) / 8 - 0.5);
      to.drawImage(image, 0, 0, w, h);
      if (off) to.drawImage(image, vertical ? off : 0, vertical ? 0 : off, w, h);
    });
    if (!split) return run.canvas;
    // Red from ahead, blue from behind, each kept inside the shot.
    const apart = spare(14 + i, w, h), one = spare(16, w, h);
    apart.clearRect(0, 0, w, h);
    (["#f00", "#0f0", "#00f"] as const).forEach((color, k) => {
      const off = (k - 1) * split;
      one.globalCompositeOperation = "source-over";
      for (const [x, stretch] of [[0, 0], [off, 1]] as const) {
        if (stretch || off === 0) one.drawImage(run.canvas, vertical ? 0 : x, vertical ? x : 0);
        else if (vertical) one.drawImage(run.canvas, 0, off > 0 ? 0 : h - 1, w, 1, 0, 0, w, h);
        else one.drawImage(run.canvas, off > 0 ? 0 : w - 1, 0, 1, h, 0, 0, w, h);
      }
      one.globalCompositeOperation = "multiply"; one.fillStyle = color; one.fillRect(0, 0, w, h);
      apart.globalCompositeOperation = k ? "lighter" : "source-over"; apart.drawImage(one.canvas, 0, 0);
    });
    one.globalCompositeOperation = apart.globalCompositeOperation = "source-over";
    return apart.canvas;
  });
  ctx.clearRect(0, 0, w, h);
  for (let row = 0; row < count; row++) {
    const top = Math.round((row * wide) / count), tall = Math.round(((row + 1) * wide) / count) - top;
    if (tall <= 0) continue;
    const tear = rows[row * 3], step = rows[row * 3 + 1], paper = rows[row * 3 + 2], meet = front + tear, first = start + tear;
    const cuts = new Set([0, span]);
    if (meet > 0 && meet < span) cuts.add(meet);
    for (let at = first + Math.ceil(-first / cell) * cell; at < span; at += cell) if (at > 0) cuts.add(at);
    const edges = [...cuts].sort((a, b) => a - b);
    const put = (shot: CanvasImageSource, from: number, length: number, a: number, b: number) => {
      if (b <= a) return;
      if (vertical) ctx.drawImage(shot, top, from, tall, length, top, a, tall, b - a);
      else ctx.drawImage(shot, from, top, length, tall, a, top, b - a, tall);
    };
    for (let i = 0; i < edges.length - 1; i++) {
      const a = edges[i], b = edges[i + 1], middle = (a + b) / 2, base = first + Math.floor((middle - first) / cell) * cell, shot = shots[(middle - meet) * side >= 0 ? 1 : 0];
      const at = (x: number) => base + (x - base) * keep + step, back = (from: number) => Math.round(clamp(base + (from - step - base) / keep, a, b));
      // Past the ends of the shot its last pixels go on.
      const low = back(0), high = back(span);
      put(shot, 0, 1, a, low);
      put(shot, Math.max(0, at(low)), Math.max(0.01, Math.min(span, at(high)) - Math.max(0, at(low))), low, high);
      put(shot, span - 1, 1, high, b);
    }
    if (paper) {
      const from = side > 0 ? meet - paper : meet;
      ctx.fillStyle = "#f4efe4";
      if (vertical) ctx.fillRect(top, from, tall, paper); else ctx.fillRect(from, top, paper, tall);
    }
  }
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
