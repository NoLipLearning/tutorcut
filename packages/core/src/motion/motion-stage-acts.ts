import type { MotionStage, StageEase, StageItem, StageVector } from "./motion-stage";

/**
 * What the pieces of a 3D stage can do besides gliding from one place to another: follow keys, circle something, fill
 * the frame for a moment, swarm and click into place, fold like paper, come apart, and fall into a point. Plain data and
 * plain sums, without three.js: the timeline loads this file too. `motion-stage-poses.ts` and `motion-stage-sheets.ts` draw it.
 */

/** Where an item is at a moment; between two keys it glides with the ease of the second. */
export interface StageItemKey {
  readonly time: number;
  readonly position?: StageVector;
  readonly rotation?: StageVector;
  /** Times its height; 0 hides it. */
  readonly size?: number;
  readonly ease?: StageEase;
}
/** Circles a point, turned towards the camera. */
export interface StageOrbit {
  readonly around: StageVector;
  readonly radius: number;
  /** Turns per second; below 0 goes the other way. */
  readonly speed: number;
  /** Where on the circle it starts, in turns. */
  readonly phase: number;
  /** How far it bobs up and down. */
  readonly bob?: number;
  /** How much lower it is in front than behind. */
  readonly tilt?: number;
}
/** Comes to the camera and fills the frame from `start` to `end`; the way there and back takes `glide` seconds each. */
export interface StageVisit { readonly start: number; readonly end: number; readonly glide: number }
/** Leaves its place, swarms and collides with the others, and snaps to `to` at `arrive`. */
export interface StageSwarm { readonly to: StageVector; readonly leave: number; readonly arrive: number }
export interface StageAmountKey { readonly time: number; readonly value: number; readonly ease?: StageEase }

/** A picture made of many parts. */
export interface StageSheet {
  /** "fold": paper panels, one page after another. "layers": thin slices by depth. "shards": pieces that can fall. */
  readonly kind: "fold" | "layers" | "shards";
  readonly parts: number;
  /** For "fold": the pictures, one for each page. */
  readonly pages?: readonly string[];
  /** For "fold": which page shows, 1.5 is halfway from the second to the third. For "layers": how far apart they are, 0 to 1. */
  readonly keys?: readonly StageAmountKey[];
  /** For "layers": how deep the whole stack is when it is open. */
  readonly spread?: number;
}
/** Everything on the stage falls into one point, the nearest things first. */
export interface StagePull {
  readonly to: StageVector;
  readonly start: number;
  readonly end: number;
  /** Turns around the point on the way in. */
  readonly swirl: number;
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
export const actMix = (a: number, b: number, t: number) => a + (b - a) * t;
export const actSmooth = (from: number, to: number, value: number) => { const t = clamp01((value - from) / Math.max(1e-6, to - from)); return t * t * (3 - 2 * t); };
const eased = (t: number, ease: StageEase = "smooth") => (ease === "linear" ? t : ease === "in" ? t * t * t : ease === "out" ? 1 - (1 - t) ** 3 : ease === "hold" ? (t < 1 ? 0 : 1) : t * t * (3 - 2 * t));

/** The two keys around a moment and how far it is between them. */
function between<T extends { readonly time: number; readonly ease?: StageEase }>(keys: readonly T[], time: number): readonly [T, T, number] {
  const next = keys.findIndex((key) => key.time > time);
  if (next === 0) return [keys[0], keys[0], 0];
  if (next < 0) return [keys[keys.length - 1], keys[keys.length - 1], 0];
  const a = keys[next - 1], b = keys[next];
  return [a, b, eased(clamp01((time - a.time) / Math.max(1e-6, b.time - a.time)), b.ease)];
}

export function stageAmountAt(keys: readonly StageAmountKey[] | undefined, time: number): number {
  if (!keys?.length) return 0;
  const [a, b, t] = between(keys, time);
  return actMix(a.value, b.value, t);
}

export function stageKeysAt(item: StageItem, time: number): { readonly position: StageVector; readonly rotation: StageVector; readonly size: number } {
  const keys = item.keys ?? [], rest = { position: item.position, rotation: item.rotation ?? ([0, 0, 0] as const), size: 1 };
  if (!keys.length) return rest;
  const [a, b, t] = between(keys, time), mix = (from: StageVector, to: StageVector): StageVector => [actMix(from[0], to[0], t), actMix(from[1], to[1], t), actMix(from[2], to[2], t)];
  return { position: mix(a.position ?? rest.position, b.position ?? rest.position), rotation: mix(a.rotation ?? rest.rotation, b.rotation ?? rest.rotation), size: Math.max(0, actMix(a.size ?? 1, b.size ?? 1, t)) };
}

/** 0 on its own place, 1 filling the frame. */
export function stageVisitAt(item: StageItem, time: number): number {
  let most = 0;
  for (const { start, end, glide } of item.visits ?? []) most = Math.max(most, Math.min(actSmooth(start - glide, start, time), 1 - actSmooth(end, end + glide, time)));
  return most;
}

/** How far something at a distance from the point has fallen, 0 to 1. What is near goes first, and everything speeds up. */
export function stageFall(pull: StagePull, away: number, time: number): number {
  const late = 0.45 * Math.min(1, away / 11), t = clamp01(((time - pull.start) / Math.max(1e-6, pull.end - pull.start) - late) / 0.55);
  return t ** 2.4;
}
/** Where a point is on its way in, and how far it has fallen. */
export function stagePulled(pull: StagePull, at: StageVector, time: number): { readonly at: StageVector; readonly fall: number } {
  const x = at[0] - pull.to[0], y = at[1] - pull.to[1], z = at[2] - pull.to[2], fall = stageFall(pull, Math.hypot(x, y, z), time);
  if (!fall) return { at, fall };
  const turn = pull.swirl * Math.PI * 2 * fall, c = Math.cos(turn), s = Math.sin(turn), left = 1 - fall;
  return { at: [pull.to[0] + (x * c - y * s) * left, pull.to[1] + (x * s + y * c) * left, pull.to[2] + z * left], fall };
}

/** The angle of every panel of a folded sheet, in degrees: 0 shows page 0, 180 the back with page 1, 360 page 2. A fold runs along the panels. */
export function stageFoldAngles(parts: number, page: number): number[] {
  const whole = Math.floor(page), part = page - whole, pleat = 52 * Math.min(1, actSmooth(0, 0.28, part), 1 - actSmooth(0.72, 1, part));
  return Array.from({ length: parts }, (_, i) => {
    const turn = 180 * actSmooth(0, 1, clamp01(part * 2 - 0.25 - (0.5 * i) / Math.max(1, parts - 1)));
    // First the whole sheet is pleated, then the wave runs along it.
    return 180 * whole + turn + pleat * Math.cos((turn * Math.PI) / 180);
  });
}
/** Which page is on the front (side 0) and the back (side 1). Each side changes its page only while nobody can see it. */
export const stageFoldPage = (page: number, side: 0 | 1): number => Math.max(0, 2 * Math.round((page - side) / 2) + side);

const STEP = 1 / 60;
const paths = new WeakMap<object, Map<string, Float32Array>>();

/**
 * The way of every swarming item, worked out once per stage in steps of 1/60 second. They are blown around a common
 * middle, bounce off each other, and are then drawn to their new places like magnets.
 */
function swarmPaths(stage: MotionStage, random: (a: number, b: number) => number): Map<string, Float32Array> {
  const known = paths.get(stage.items);
  if (known) return known;
  const items = stage.items.flatMap((item) => (item.swarm ? [{ id: item.id, swarm: item.swarm, home: item.position, size: item.height * 0.34 }] : []));
  const last = Math.min(60, Math.max(0, ...items.map((item) => item.swarm.arrive))), steps = Math.ceil(last / STEP) + 2, count = items.length;
  const at = items.map((item) => [...item.home]), speed = items.map(() => [0, 0, 0]), tracks = items.map(() => new Float32Array(steps * 3));
  const middle = [0, 1, 2].map((k) => items.reduce((sum, item) => sum + item.home[k] + item.swarm.to[k], 0) / Math.max(1, count * 2));
  for (let step = 0; step < steps; step++) {
    const time = step * STEP;
    for (let i = 0; i < count; i++) {
      const { swarm } = items[i], p = at[i], v = speed[i];
      tracks[i].set(p, step * 3);
      if (time < swarm.leave) continue;
      const long = Math.max(0.2, swarm.arrive - swarm.leave), draw = actSmooth(swarm.leave + long * 0.45, swarm.arrive, time), x = p[0] - middle[0], y = p[1] - middle[1], z = p[2] - middle[2], r = Math.hypot(x, y * 1.6, z) + 0.3;
      const pace = 3.2 + 2.4 * random(i, 41), wobble = time * (2 + 3 * random(i, 42)) + random(i, 43) * 6.283, wide = 1.4 + 1.8 * random(i, 44);
      // Round and round the middle, each at its own distance, height and pace.
      const wish = [(-z / r) * pace + (x / r) * (wide - r) * 2, Math.sin(wobble) * 1.7 - y * 1.6, (x / r) * pace + (z / r) * (wide - r) * 2];
      for (let k = 0; k < 3; k++) {
        const pull = (swarm.to[k] - p[k]) * (6 + 90 * draw * draw);
        v[k] += ((wish[k] - v[k]) * 5 * (1 - draw) + (pull - v[k] * (6 + 14 * draw)) * draw) * STEP;
      }
    }
    for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
      const a = at[i], b = at[j], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], d = Math.hypot(dx, dy, dz) || 1e-3, reach = items[i].size + items[j].size;
      if (d >= reach || time < Math.max(items[i].swarm.leave, items[j].swarm.leave) || time > Math.min(items[i].swarm.arrive, items[j].swarm.arrive) - 0.25) continue;
      const nx = dx / d, ny = dy / d, nz = dz / d, push = (reach - d) * 0.25, meet = Math.min(0, (speed[j][0] - speed[i][0]) * nx + (speed[j][1] - speed[i][1]) * ny + (speed[j][2] - speed[i][2]) * nz) * 0.9;
      a[0] -= nx * push; a[1] -= ny * push; a[2] -= nz * push; b[0] += nx * push; b[1] += ny * push; b[2] += nz * push;
      speed[i][0] += nx * meet; speed[i][1] += ny * meet; speed[i][2] += nz * meet; speed[j][0] -= nx * meet; speed[j][1] -= ny * meet; speed[j][2] -= nz * meet;
    }
    for (let i = 0; i < count; i++) if (time >= items[i].swarm.leave) for (let k = 0; k < 3; k++) at[i][k] += speed[i][k] * STEP;
  }
  const made = new Map(items.map((item, i) => [item.id, tracks[i]]));
  paths.set(stage.items, made);
  return made;
}

/** Where a swarming item is, how it is turned (degrees), and a short bounce in size when it clicks into place. */
export function stageSwarmAt(stage: MotionStage, item: StageItem, time: number, random: (a: number, b: number) => number): { readonly position: StageVector; readonly rotation: StageVector; readonly size: number } {
  const { to, leave, arrive } = item.swarm!, turn = item.rotation ?? [0, 0, 0];
  if (time <= leave) return { position: item.position, rotation: turn, size: 1 };
  if (time >= arrive) { const since = time - arrive; return { position: to, rotation: turn, size: 1 + 0.16 * Math.exp(-since * 9) * Math.cos(since * 26) }; }
  const track = swarmPaths(stage, random).get(item.id)!, along = Math.min(track.length / 3 - 2, time / STEP), i = Math.floor(along), f = along - i, snap = actSmooth(arrive - 0.22, arrive, time) ** 1.5;
  const seat = stage.items.indexOf(item), loose = actSmooth(leave, leave + 0.35, time) * (1 - actSmooth(arrive - 0.4, arrive, time)), spin = (k: number) => loose * 150 * Math.sin((time - leave) * (1.6 + 2.4 * random(seat, 50 + k)) + (random(seat, 60 + k) - 0.5) * 3);
  const at = (k: number) => actMix(actMix(track[i * 3 + k], track[i * 3 + 3 + k], f), to[k], snap);
  return { position: [at(0), at(1), at(2)], rotation: [turn[0] + spin(0) * 0.5, turn[1] + spin(1), turn[2] + spin(2) * 0.5], size: 1 };
}

/** Widths of the stage's letters in shares of their size, measured once; other scripts take the last number. */
const WIDE: readonly (readonly [string, number])[] = [["I", 0.29], [".,':", 0.37], ["!;", 0.38], ["()", 0.39], ["/", 0.41], ["1", 0.45], ["-", 0.47], ["L", 0.57], ["F", 0.58], ["7", 0.59], ["J?", 0.6], ["E", 0.61], ["\"", 0.62], ["25", 0.65], ["P#", 0.66], ["BRS369", 0.67], ["8", 0.68], ["TZ+", 0.69], ["4&", 0.7], ["0", 0.71], ["DU", 0.72], ["CGH", 0.75], ["K", 0.76], ["N", 0.77], ["OY", 0.78], ["AQVX", 0.79], ["M", 0.96], ["%", 1.04], ["@", 1.06], ["W", 1.08], [" ", 0.3]];
const wideOf = (letter: string) => { const plain = letter.normalize("NFD")[0]; return WIDE.find(([letters]) => letters.includes(plain))?.[1] ?? (/[\u1100-\uffef]/.test(letter) ? 1 : 0.7); };
/** The picture of a single letter is this much taller than the letter's size, with the foot of the letter at this share from below. */
export const LETTER_BOX = 1.24, LETTER_FOOT = 0.18;

export interface StageLetter { readonly letter: string; /** Middle of the bottom edge. */ readonly x: number; readonly y: number; readonly height: number }
/** Width of a letter as a share of its item's height. */
export const stageLetterWidth = (letter: string) => wideOf(letter) / LETTER_BOX;
/** Sets words in rows of loose letters around x = 0, `middle` high, as large as fits. */
export function stageLetters(words: string, wide: number, tall: number, middle: number): StageLetter[] {
  const said = words.toUpperCase().trim().split(/\s+/).filter(Boolean), long = (text: string) => [...text].reduce((sum, letter) => sum + wideOf(letter), 0);
  let best: { rows: string[]; size: number } = { rows: [], size: 0 };
  for (let count = 1; count <= Math.min(5, said.length); count++) {
    const aim = long(said.join(" ")) / count, rows: string[] = [];
    for (const word of said) { const last = rows[rows.length - 1]; if (last !== undefined && (rows.length === count || long(`${last} ${word}`) <= aim * 1.12)) rows[rows.length - 1] = `${last} ${word}`; else rows.push(word); }
    const size = Math.min(wide / Math.max(...rows.map(long)), tall / (rows.length * 0.95));
    if (size > best.size) best = { rows, size };
  }
  const { rows, size } = best, letters: StageLetter[] = [];
  rows.forEach((row, i) => {
    let x = (-long(row) * size) / 2;
    const foot = middle + ((rows.length - 1) / 2 - i) * size * 0.95 - size * 0.367;
    for (const letter of row) { const own = wideOf(letter) * size; if (letter !== " ") letters.push({ letter, x: x + own / 2, y: foot - LETTER_BOX * LETTER_FOOT * size, height: size * LETTER_BOX }); x += own; }
  });
  return letters;
}
