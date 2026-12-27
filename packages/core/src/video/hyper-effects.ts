/**
 * The "Hyperjumper Style" effects: hard colour, liquid warps, broken signals and light, made to be cut in for a few
 * frames at a time. They plug into the pro effects library like every other effect.
 *
 *  - HYPER_EFFECT_SPECS: labels, ranges and defaults. `amount` is the Strength dial of every one; 0 changes nothing.
 *  - hyperEffectUniforms: the one mapping from settings to the numbers both paths draw with.
 *  - applyHyperEffect: the CPU version, line for line the GLSL in hyper-effect-shaders.ts.
 *
 * Changes that jump instead of glide use `rate` (changes per second) and a pure hash of (seed, step), so the preview, the
 * export and a second export are the same picture.
 */
import type { ProEffectParamSpec, ProEffectSpec, ResolvedProParams } from "./pro-effects";

export const HYPER_EFFECT_TYPES = [
  "hyper-melt", "hyper-burn", "hyper-one-color", "hyper-blocks", "hyper-tv", "hyper-drift", "hyper-lens", "hyper-light-burst",
  "hyper-stretch", "hyper-relief", "hyper-band", "hyper-fractal", "hyper-rays", "hyper-projector", "hyper-invert", "hyper-holy-glow", "hyper-cutout",
] as const;
export type HyperEffectType = (typeof HYPER_EFFECT_TYPES)[number];

const SET: ReadonlySet<string> = new Set(HYPER_EFFECT_TYPES);
export const isHyperEffectType = (type: string): type is HyperEffectType => SET.has(type);

const num = (key: string, label: string, min: number, max: number, step: number, def: number, unit?: string, keyframable = true): ProEffectParamSpec =>
  ({ key, label, kind: "number", min, max, step, unit, default: def, neutral: key === "amount" ? 0 : def, keyframable });
const strength = (def = 100) => num("amount", "Strength", 0, 100, 1, def, "%");
const rate = (def: number, label = "Changes per second") => num("rate", label, 0, 30, 1, def);
const seeded: readonly ProEffectParamSpec[] = [
  num("time", "Time offset", 0, 3600, 0.1, 0, "s", false),
  num("seed", "Seed", 0, 9999, 1, 1, undefined, false),
];
const rgb = (prefix: string, label: string, def: readonly [number, number, number]): ProEffectParamSpec[] =>
  (["R", "G", "B"] as const).map((c, i) => num(`${prefix}${c}`, `${label} ${c}`, 0, 255, 1, def[i]));
const point = (x: number, y: number) => [num("centerX", "Center X", 0, 100, 0.5, x, "%"), num("centerY", "Center Y", 0, 100, 0.5, y, "%")];

/** Cosine colour ramps: colour = a + b * cos(2 pi (t + d)). */
const PALETTES = {
  rainbow: [0.5, 0.5, 0.5, 0.55, 0.55, 0.55, 0, 0.33, 0.67],
  fire: [0.62, 0.28, 0.06, 0.5, 0.36, 0.1, 0, 0.08, 0.16],
  candy: [0.78, 0.42, 0.7, 0.32, 0.42, 0.36, 0, 0.5, 0.25],
  acid: [0.45, 0.58, 0.12, 0.5, 0.45, 0.3, 0.2, 0, 0.5],
  ice: [0.32, 0.55, 0.75, 0.34, 0.42, 0.3, 0.1, 0.2, 0.3],
} as const;
type Palette = keyof typeof PALETTES;
const palette: ProEffectParamSpec = {
  key: "palette", label: "Colors", kind: "select", default: "rainbow", neutral: "rainbow",
  options: [["rainbow", "Rainbow"], ["fire", "Fire"], ["candy", "Candy"], ["acid", "Acid"], ["ice", "Ice"]].map(([value, label]) => ({ value, label })),
};
const paletteUniforms = (p: ResolvedProParams) => {
  const v = PALETTES[p.palette as Palette] ?? PALETTES.rainbow;
  return { pa0: v[0], pa1: v[1], pa2: v[2], pb0: v[3], pb1: v[4], pb2: v[5], pd0: v[6], pd1: v[7], pd2: v[8] };
};

const spec = (type: HyperEffectType, label: string, description: string, params: readonly ProEffectParamSpec[]): ProEffectSpec =>
  ({ type, label, description, category: "Hyperjumper", params });

export const HYPER_EFFECT_SPECS: Readonly<Record<HyperEffectType, ProEffectSpec>> = {
  "hyper-melt": spec("hyper-melt", "Melt", "Bands of color follow the light in the picture while it warps like liquid", [
    strength(), num("bands", "Bands", 0.5, 12, 0.1, 3), num("speed", "Slide speed", 0, 5, 0.05, 0.8), num("warp", "Warp", 0, 400, 1, 70, "px"),
    num("ink", "Ink", 0, 100, 1, 0, "%"), num("inkIn", "Ink arrives over", 0, 5, 0.05, 0, "s", false), num("level", "Ink level", 0, 100, 1, 45, "%"), palette, ...seeded]),
  "hyper-burn": spec("hyper-burn", "Two-Tone Burn", "Squeezes the picture into two hot colors and white", [
    strength(), num("contrast", "Contrast", 0, 100, 1, 75, "%"), ...rgb("dark", "Dark", [150, 0, 0]), ...rgb("light", "Light", [255, 120, 0])]),
  "hyper-one-color": spec("hyper-one-color", "One-Color World", "The whole shot in one color, with glowing brights", [
    strength(), num("glow", "Glow", 0, 100, 1, 60, "%"), num("contrast", "Contrast", 0, 100, 1, 45, "%"), ...rgb("tint", "Color", [255, 40, 130])]),
  "hyper-blocks": spec("hyper-blocks", "Signal Blocks", "Hard blocks of pure color and torn picture cut in", [
    strength(40), num("size", "Block size", 1, 50, 0.5, 9, "%"), rate(12), ...seeded]),
  "hyper-tv": spec("hyper-tv", "Dying TV", "Curved glass, moire lines, scratches and split color, a little different every frame", [
    strength(), num("curve", "Curve", 0, 100, 1, 35, "%"), num("lines", "Lines", 0, 100, 1, 45, "%"), num("split", "Color split", 0, 100, 1, 10, "px"),
    num("noise", "Noise", 0, 100, 1, 25, "%"), num("flicker", "Flicker", 0, 100, 1, 25, "%"), ...seeded]),
  "hyper-drift": spec("hyper-drift", "Line Drift", "Rows of the picture slide sideways by different amounts", [
    strength(), num("shift", "Shift", 0, 800, 1, 140, "px"), num("line", "Line height", 1, 200, 1, 5, "px"), rate(12), ...seeded]),
  "hyper-lens": spec("hyper-lens", "Face Lens", "A fisheye bulge that snaps between sizes", [
    strength(70), ...point(50, 42), num("radius", "Size", 5, 200, 1, 85, "%"), rate(10, "Snaps per second"), ...seeded]),
  "hyper-light-burst": spec("hyper-light-burst", "Light Burst", "Light grows from a point, stretching the colors out until the screen is white", [
    strength(50), ...point(50, 45), num("stretch", "Stretch", 0, 100, 1, 70, "%")]),
  "hyper-stretch": spec("hyper-stretch", "Stretch Melt", "Pulls the edges of the picture into long bands and bends them around a point", [
    strength(), num("angle", "Direction", 0, 360, 1, 0, "°"), ...point(50, 50), num("edge", "Keep", 0, 100, 1, 22, "%"),
    num("bend", "Bend", -360, 360, 1, 110, "°"), num("color", "Color", 0, 100, 1, 0, "%"), rate(10, "Color changes per second"), ...seeded]),
  "hyper-relief": spec("hyper-relief", "Gray Relief", "Turns the picture into gray clay with ragged black edges", [
    strength(), num("depth", "Depth", 0, 10, 0.1, 4), num("edge", "Edge", 0, 100, 1, 45, "%"), num("seed", "Seed", 0, 9999, 1, 1, undefined, false)]),
  "hyper-band": spec("hyper-band", "Color Band", "A white figure on one flat band of color between black bars", [
    strength(), num("height", "Band height", 5, 100, 1, 55, "%"), num("level", "Figure level", 0, 100, 1, 50, "%"),
    { key: "invert", label: "Dark figure", kind: "toggle", default: false, neutral: false }, rate(6, "Color changes per second"), ...seeded]),
  "hyper-fractal": spec("hyper-fractal", "Mirror Fractal", "Mirrors the picture into a hard repeating pattern", [
    strength(), num("copies", "Copies", 1, 6, 1, 3), num("angle", "Angle", 0, 360, 1, 35, "°"), num("contrast", "Black and white", 0, 100, 1, 100, "%")]),
  "hyper-rays": spec("hyper-rays", "Streak Rays", "Colored streaks shoot out from the bright parts", [
    strength(), num("length", "Length", 0, 100, 1, 60, "%"), ...point(50, 45), ...rgb("ray", "Color", [255, 60, 30]), rate(12), ...seeded]),
  "hyper-projector": spec("hyper-projector", "Old Projector", "An oval of warm light on a dark wall; every new picture starts too bright and settles", [
    strength(), num("size", "Size", 20, 160, 1, 82, "%"), num("warmth", "Warmth", 0, 100, 1, 60, "%"), num("flicker", "Flicker", 0, 100, 1, 35, "%"),
    num("dust", "Dust", 0, 100, 1, 50, "%"), rate(6, "Pictures per second"), ...seeded]),
  "hyper-invert": spec("hyper-invert", "Inverted Hit", "Turns the picture into its negative for a hit", [strength()]),
  "hyper-holy-glow": spec("hyper-holy-glow", "Holy Glow", "Bright areas bloom and throw rays, keeping their color", [
    strength(80), num("level", "Bright level", 0, 100, 1, 50, "%"), num("size", "Glow size", 0, 100, 1, 45, "%"), num("rays", "Rays", 0, 100, 1, 60, "%"), ...point(50, 40)]),
  "hyper-cutout": spec("hyper-cutout", "Person Cut-Out", "Takes away everything but the person, so the track below shows behind them", [strength()]),
};

/** The ready-made versions in the "Hyperjumper Style" folder, next to the effects themselves. */
export const HYPER_PRESETS: readonly { readonly id: string; readonly type: HyperEffectType; readonly label: string; readonly description: string; readonly params: Record<string, number | string | boolean> }[] = [
  { id: "hyper-ink-snap", type: "hyper-melt", label: "Ink Snap", description: "Melt that collapses to pure black and white shapes", params: { ink: 100, inkIn: 0.4, bands: 2.5, warp: 110 } },
  { id: "hyper-melt-fire", type: "hyper-melt", label: "Fire Melt", description: "Melt in hot colors with few, wide bands", params: { palette: "fire", bands: 1.6, warp: 90 } },
  { id: "hyper-world-green", type: "hyper-one-color", label: "Green World", description: "The whole shot in one glowing green", params: { tintR: 40, tintG: 255, tintB: 90 } },
  { id: "hyper-world-gold", type: "hyper-one-color", label: "Gold World", description: "The whole shot in one glowing gold", params: { tintR: 255, tintG: 180, tintB: 30 } },
  { id: "hyper-world-red", type: "hyper-one-color", label: "Red World", description: "The whole shot in one glowing red", params: { tintR: 255, tintG: 20, tintB: 20 } },
  { id: "hyper-stretch-color", type: "hyper-stretch", label: "Stretch Melt Color", description: "Stretch Melt with a new color map every few frames", params: { color: 100, bend: 160 } },
];

/** Effects whose picture depends on the clip's own time; the renderer adds it to `time`. */
export const HYPER_TIME_DRIVEN: readonly HyperEffectType[] =
  HYPER_EFFECT_TYPES.filter((type) => HYPER_EFFECT_SPECS[type].params.some((param) => param.key === "time"));

const n = (p: ResolvedProParams, key: string) => p[key] as number;
export const isHyperNeutral = (p: ResolvedProParams): boolean => n(p, "amount") <= 0;

const seedOf = (p: ResolvedProParams) => ((Math.floor(n(p, "seed")) % 65536) + 65536) % 65536;
const timeOf = (p: ResolvedProParams) => Math.max(0, n(p, "time"));
/** Which picture of a stepped effect is showing. */
const stepOf = (p: ResolvedProParams) => Math.floor(timeOf(p) * n(p, "rate") + 1e-4);
const frameOf = (p: ResolvedProParams) => Math.floor(timeOf(p) * 24 + 1e-4);
const colorOf = (p: ResolvedProParams, key: string, name: string) =>
  ({ [`${name}0`]: n(p, `${key}R`) / 255, [`${name}1`]: n(p, `${key}G`) / 255, [`${name}2`]: n(p, `${key}B`) / 255 });

/** How far the lens is open at each snap: mostly wide, sometimes pinched. */
const LENS_SNAPS = [1, 0.25, -0.45, 0.7, 0.1, 0.9, -0.2];
const hash = (a: number, b: number, c: number): number => {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = (h + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return Math.fround(h >>> 0) / 4294967296;
};

export type HyperUniforms = Record<string, number>;

export function hyperEffectUniforms(type: HyperEffectType, p: ResolvedProParams): HyperUniforms {
  const amount = Math.min(1, Math.max(0, n(p, "amount") / 100));
  const pct = (key: string) => n(p, key) / 100;
  const rad = (key: string) => (n(p, key) * Math.PI) / 180;
  switch (type) {
    case "hyper-melt":
      // The slide wraps after a whole turn, so long clips keep their precision on the graphics card.
      return { amount, bands: n(p, "bands"), slide: (timeOf(p) * n(p, "speed")) % 1, flow: timeOf(p) % 4096, warp: n(p, "warp"), ink: pct("ink") * (n(p, "inkIn") > 0 ? Math.min(1, timeOf(p) / n(p, "inkIn")) : 1), level: pct("level"), seed: seedOf(p), ...paletteUniforms(p) };
    case "hyper-burn":
      return { amount, contrast: 1 + pct("contrast") * 5, ...colorOf(p, "dark", "a"), ...colorOf(p, "light", "b") };
    case "hyper-one-color":
      return { amount, glow: pct("glow"), contrast: 1 + pct("contrast") * 2, ...colorOf(p, "tint", "c") };
    case "hyper-blocks":
      return { amount, size: pct("size"), step: stepOf(p), seed: seedOf(p) };
    case "hyper-tv":
      return { amount, curve: pct("curve") * amount, lines: pct("lines") * amount, split: n(p, "split") * amount, noise: pct("noise") * amount,
        gain: 1 + pct("flicker") * amount * (hash(seedOf(p), frameOf(p), 5) - 0.6), frame: frameOf(p), seed: seedOf(p) };
    case "hyper-drift":
      return { shift: n(p, "shift") * amount, line: Math.max(1, n(p, "line")), step: stepOf(p), seed: seedOf(p) };
    case "hyper-lens": {
      const snap = n(p, "rate") > 0 ? LENS_SNAPS[Math.floor(hash(seedOf(p), stepOf(p), 1) * LENS_SNAPS.length)] : 1;
      const a = amount * snap;
      return { e: a >= 0 ? 1 + a * 1.6 : 1 / (1 - a * 1.6), cx: pct("centerX"), cy: pct("centerY"), radius: pct("radius") };
    }
    case "hyper-light-burst":
      return { amount, cx: pct("centerX"), cy: pct("centerY"), stretch: pct("stretch") };
    case "hyper-stretch":
      return { amount, dx: Math.cos(rad("angle")), dy: Math.sin(rad("angle")), cx: pct("centerX"), cy: pct("centerY"), edge: pct("edge"), bend: rad("bend") * amount,
        color: pct("color"), hue: hash(seedOf(p), stepOf(p), 2), bands: 1 + 3 * hash(seedOf(p), stepOf(p), 3) };
    case "hyper-relief":
      return { amount, depth: n(p, "depth"), edge: pct("edge"), seed: seedOf(p) };
    case "hyper-band": {
      const step = stepOf(p);
      // Never the same colour twice in a row.
      const pick = (seedOf(p) + step * 2 + (hash(seedOf(p), step >> 1, 4) > 0.5 ? 0 : 5)) % BAND_COLORS.length;
      const [c0, c1, c2] = BAND_COLORS[pick];
      return { amount, half: pct("height") / 2, level: pct("level"), invert: p.invert === true ? 1 : 0, c0, c1, c2 };
    }
    case "hyper-fractal":
      return { amount, copies: Math.round(n(p, "copies")), ca: Math.cos(rad("angle")), sa: Math.sin(rad("angle")), contrast: pct("contrast") };
    case "hyper-rays":
      return { amount, length: pct("length"), cx: pct("centerX"), cy: pct("centerY"), ...colorOf(p, "ray", "c"), step: stepOf(p), seed: seedOf(p) };
    case "hyper-projector": {
      const since = n(p, "rate") > 0 ? timeOf(p) - stepOf(p) / n(p, "rate") : 1;
      return { amount, size: pct("size"), warmth: pct("warmth"), dust: pct("dust"), frame: frameOf(p), seed: seedOf(p),
        gain: (1 + 1.6 * Math.exp(-Math.max(0, since) * 24)) * (1 + pct("flicker") * (hash(seedOf(p), frameOf(p), 6) - 0.7)) };
    }
    case "hyper-holy-glow":
      return { amount, level: pct("level"), size: pct("size"), rays: pct("rays"), cx: pct("centerX"), cy: pct("centerY") };
    case "hyper-invert":
    case "hyper-cutout":
      return { amount };
  }
}

const BAND_COLORS: readonly (readonly [number, number, number])[] = [
  [0.93, 0.07, 0.12], [0.05, 0.2, 0.95], [0.98, 0.82, 0.05], [0.05, 0.72, 0.3], [0.97, 0.2, 0.62], [0.98, 0.45, 0.05], [0.45, 0.1, 0.85],
];

/* ---------------------------------------------- the CPU version ---------------------------------------------- */

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const fract = (v: number) => v - Math.floor(v);
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const luma = (c: readonly number[]) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const TAU = Math.PI * 2;
const GOLDEN = 2.399963229728653;

/** Smooth noise between 0 and 1 on a whole-number grid. */
function noise(x: number, y: number, salt: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = x - xi, v = y - yi, fx = u * u * (3 - 2 * u), fy = v * v * (3 - 2 * v);
  return mix(mix(hash(xi, yi, salt), hash(xi + 1, yi, salt), fx), mix(hash(xi, yi + 1, salt), hash(xi + 1, yi + 1, salt), fx), fy);
}

type Pixel = [number, number, number];
type Fetch = (x: number, y: number) => number[];
type Shade = (x: number, y: number, own: readonly number[], fetch: Fetch, w: number, h: number, u: HyperUniforms) => Pixel;

const ramp = (t: number, u: HyperUniforms): Pixel => [
  clamp(u.pa0 + u.pb0 * Math.cos(TAU * (t + u.pd0)), 0, 1), clamp(u.pa1 + u.pb1 * Math.cos(TAU * (t + u.pd1)), 0, 1), clamp(u.pa2 + u.pb2 * Math.cos(TAU * (t + u.pd2)), 0, 1)];
const blend = (a: readonly number[], b: readonly number[], t: number): Pixel => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

const SHADE: Record<HyperEffectType, Shade> = {
  "hyper-melt": (x, y, own, fetch, _w, h, u) => {
    const s = h * 0.2, f = u.flow;
    const wx = noise(x / s + f * 0.31, y / s - f * 0.23, u.seed) + 0.5 * noise((x * 2.3) / s - f * 0.4, (y * 2.3) / s, u.seed + 1) - 0.75;
    const wy = noise(x / s - f * 0.27, y / s + f * 0.35, u.seed + 2) + 0.5 * noise((x * 2.3) / s, (y * 2.3) / s + f * 0.45, u.seed + 3) - 0.75;
    const k = u.warp * u.amount * 1.6, qx = x + wx * k, qy = y + wy * k, r = h * 0.007;
    const c = fetch(qx, qy);
    const l = (luma(c) * 2 + luma(fetch(qx + r, qy)) + luma(fetch(qx - r, qy)) + luma(fetch(qx, qy + r)) + luma(fetch(qx, qy - r))) / 6;
    const phase = l * u.bands - u.slide;
    const v = 0.3 + 0.8 * Math.sqrt(clamp(l, 0, 1));
    const col = ramp(phase, u);
    const out = blend(u.warp > 0 ? c : own, [clamp(col[0] * v, 0, 1), clamp(col[1] * v, 0, 1), clamp(col[2] * v, 0, 1)], u.amount);
    const ink = mix(l, 0.5 + 0.5 * Math.sin(TAU * phase), 0.3) > u.level ? 1 : 0;
    return blend(out, [ink, ink, ink], u.ink * u.amount);
  },
  "hyper-burn": (_x, _y, own, _f, _w, _h, u) => {
    const l = clamp((luma(own) - 0.42) * u.contrast + 0.42, 0, 1);
    const a: Pixel = [u.a0, u.a1, u.a2], b: Pixel = [u.b0, u.b1, u.b2];
    const c = l < 0.5 ? blend([a[0] * 0.25, a[1] * 0.25, a[2] * 0.25], b, smooth(0, 0.5, l) * 0.999) : blend(b, [1, 1, 1], smooth(0.62, 0.95, l));
    const d = l < 0.5 ? blend(c, a, 1 - Math.abs(l - 0.25) * 4) : c;
    return blend(own, d, u.amount);
  },
  "hyper-one-color": (x, y, own, fetch, _w, h, u) => {
    let g = 0;
    if (u.glow > 0) for (let i = 0; i < 32; i++) {
      const r = h * 0.09 * Math.sqrt((i + 0.5) / 32), t = i * GOLDEN;
      g += Math.max(0, luma(fetch(x + r * Math.cos(t), y + r * Math.sin(t))) - 0.55);
    }
    const l = clamp((luma(own) - 0.45) * u.contrast + 0.45, 0, 1), glow = (g / 32) * u.glow * 2.6, top = smooth(0.7, 1, l) * 0.85;
    const c = [u.c0, u.c1, u.c2].map((v) => clamp(mix(v * l * 1.15, 1, top) + v * glow, 0, 1)) as Pixel;
    return blend(own, c, u.amount);
  },
  "hyper-blocks": (x, y, own, fetch, w, h, u) => {
    const s = Math.max(2, Math.floor(u.size * h));
    const row = Math.floor(y / s), wide = 1 + Math.floor(hash(u.seed + row, u.step, 11) * 5);
    const col = Math.floor((x + hash(u.seed + row, u.step, 12) * s * 5) / (s * wide));
    const pick = hash(u.seed + row * 131 + col, u.step, 13);
    if (pick >= u.amount * 0.75) return [own[0], own[1], own[2]];
    const kind = Math.floor(hash(u.seed + row * 131 + col, u.step, 14) * 7);
    if (kind >= 5) return fetch(((x + w * (0.2 + 0.6 * pick)) % w + w) % w, y).slice(0, 3) as Pixel;
    return kind === 0 ? [1, 0, 0] : kind === 1 ? [0, 1, 0] : kind === 2 ? [0, 0, 1] : kind === 3 ? [1, 1, 0] : [1, 0, 0.6];
  },
  "hyper-tv": (x, y, _own, fetch, w, h, u) => {
    let dx = ((x + 0.5) / w - 0.5) * 2, dy = ((y + 0.5) / h - 0.5) * 2;
    const r2 = dx * dx + dy * dy, bow = 1 + u.curve * 0.16 * r2;
    dx *= bow; dy *= bow;
    const qx = (dx / 2 + 0.5) * w - 0.5, qy = (dy / 2 + 0.5) * h - 0.5, s = u.split * (0.3 + r2);
    const inside = 1 - smooth(0.985, 1.005, Math.max(Math.abs(dx), Math.abs(dy)));
    const wobble = (noise(qy / (h * 0.03), u.frame, u.seed) - 0.5) * u.noise * h * 0.006;
    const c = [fetch(qx + s + wobble, qy)[0], fetch(qx + wobble, qy)[1], fetch(qx - s + wobble, qy)[2]];
    const p = h / 270, a = 0.5 + 0.5 * Math.sin((TAU * qy) / p), b = 0.5 + 0.5 * Math.sin((TAU * (qy * 1.035 + qx * 0.012 + u.frame * 0.7)) / p);
    let gain = (1 - u.lines * 0.55 * a * (0.6 + 0.4 * b) + u.lines * 0.18) * u.gain * (1 - u.curve * 0.35 * smooth(0.6, 2, r2));
    let add = (hash(Math.floor(x / 2) + u.seed, Math.floor(y / 2), u.frame) - 0.5) * u.noise * 0.6;
    for (let i = 0; i < 3; i++) {
      const at = hash(u.seed + i, Math.floor(u.frame / 2), 21) * w, on = hash(u.seed + i, Math.floor(u.frame / 2), 22) < u.noise * 1.2;
      if (on && Math.abs(x - at) < Math.max(0.6, w * 0.0006)) add += 0.45 * noise(y / (h * 0.2), i, u.frame);
    }
    gain *= inside; add *= inside;
    return [clamp(c[0] * gain + add, 0, 1), clamp(c[1] * gain + add, 0, 1), clamp(c[2] * gain + add, 0, 1)];
  },
  "hyper-drift": (x, y, _own, fetch, w, _h, u) => {
    const row = Math.floor(y / u.line);
    const slow = noise(row * 0.09, u.step * 7.3, u.seed) * 2 - 1, quick = hash(u.seed + row, u.step, 31) * 2 - 1;
    const d = (slow * Math.abs(slow) * 1.5 + quick * 0.22) * u.shift, q = x + d;
    return fetch(((q % w) + w) % w, y).slice(0, 3) as Pixel;
  },
  "hyper-lens": (x, y, own, fetch, w, h, u) => {
    const cx = u.cx * (w - 1), cy = u.cy * (h - 1), R = (u.radius * Math.min(w, h)) / 2, dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
    if (r >= R || r === 0) return [own[0], own[1], own[2]];
    const k = (R * Math.pow(r / R, u.e)) / r;
    return fetch(cx + dx * k, cy + dy * k).slice(0, 3) as Pixel;
  },
  "hyper-light-burst": (x, y, own, fetch, w, h, u) => {
    const cx = u.cx * (w - 1), cy = u.cy * (h - 1), dx = x - cx, dy = y - cy, far = Math.hypot(dx, dy) / h, sum: Pixel = [0, 0, 0];
    for (let i = 0; i < 24; i++) {
      const c = fetch(cx + dx * (1 - (u.stretch * u.amount * 0.92 * (i + 0.5)) / 24), cy + dy * (1 - (u.stretch * u.amount * 0.92 * (i + 0.5)) / 24));
      for (let k = 0; k < 3; k++) sum[k] += Math.max(c[k], own[k] * 0.4) / 24;
    }
    const a = u.amount, light = clamp(a * a * a * 2.2 - far * (1.9 - 1.9 * a), 0, 1) + a * a * a * a, gain = 1 + a * 1.8, mixIn = smooth(0, 0.25, a);
    return [0, 1, 2].map((k) => clamp(mix(own[k], sum[k] * gain, mixIn) + light, 0, 1)) as Pixel;
  },
  "hyper-stretch": (x, y, own, fetch, w, h, u) => {
    const cx = u.cx * (w - 1), cy = u.cy * (h - 1), px = (x - cx) / h, py = (y - cy) / h, r = Math.hypot(px, py);
    const turn = u.bend * smooth(u.edge * 0.5, 1.1, r), c = Math.cos(turn), s = Math.sin(turn), bx = px * c - py * s, by = px * s + py * c;
    const a = bx * u.dx + by * u.dy, b = -bx * u.dy + by * u.dx, e = u.edge * 0.5;
    const held = Math.abs(a) > e ? Math.sign(a) * (e + (Math.abs(a) - e) * (1 - 0.985 * u.amount)) : a;
    const q = fetch(cx + (held * u.dx - b * u.dy) * h, cy + (held * u.dy + b * u.dx) * h), l = luma(q);
    const t = l * u.bands + u.hue, hot = [0.5, 0.17, 0.83].map((d) => clamp(0.5 + 0.55 * Math.cos(TAU * (t + d)), 0, 1) * (0.3 + 0.8 * l));
    return blend(blend(own, q, u.amount > 0 ? 1 : 0), hot, u.color * u.amount);
  },
  "hyper-relief": (x, y, own, fetch, _w, h, u) => {
    const r = h / 360, soft = (ax: number, ay: number) => (luma(fetch(ax, ay)) * 2 + luma(fetch(ax + r, ay)) + luma(fetch(ax - r, ay)) + luma(fetch(ax, ay + r)) + luma(fetch(ax, ay - r))) / 6;
    const gx = soft(x + r, y) - soft(x - r, y), gy = soft(x, y + r) - soft(x, y - r), nx = -gx * u.depth, ny = -gy * u.depth, len = Math.sqrt(nx * nx + ny * ny + 1);
    const light = (nx * -0.45 + ny * -0.6 + 0.66) / len, spec = Math.pow(clamp(light, 0, 1), 12) * 0.35;
    const ragged = noise(x / (h * 0.008), y / (h * 0.008), u.seed) * 0.6 + 0.7;
    const cut = 1 - smooth(0.1, 0.22, Math.hypot(gx, gy) * ragged * u.edge * 2.2), v = clamp((0.18 + 0.72 * light + spec) * cut, 0, 1);
    return blend(own, [v, v, v], u.amount);
  },
  "hyper-band": (x, y, own, fetch, _w, h, u) => {
    const at = Math.abs((y + 0.5) / h - 0.5), r = h * 0.004;
    const l = (luma(own) * 2 + luma(fetch(x + r, y)) + luma(fetch(x - r, y)) + luma(fetch(x, y + r)) + luma(fetch(x, y - r))) / 6;
    const lit = smooth(u.level - 0.03, u.level + 0.03, l), figure = u.invert > 0.5 ? 1 - lit : lit;
    const c: Pixel = at > u.half ? [0, 0, 0] : blend([u.c0, u.c1, u.c2], [1, 1, 1], figure);
    return blend(own, c, u.amount);
  },
  "hyper-fractal": (x, y, own, fetch, w, h, u) => {
    let px = ((x + 0.5) / w - 0.5) * (w / h), py = (y + 0.5) / h - 0.5;
    for (let i = 0; i < 6; i++) {
      if (i >= u.copies) break;
      px = Math.abs(px) - 0.23; py = Math.abs(py) - 0.17;
      const nx = (px * u.ca - py * u.sa) * 1.45; py = (px * u.sa + py * u.ca) * 1.45; px = nx;
    }
    // The pattern can leave the picture, so it folds back in.
    const fold = (v: number) => 1 - Math.abs(fract(v * 0.5) * 2 - 1);
    const c = fetch(fold((px * h) / w + 0.5) * (w - 1), fold(py + 0.5) * (h - 1)), l = luma(c) > 0.45 ? 1 : 0;
    return blend(own, blend(c, [l, l, l], u.contrast), u.amount);
  },
  "hyper-rays": (x, y, own, fetch, w, h, u) => {
    const cx = u.cx * (w - 1), cy = u.cy * (h - 1), dx = x - cx, dy = y - cy, turn = Math.atan2(dy, dx) / TAU + 0.5;
    const spoke = noise(turn * 90, u.step * 3.7, u.seed) * noise(turn * 23, u.step * 1.9, u.seed + 1);
    let sum = 0;
    for (let i = 0; i < 28; i++) {
      const t = 1 - (u.length * 0.9 * (i + 0.5)) / 28;
      sum += smooth(0.45, 0.8, luma(fetch(cx + dx * t, cy + dy * t))) * (1 - (i / 28) * 0.7);
    }
    const ray = clamp((sum / 28) * smooth(0.12, 0.45, spoke) * 3.2, 0, 1) * u.amount, white = ray * ray * 0.5;
    return [clamp(own[0] + (u.c0 + white) * ray, 0, 1), clamp(own[1] + (u.c1 + white) * ray, 0, 1), clamp(own[2] + (u.c2 + white) * ray, 0, 1)];
  },
  "hyper-projector": (x, y, own, fetch, w, h, u) => {
    const half = (h * u.size) / 2, ox = (x + 0.5 - w / 2) / (half * 1.28), oy = (y + 0.5 - h / 2) / half, d = Math.hypot(ox, oy);
    const zoom = Math.max((half * 2.56) / w, (half * 2) / h);
    const c = fetch(w / 2 + (x + 0.5 - w / 2) / zoom - 0.5, h / 2 + (y + 0.5 - h / 2) / zoom - 0.5), l = luma(c);
    const wall = 0.02 + 0.05 * noise(x / (h * 0.01), y / (h * 0.01), u.seed) * noise(x / (h * 0.11), y / (h * 0.11), u.seed + 1), spill = Math.exp(-Math.max(0, d - 0.9) * 5) * 0.16;
    const lit = (1 - smooth(0.9, 1.02, d)) * (1.05 - 0.45 * d * d);
    let spot = 0;
    for (let i = 0; i < 10; i++) {
      const sx = hash(u.seed + i, u.frame, 41) * w, sy = hash(u.seed + i, u.frame, 42) * h, r = h * (0.0015 + 0.006 * hash(u.seed + i, u.frame, 43));
      if (hash(u.seed + i, u.frame, 44) < u.dust) spot = Math.max(spot, 1 - smooth(r * 0.6, r, Math.hypot(x - sx, y - sy)));
    }
    const warm: Pixel = [1, 0.8, 0.52];
    return [0, 1, 2].map((k) => {
      const tint = mix(1, warm[k], u.warmth), pic = mix(c[k], l, u.warmth * 0.75) * tint * u.gain;
      const v = (pic * (1 - spot * 0.85) + 0.05 * tint) * lit + (wall + spill * u.gain * 0.6) * tint * (1 - lit * 0.8);
      return mix(own[k], clamp(v, 0, 1), u.amount);
    }) as Pixel;
  },
  "hyper-invert": (_x, _y, own, _f, _w, _h, u) => blend(own, [1 - own[0], 1 - own[1], 1 - own[2]], u.amount),
  "hyper-holy-glow": (x, y, own, fetch, w, h, u) => {
    const cx = u.cx * (w - 1), cy = u.cy * (h - 1), dx = x - cx, dy = y - cy, sum: Pixel = [0, 0, 0];
    const take = (c: number[], weight: number) => {
      const bright = smooth(u.level, u.level + 0.3, luma(c)) * weight, top = Math.max(c[0], c[1], c[2], 0.001);
      for (let k = 0; k < 3; k++) sum[k] += bright * mix(c[k] / top, 1, 0.12);
    };
    for (let i = 0; i < 40; i++) {
      const at = (i + 0.5) / 40, r = h * (0.02 + 0.28 * u.size) * at, t = i * GOLDEN;
      take(fetch(x + r * Math.cos(t), y + r * Math.sin(t)), (1 - at) * 0.075 * (0.4 + u.size));
    }
    for (let i = 0; i < 32; i++) {
      const at = (i + 0.5) / 32;
      take(fetch(cx + dx * (1 - 0.85 * at), cy + dy * (1 - 0.85 * at)), (1 - at) * 0.07 * u.rays);
    }
    // Added like light, so white stays white and color stays color.
    return [0, 1, 2].map((k) => clamp(1 - (1 - own[k]) * Math.exp(-sum[k] * u.amount * 1.3), 0, 1)) as Pixel;
  },
  "hyper-cutout": (_x, _y, own) => [own[0], own[1], own[2]],
};

export function applyHyperEffect(type: HyperEffectType, p: ResolvedProParams, data: Uint8ClampedArray, width: number, height: number): void {
  if (isHyperNeutral(p)) return;
  const src = new Uint8ClampedArray(data), u = hyperEffectUniforms(type, p), shade = SHADE[type];
  const fetch: Fetch = (x, y) => {
    x = clamp(x, 0, width - 1); y = clamp(y, 0, height - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1), fx = x - x0, fy = y - y0;
    const at = [(y0 * width + x0) * 4, (y0 * width + x1) * 4, (y1 * width + x0) * 4, (y1 * width + x1) * 4];
    return [0, 1, 2].map((k) => mix(mix(src[at[0] + k], src[at[1] + k], fx), mix(src[at[2] + k], src[at[3] + k], fx), fy) / 255);
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4;
    const c = shade(x, y, [src[o] / 255, src[o + 1] / 255, src[o + 2] / 255], fetch, width, height, u);
    data[o] = Math.round(c[0] * 255); data[o + 1] = Math.round(c[1] * 255); data[o + 2] = Math.round(c[2] * 255);
    if (type === "hyper-cutout") data[o + 3] = Math.round(src[o + 3] * (1 - u.amount));
  }
}
