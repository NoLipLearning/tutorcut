/** Small pieces every "Hyperjumper Style" effect is made of: settings, the sums both paths share, and reading the picture. */
import type { ProEffectParamSpec, ResolvedProParams } from "./pro-effects";

export const num = (key: string, label: string, min: number, max: number, step: number, def: number, unit?: string, keyframable = true): ProEffectParamSpec =>
  ({ key, label, kind: "number", min, max, step, unit, default: def, neutral: key === "amount" ? 0 : def, keyframable });
export const strength = (def = 100) => num("amount", "Strength", 0, 100, 1, def, "%");
export const rate = (def: number, label = "Changes per second") => num("rate", label, 0, 30, 1, def);
export const seeded: readonly ProEffectParamSpec[] = [
  num("time", "Time offset", 0, 3600, 0.1, 0, "s", false),
  num("seed", "Seed", 0, 9999, 1, 1, undefined, false),
];
export const rgb = (prefix: string, label: string, def: readonly [number, number, number]): ProEffectParamSpec[] =>
  (["R", "G", "B"] as const).map((c, i) => num(`${prefix}${c}`, `${label} ${c}`, 0, 255, 1, def[i]));
export const point = (x: number, y: number) => [num("centerX", "Center X", 0, 100, 0.5, x, "%"), num("centerY", "Center Y", 0, 100, 0.5, y, "%")];

/** Settings for the fold-out part of the list. */
export const advanced = (...params: readonly ProEffectParamSpec[]): ProEffectParamSpec[] => params.map((param) => ({ ...param, advanced: true }));
/** Settings that only mean something while `key` has one of these values. */
export const onlyWhen = (key: string, is: readonly unknown[], ...params: readonly ProEffectParamSpec[]): ProEffectParamSpec[] => params.map((param) => ({ ...param, when: { key, is } }));

export const toggle = (key: string, label: string, def: boolean): ProEffectParamSpec => ({ key, label, kind: "toggle", default: def, neutral: def });
export const choice = (key: string, label: string, options: readonly (readonly [string, string])[]): ProEffectParamSpec =>
  ({ key, label, kind: "select", default: options[0][0], neutral: options[0][0], options: options.map(([value, name]) => ({ value, label: name })) });

export const n = (p: ResolvedProParams, key: string) => p[key] as number;
export const seedOf = (p: ResolvedProParams) => ((Math.floor(n(p, "seed")) % 65536) + 65536) % 65536;
export const timeOf = (p: ResolvedProParams) => Math.max(0, n(p, "time"));
/** Which picture of a stepped effect is showing. */
export const stepOf = (p: ResolvedProParams) => Math.floor(timeOf(p) * n(p, "rate") + 1e-4);
export const frameOf = (p: ResolvedProParams) => Math.floor(timeOf(p) * 24 + 1e-4);
export const colorOf = (p: ResolvedProParams, key: string, name: string) =>
  ({ [`${name}0`]: n(p, `${key}R`) / 255, [`${name}1`]: n(p, `${key}G`) / 255, [`${name}2`]: n(p, `${key}B`) / 255 });

export const hash = (a: number, b: number, c: number): number => {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = (h + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return Math.fround(h >>> 0) / 4294967296;
};

export type HyperUniforms = Record<string, number>;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const fract = (v: number) => v - Math.floor(v);
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const luma = (c: readonly number[]) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
export const TAU = Math.PI * 2;
export const GOLDEN = 2.399963229728653;

/** Smooth noise between 0 and 1 on a whole-number grid. */
export function noise(x: number, y: number, salt: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = x - xi, v = y - yi, fx = u * u * (3 - 2 * u), fy = v * v * (3 - 2 * v);
  return mix(mix(hash(xi, yi, salt), hash(xi + 1, yi, salt), fx), mix(hash(xi, yi + 1, salt), hash(xi + 1, yi + 1, salt), fx), fy);
}

export type Pixel = [number, number, number];
export type Fetch = (x: number, y: number) => number[];
export type Shade = (x: number, y: number, own: readonly number[], fetch: Fetch, w: number, h: number, u: HyperUniforms) => Pixel;

/** One effect in full: its settings, the numbers it draws with, and the same drawing for the processor and the graphics card. */
export interface HyperParts {
  readonly label: string;
  readonly description: string;
  readonly params: readonly ProEffectParamSpec[];
  readonly uniforms: (p: ResolvedProParams, amount: number) => HyperUniforms;
  readonly shade: Shade;
  /** Functions the body uses; the shared helpers come before them. */
  readonly functions?: string;
  readonly body: string;
}

export const blend = (a: readonly number[], b: readonly number[], t: number): Pixel => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

export const softLuma = (fetch: Fetch, x: number, y: number, r: number) =>
  r <= 0 ? luma(fetch(x, y)) : (luma(fetch(x, y)) * 2 + luma(fetch(x + r, y)) + luma(fetch(x - r, y)) + luma(fetch(x, y + r)) + luma(fetch(x, y - r))) / 6;
/** The same over a cross turned by (a, b): many crosses standing alike would leave a grid in a wide blur. */
export const turnedLuma = (fetch: Fetch, x: number, y: number, a: number, b: number) =>
  a === 0 && b === 0 ? luma(fetch(x, y)) : (luma(fetch(x, y)) * 2 + luma(fetch(x + a, y + b)) + luma(fetch(x - a, y - b)) + luma(fetch(x - b, y + a)) + luma(fetch(x + b, y - a))) / 6;
/** Brightness of a soft disc around a point, plus its lean to each side: a blur and a slope for the price of one. */
export const disc = (fetch: Fetch, x: number, y: number, r: number, turn = 0, soft = 0): [number, number, number, number] => {
  let sum = 0, gx = 0, gy = 0, sq = 0;
  for (let i = 0; i < 32; i++) {
    const at = Math.sqrt((i + 0.5) / 32), t = i * GOLDEN + turn, cx = Math.cos(t) * at, cy = Math.sin(t) * at, l = turnedLuma(fetch, x + cx * r, y + cy * r, Math.cos(t) * soft, Math.sin(t) * soft);
    sum += l; gx += l * cx; gy += l * cy; sq += l * l;
  }
  sum /= 32;
  return [sum, gx / 8, gy / 8, Math.sqrt(Math.max(0, sq / 32 - sum * sum))];
};
/** A color softened over a small cross. */
export const softPx = (fetch: Fetch, x: number, y: number, r: number): number[] => {
  const all = [fetch(x, y), fetch(x + r, y), fetch(x - r, y), fetch(x, y + r), fetch(x, y - r)];
  return [0, 1, 2].map((k) => (all[0][k] * 2 + all[1][k] + all[2][k] + all[3][k] + all[4][k]) / 6);
};
