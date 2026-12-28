/**
 * Neon Outline's electric kinds: short glowing lines that race along the edge of the person, or of a cut-out. The edge is
 * followed as a path, so the lines run around it at an even speed and stay on it while it moves.
 */
import { hash } from "./hyper-parts";
import { areaOf, traceOutlines, type Loop, type Point } from "./outline-trace";

export const ELECTRIC_MODES = ["runner", "ignition", "impact", "heartbeat", "reverse"] as const;
export const isElectric = (effect: { readonly type: string; readonly params: Readonly<Record<string, unknown>> }): boolean =>
  effect.type === "hyper-outline" && (ELECTRIC_MODES as readonly unknown[]).includes(effect.params.mode);

interface Path { readonly points: Loop; readonly long: number }
/** Points of a path stand this far apart, in shares of the picture's height. */
const STEP = 1 / 270;

/** The edges of a shape (0 to 255 per point) as even, smooth paths in shares of the picture's height, longest first. Specks and pinholes are left out. */
export function contourPaths(alpha: ArrayLike<number>, width: number, height: number): Path[] {
  const loops = traceOutlines(alpha, width, height).filter((loop) => Math.abs(areaOf(loop)) > width * height * 0.0025);
  return loops.map((loop): Path => {
    let points = loop.map(([x, y]): Point => [(x + 0.5) / height, (y + 0.5) / height]);
    for (let round = 0; round < 3; round++) points = points.map((_, i) => { const at = (k: number) => points[(i + k + points.length) % points.length]; return [(at(-2)[0] + at(-1)[0] * 2 + at(0)[0] * 3 + at(1)[0] * 2 + at(2)[0]) / 9, (at(-2)[1] + at(-1)[1] * 2 + at(0)[1] * 3 + at(1)[1] * 2 + at(2)[1]) / 9]; });
    if (areaOf(points) < 0) points.reverse();
    // The path starts at the point furthest up above its middle, which moves little from frame to frame.
    const middle = points.reduce((sum, [x]) => sum + x, 0) / points.length;
    let first = 0, best = Infinity;
    points.forEach(([x, y], i) => { const far = y + Math.abs(x - middle) * 0.6; if (far < best) { best = far; first = i; } });
    points = [...points.slice(first), ...points.slice(0, first)];
    const even: Point[] = [];
    let left = 0, long = 0;
    for (let i = 0; i < points.length; i++) {
      const [x, y] = points[i], [a, b] = points[(i + 1) % points.length], far = Math.hypot(a - x, b - y);
      for (; left < far; left += STEP) even.push([x + ((a - x) * left) / far, y + ((b - y) * left) / far]);
      left -= far; long += far;
    }
    return { points: even, long };
  }).filter(({ points }) => points.length > 12).sort((a, b) => b.long - a.long);
}

const wrap = (value: number, size: number) => ((value % size) + size) % size;
const num = (value: unknown, or: number) => (typeof value === "number" && Number.isFinite(value) ? value : or);
type Ctx = OffscreenCanvasRenderingContext2D;

/** One line on the edge: where its middle is and how long it is, in shares of the height, and how bright it is. */
export interface ElectricLine { readonly path: number; readonly at: number; readonly long: number; readonly light: number; readonly way: 1 | -1; readonly second: boolean; readonly id: number }

export function electricLines(paths: readonly { readonly long: number }[], p: Readonly<Record<string, unknown>>, time: number, height: number): ElectricLine[] {
  const count = Math.round(Math.max(0, Math.min(100, num(p.lines, 12)))), long = Math.max(2, num(p.lineLength, 65)) / height, speed = num(p.travel, 380) / height, life = Math.max(0.02, num(p.life, 0.22)), seed = Math.floor(num(p.seed, 1)) % 9999, mode = String(p.mode);
  const all = paths.reduce((sum, path) => sum + path.long, 0);
  if (!all) return [];
  return Array.from({ length: count }, (_, i): ElectricLine => {
    const roll = (n: number, turn = 0) => hash(seed + i * 3, turn, n), way = p.direction === "cw" ? 1 : p.direction === "ccw" ? -1 : roll(201) < 0.5 ? 1 : -1;
    // Racing lines live long and only blink; the others come and go somewhere else each time.
    const span = mode === "runner" || mode === "heartbeat" ? life * 9 : life * (mode === "ignition" ? 1.6 : 3), pace = span * (0.7 + 0.6 * roll(202)), turn = Math.floor(time / pace + roll(203)), age = wrap(time / pace + roll(203), 1);
    const place = (n: number) => { let spot = roll(n, turn) * all, path = 0; while (path < paths.length - 1 && spot >= paths[path].long) spot -= paths[path++].long; return [path, spot] as const; };
    const [path, spot] = mode === "impact" || mode === "reverse" ? [0, 0] as const : place(204), size = paths[path].long, own = Math.min(size * 0.45, long * (0.6 + 0.8 * roll(205, turn)));
    const fast = speed * (0.6 + 0.8 * roll(206)), up = Math.min(1, age / 0.12), down = Math.min(1, (1 - age) / 0.3);
    let at = spot + way * fast * time, light = Math.min(up, down);
    if (mode === "ignition") { at = spot + way * fast * 0.15 * age * pace; light *= roll(207, Math.floor(time * 24)) < 0.8 ? 1 : 0.15; }
    if (mode === "impact") { at = (num(p.from, 0) / 100) * size + way * size * 0.5 * (1 - (1 - age) ** 2) * (0.35 + 0.65 * roll(208, turn)); light = Math.min(1, (1 - age) * 1.6); }
    if (mode === "reverse") { at = (num(p.from, 0) / 100) * size + way * size * 0.5 * (1 - age) ** 1.5 * (0.35 + 0.65 * roll(208, turn)); light = Math.min(1, age * 3) * down; }
    if (mode === "heartbeat") { const beat = wrap(time * 1.2, 1); light *= 0.25 + 0.75 * Math.max(Math.exp(-beat * 9), beat > 0.22 ? 0.7 * Math.exp(-(beat - 0.22) * 9) : 0); }
    return { path, at: wrap(at, size), long: own, light: Math.max(0, light), way, second: roll(209) < 0.4, id: i };
  }).filter((line) => line.light > 0.01);
}

/** Draws the lines over `picture`. `shape` is the person or the cut-out, as big as the picture; without one there is nothing to run along. */
export function drawElectric(ctx: Ctx, picture: CanvasImageSource, shape: OffscreenCanvas | null, w: number, h: number, p: Readonly<Record<string, unknown>>): void {
  const keep = Math.max(0, Math.min(1, num(p.keep, 35) / 100)), amount = Math.max(0, Math.min(1, num(p.amount, 100) / 100));
  ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
  ctx.drawImage(picture, 0, 0, w, h);
  if (amount <= 0) return;
  // The picture is only made darker, and stays as see-through as it was.
  ctx.globalCompositeOperation = "source-atop"; ctx.fillStyle = `rgba(0,0,0,${(1 - keep) * amount})`; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
  if (!shape) return;
  const make = (a: number, b: number) => new OffscreenCanvas(a, b).getContext("2d", { willReadFrequently: a < w })!;
  const th = Math.min(h, 360), tw = Math.max(2, Math.round((w * th) / h)), small = make(tw, th);
  small.filter = "blur(1.6px)"; small.drawImage(shape, 0, 0, tw, th);
  const data = small.getImageData(0, 0, tw, th).data, alpha = new Uint8Array(tw * th);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  const paths = contourPaths(alpha, tw, th), time = Math.max(0, num(p.time, 0)), seed = Math.floor(num(p.seed, 1)) % 9999;
  const lines = electricLines(paths, p, time, h);
  if (!lines.length) return;
  const wide = Math.max(0.5, num(p.thick, 3)), shake = num(p.jitter, 2), out = num(p.offset, 2), color = (prefix: string, or: readonly number[]) => (["R", "G", "B"] as const).map((c, i) => num(p[prefix + c], or[i]));
  const first = color("tint", [255, 40, 160]), second = color("other", [0, 239, 255]), frame = Math.floor(time * 24 + 1e-4);
  const sheet = make(w, h);
  sheet.lineCap = "round"; sheet.globalCompositeOperation = "lighter";
  const spot = ({ points }: Path, at: number): readonly [number, number, number, number] => {
    const i = at / STEP, k = Math.floor(i), f = i - k, a = points[wrap(k, points.length)], b = points[wrap(k + 1, points.length)], c = points[wrap(k - 2, points.length)], d = points[wrap(k + 3, points.length)];
    const dx = d[0] - c[0], dy = d[1] - c[1], far = Math.hypot(dx, dy) || 1;
    return [(a[0] + (b[0] - a[0]) * f) * h, (a[1] + (b[1] - a[1]) * f) * h, dy / far, -dx / far];
  };
  /** Points at the picture's own border are where the person is cut off, not an edge of theirs. */
  const cutOff = (x: number, y: number) => x < 3 * (h / th) || y < 3 * (h / th) || x > w - 3 * (h / th) || y > h - 3 * (h / th);
  for (const line of lines) {
    const path = paths[line.path], pieces = Math.max(4, Math.min(60, Math.round((line.long * h) / 5))), tint = line.second ? second : first;
    let from: readonly [number, number] | null = null;
    for (let k = 0; k <= pieces; k++) {
      const share = k / pieces, along = line.at + (share - 0.5) * line.long * line.way, [x, y, nx, ny] = spot(path, along);
      // Broad swings with fine teeth on them, anew every frame but the same on every computer.
      const swing = (hash(seed + line.id * 5, frame, 220 + (k >> 2)) - 0.5) * 2 + (hash(seed + line.id * 5, frame, 260 + k) - 0.5), off = out + swing * shake * Math.sin(share * Math.PI);
      const to: readonly [number, number] = [x + nx * off, y + ny * off];
      if (from && !cutOff(x, y)) {
        // Brightest near its head, thin at both ends.
        const body = Math.sin(Math.PI * Math.pow(share, 1.7)), light = line.light * Math.min(1, 0.25 + body);
        for (const [size, strong, white] of [[2.1, 0.55, 0], [0.8, 1, 0.8]] as const) {
          sheet.strokeStyle = `rgba(${tint.map((c) => Math.round(c + (255 - c) * white)).join(",")},${light * strong})`;
          sheet.lineWidth = Math.max(0.4, wide * size * (0.25 + 0.75 * body)); sheet.beginPath(); sheet.moveTo(...from); sheet.lineTo(...to); sheet.stroke();
        }
      }
      from = to;
    }
  }
  const sparks = make(w, h), count = Math.round(Math.max(0, Math.min(200, num(p.sparks, 15))));
  sparks.lineCap = "round"; sparks.globalCompositeOperation = "lighter";
  for (let i = 0; i < count; i++) {
    const pace = 0.28 + 0.3 * hash(seed + i, 1, 240), turn = Math.floor(time / pace + hash(seed + i, 2, 240)), age = wrap(time / pace + hash(seed + i, 2, 240), 1), line = lines[Math.floor(hash(seed + i, turn, 241) * lines.length)];
    const born = time - age * pace, was = electricLines(paths, p, born, h).find((one) => one.id === line.id);
    if (!was) continue;
    const [x, y, nx, ny] = spot(paths[was.path], was.at + was.way * was.long * 0.45);
    if (cutOff(x, y)) continue;
    const go = h * (0.12 + 0.3 * hash(seed + i, turn, 242)), side = (hash(seed + i, turn, 243) - 0.5) * 1.6, vx = (nx - ny * side) * go, vy = (ny + nx * side) * go;
    const put = (t: number): [number, number] => [x + vx * t, y + vy * t + h * 0.5 * t * t], a = age * pace, light = (1 - age) ** 2 * was.light;
    sparks.strokeStyle = `rgba(255,255,255,${light})`; sparks.lineWidth = Math.max(0.5, wide * 0.55 * (1 - age * 0.6)); sparks.beginPath(); sparks.moveTo(...put(Math.max(0, a - 0.02))); sparks.lineTo(...put(a)); sparks.stroke();
  }
  // Nothing flies over the body.
  sparks.globalCompositeOperation = "destination-out"; sparks.drawImage(shape, 0, 0, w, h);
  sheet.drawImage(sparks.canvas, 0, 0);
  const glow = Math.max(0, num(p.glow, 15)), power = Math.max(0, num(p.power, 180)) / 100;
  ctx.globalCompositeOperation = "lighter";
  if (glow > 0 && power > 0) for (const [size, share] of [[0.35, 0.6], [1, 0.75]] as const) {
    ctx.filter = `blur(${(glow * size).toFixed(2)}px)`;
    for (let left = power * share * 1.6; left > 0; left--) { ctx.globalAlpha = Math.min(1, left) * amount; ctx.drawImage(sheet.canvas, 0, 0); }
  }
  ctx.filter = "none"; ctx.globalAlpha = amount; ctx.drawImage(sheet.canvas, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
}
