/**
 * Effects that give the picture depth: a person as a window, stone that cracks, a zip, light that rises, a dark sphere.
 * Built like the Hyperjumper Style effects, with one difference: they can open the picture, so the track below shows.
 *
 *  - depthEffectUniforms: the one mapping from settings to the numbers both paths draw with.
 *  - SHADE: the CPU version, line for line the GLSL in depth-effect-shaders.ts.
 *
 * `progress` is moved by its own keyframes, by time ("Seconds it takes"), or by both added together.
 */
import { effectKit } from "./hyper-effects";
import type { ProEffectParamSpec, ProEffectSpec, ResolvedProParams } from "./pro-effects";

const { choice, clamp, colorOf, fract, hash, luma, mix, noise, num, rgb, seeded, seedOf, smooth, strength, TAU, timeOf, toggle } = effectKit;

export const DEPTH_EFFECT_TYPES = ["depth-portal", "depth-marble", "depth-zipper", "depth-sculptor", "depth-eclipse"] as const;
export type DepthEffectType = (typeof DEPTH_EFFECT_TYPES)[number];
const SET: ReadonlySet<string> = new Set(DEPTH_EFFECT_TYPES);
export const isDepthEffectType = (type: string): type is DepthEffectType => SET.has(type);
/** These can open the picture. */
export const DEPTH_EFFECTS_WRITING_ALPHA: readonly DepthEffectType[] = ["depth-portal", "depth-zipper", "depth-eclipse"];

const spec = (type: DepthEffectType, label: string, description: string, params: readonly ProEffectParamSpec[]): ProEffectSpec => ({ type, label, description, category: "Hyperjumper", params });
const moves = (seconds: number) => [num("progress", "Progress", 0, 100, 0.5, 0, "%"), num("takes", "Seconds it takes", 0, 60, 0.1, seconds, "s", false)];

export const DEPTH_EFFECT_SPECS: Readonly<Record<DepthEffectType, ProEffectSpec>> = {
  "depth-portal": spec("depth-portal", "Portal Skin", "The person becomes a window onto another moving world, or onto the track below", [
    strength(), choice("world", "World", [["corridor", "Neon corridor"], ["sea", "Sunset sea"], ["space", "Deep space"], ["below", "Track below"]]),
    num("speed", "Speed", 0, 5, 0.05, 1), num("keep", "Keep the body's shading", 0, 100, 1, 30, "%"), num("hue", "Color shift", 0, 360, 1, 0, "°"),
    num("centerX", "Center X", 0, 100, 0.5, 50, "%"), num("centerY", "Center Y", 0, 100, 0.5, 45, "%"), ...seeded]),
  "depth-marble": spec("depth-marble", "Flesh of Marble", "The person turns to carved stone that cracks and falls away, with the footage underneath", [
    strength(), ...moves(4), choice("stone", "Stone", [["white", "White marble"], ["black", "Black marble"], ["rose", "Rose marble"], ["jade", "Jade"]]),
    num("relief", "Carving depth", 0, 100, 1, 60, "%"), num("veins", "Veins", 0, 100, 1, 55, "%"), num("size", "Piece size", 2, 50, 0.5, 11, "%"), num("angle", "Light angle", 0, 360, 1, 225, "°"), ...seeded]),
  "depth-zipper": spec("depth-zipper", "Reality Zipper", "A zip opens the picture along your own path; both sides curl back over the track below", [
    strength(), ...moves(3), num("startX", "Start X", 0, 100, 0.5, 50, "%"), num("startY", "Start Y", 0, 100, 0.5, 0, "%"), num("endX", "End X", 0, 100, 0.5, 50, "%"), num("endY", "End Y", 0, 100, 0.5, 100, "%"),
    num("bend", "Bend", -100, 100, 1, 18, "%"), num("wave", "Wave", 0, 100, 1, 0, "%"), num("width", "Opening width", 0, 200, 1, 60, "%"), num("curl", "Curl", 0, 30, 0.5, 6, "%"), num("teeth", "Teeth size", 0.2, 10, 0.1, 1.4, "%"),
    ...rgb("metal", "Metal", [214, 176, 98]), ...rgb("lining", "Lining", [120, 24, 40]), num("time", "Time offset", 0, 3600, 0.1, 0, "s", false)]),
  "depth-sculptor": spec("depth-sculptor", "Light Sculptor", "Bright parts of the picture rise towards the camera as solid shapes", [
    strength(), num("height", "Height", 0, 800, 1, 190, "px"), choice("style", "Shape", [["smooth", "Smooth relief"], ["blocks", "Blocks"], ["rods", "Round rods"]]), num("size", "Block size", 0.5, 20, 0.1, 2.5, "%"),
    num("level", "Rises above", 0, 95, 1, 25, "%"), num("smooth", "Smoothness", 0, 10, 0.1, 1.2, "%"), num("tilt", "Tilt", 0, 100, 1, 45, "%"), num("angle", "View angle", 0, 360, 1, 250, "°"), num("sway", "Sway", 0, 180, 1, 40, "°"), num("speed", "Sway speed", 0, 5, 0.05, 0.6),
    num("dark", "Darken the ground", 0, 100, 1, 55, "%"), num("time", "Time offset", 0, 3600, 0.1, 0, "s", false)]),
  "depth-eclipse": spec("depth-eclipse", "Orbiting Eclipse", "A huge dark sphere passes in front, throws its shadow and can hide a cut to the track below", [
    strength(), ...moves(5), num("size", "Size", 5, 300, 1, 95, "%"), num("angle", "Direction", 0, 360, 1, 0, "°"), num("bend", "Bend", -100, 100, 1, 14, "%"),
    num("shadow", "Shadow", 0, 100, 1, 80, "%"), num("glow", "Rim light", 0, 200, 1, 100, "%"), ...rgb("light", "Light", [255, 206, 150]), toggle("reveal", "Reveal the track below", false), ...seeded]),
};

type Preset = { readonly id: string; readonly type: DepthEffectType; readonly label: string; readonly description: string; readonly params: Record<string, number | string | boolean> };
const preset = (id: string, type: DepthEffectType, label: string, description: string, params: Preset["params"]): Preset => ({ id, type, label, description, params });
/** Subtle, medium and wild versions of each. */
export const DEPTH_PRESETS: readonly Preset[] = [
  preset("portal-haze", "depth-portal", "Portal Skin: Sea Within", "A sunset sea shows through the person, who stays easy to recognize", { world: "sea", keep: 75, speed: 0.6, amount: 80 }),
  preset("portal-space", "depth-portal", "Portal Skin: Star Body", "The person is a window into deep space", { world: "space", keep: 20 }),
  preset("portal-rush", "depth-portal", "Portal Skin: Neon Rush", "A neon corridor races through the person", { world: "corridor", speed: 3.2, keep: 0, hue: 60 }),
  preset("marble-statue", "depth-marble", "Marble: Quiet Statue", "The person stays a white statue", { takes: 0, veins: 35, relief: 45 }),
  preset("marble-break", "depth-marble", "Marble: Breaking Free", "Rose marble breaks open piece by piece", { stone: "rose", takes: 3, size: 9 }),
  preset("marble-shatter", "depth-marble", "Marble: Black Shatter", "Black stone bursts into small pieces", { stone: "black", takes: 1.2, size: 5, veins: 90, relief: 90 }),
  preset("zipper-peek", "depth-zipper", "Zipper: Peek", "A narrow straight opening", { width: 25, bend: 0, curl: 3, takes: 4 }),
  preset("zipper-river", "depth-zipper", "Zipper: River", "A wavy zip runs from side to side", { startX: 0, startY: 45, endX: 100, endY: 55, bend: 10, wave: 45, width: 50, takes: 3 }),
  preset("zipper-rip", "depth-zipper", "Zipper: Wide Open", "A fast diagonal zip with big rolls", { startX: 5, startY: 0, endX: 95, endY: 100, bend: -25, width: 130, curl: 12, teeth: 2.4, takes: 1.1 }),
  preset("sculptor-coin", "depth-sculptor", "Sculptor: Low Relief", "The picture as if stamped into metal", { height: 70, tilt: 25, sway: 20, dark: 30 }),
  preset("sculptor-city", "depth-sculptor", "Sculptor: Light City", "Every bright spot becomes a block", { style: "blocks", height: 240, size: 2.8, tilt: 55 }),
  preset("sculptor-spikes", "depth-sculptor", "Sculptor: Rising Rods", "Tall round rods of light that swing around", { style: "rods", height: 460, size: 2, tilt: 70, sway: 90, speed: 1.4, dark: 85 }),
  preset("eclipse-pass", "depth-eclipse", "Eclipse: Small Moon", "A small moon drifts over and shades the picture", { size: 40, shadow: 55, glow: 60, takes: 6 }),
  preset("eclipse-total", "depth-eclipse", "Eclipse: Totality", "A huge sphere puts out the light", { size: 130, shadow: 100, glow: 170, takes: 4 }),
  preset("eclipse-cut", "depth-eclipse", "Eclipse: Hidden Cut", "The sphere covers everything and leaves the track below behind it", { size: 180, reveal: true, bend: 0, takes: 1.6 }),
];

export const DEPTH_TIME_DRIVEN: readonly DepthEffectType[] = DEPTH_EFFECT_TYPES;
const n = (p: ResolvedProParams, key: string) => p[key] as number;
export const isDepthNeutral = (p: ResolvedProParams): boolean => n(p, "amount") <= 0;

export type DepthUniforms = Record<string, number>;
const STONES: Record<string, readonly number[]> = {
  white: [0.97, 0.95, 0.91, 0.45, 0.44, 0.47], black: [0.2, 0.2, 0.23, 0.92, 0.86, 0.72], rose: [0.95, 0.74, 0.69, 0.52, 0.2, 0.22], jade: [0.42, 0.78, 0.6, 0.86, 0.95, 0.8],
};

export function depthEffectUniforms(type: DepthEffectType, p: ResolvedProParams): DepthUniforms {
  const amount = clamp(n(p, "amount") / 100, 0, 1), pct = (key: string) => n(p, key) / 100, rad = (key: string) => (n(p, key) * Math.PI) / 180;
  const along = () => clamp(pct("progress") + (n(p, "takes") > 0 ? timeOf(p) / n(p, "takes") : 0), 0, 1);
  switch (type) {
    case "depth-portal":
      return { amount, world: Math.max(0, ["corridor", "sea", "space", "below"].indexOf(String(p.world))), flow: (timeOf(p) * n(p, "speed")) % 1024, keep: pct("keep"), hc: Math.cos(rad("hue")), hs: Math.sin(rad("hue")), cx: pct("centerX"), cy: pct("centerY"), seed: seedOf(p) };
    case "depth-marble": {
      const s = STONES[String(p.stone)] ?? STONES.white;
      return { amount, crack: along(), relief: pct("relief"), veins: pct("veins"), size: Math.max(0.01, pct("size")), lx: Math.cos(rad("angle")), ly: Math.sin(rad("angle")), s0: s[0], s1: s[1], s2: s[2], v0: s[3], v1: s[4], v2: s[5], seed: seedOf(p) };
    }
    case "depth-zipper":
      return { amount, k: along(), x0: pct("startX"), y0: pct("startY"), x1: pct("endX"), y1: pct("endY"), bend: pct("bend"), wave: pct("wave"), wide: pct("width"), curl: pct("curl"), teeth: pct("teeth"), ...colorOf(p, "metal", "m"), ...colorOf(p, "lining", "l") };
    case "depth-sculptor": {
      const turn = rad("angle") + rad("sway") * Math.sin(timeOf(p) * n(p, "speed") * 1.7);
      return { amount, rise: n(p, "height") * amount, kind: p.style === "blocks" ? 1 : p.style === "rods" ? 2 : 0, size: Math.max(0.004, pct("size")), level: pct("level"), soft: pct("smooth"), vx: Math.cos(turn) * pct("tilt"), vy: Math.sin(turn) * pct("tilt"), dark: pct("dark") };
    }
    default:
      return { amount, k: along(), size: pct("size") / 2, dx: Math.cos(rad("angle")), dy: Math.sin(rad("angle")), bend: pct("bend"), shadow: pct("shadow"), glow: pct("glow"), ...colorOf(p, "light", "c"), reveal: p.reveal === true ? 1 : 0, seed: seedOf(p) };
  }
}

/** Colors between the pixels, and how light they are: read far more often, so it has a map of its own. */
interface Fetch { (x: number, y: number): number[]; readonly light: (x: number, y: number) => number }
type Pixel = [r: number, g: number, b: number, a: number];
type Shade = (x: number, y: number, own: readonly number[], fetch: Fetch, w: number, h: number, u: DepthUniforms) => Pixel;
type Three = [number, number, number];
const lay = (a: readonly number[], b: readonly number[], t: number): Three => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const softLum = (fetch: Fetch, x: number, y: number, r: number) =>
  r <= 0 ? fetch.light(x, y) : (fetch.light(x, y) * 2 + fetch.light(x + r, y) + fetch.light(x - r, y) + fetch.light(x, y + r) + fetch.light(x, y - r)) / 6;
/** Mixes the effect in. Colors are weighted by how solid they are, so a half-open edge has no dark fringe. */
const settle = (own: readonly number[], c: readonly number[], solid: number, amount: number): Pixel => {
  const a = mix(1, solid, amount), k = Math.max(a, 1e-4);
  return [mix(own[0], c[0] * solid, amount) / k, mix(own[1], c[1] * solid, amount) / k, mix(own[2], c[2] * solid, amount) / k, a];
};

function corridor(qx: number, qy: number, flow: number, seed: number): Three {
  const turn = Math.sin(flow * 0.3) * 0.5, ct = Math.cos(turn), st = Math.sin(turn), x = qx * ct - qy * st, y = qx * st + qy * ct;
  const m = Math.max(Math.abs(x), Math.abs(y), 0.004), far = 0.5 / m, z = far * 1.4 + flow * 2, side = Math.abs(x) > Math.abs(y) ? (x > 0 ? 0 : 1) : y > 0 ? 2 : 3;
  const s = (Math.abs(x) > Math.abs(y) ? y : x) / m, cell = Math.floor(s * 2 + 2), zi = Math.floor(z), fz = z - zi, fs = fract(s * 2 + 2);
  const lit = hash(zi, cell + side * 7, seed), fade = Math.exp(-far * 0.22), ring = Math.exp(-Math.min(fz, 1 - fz) * 14), rail = Math.exp(-Math.min(fs, 1 - fs) * 12);
  const tone = 0.5 + 0.5 * Math.sin(z * 0.35 + side * 1.3), panel = smooth(0.62, 0.9, lit) * 0.7, end = 0.028 / (m + 0.02), line = ring * 0.9 + rail * 0.55;
  const a: Three = [mix(0.05, 1, tone), mix(0.75, 0.1, tone), mix(1, 0.75, tone)];
  return [(a[0] * (line + panel) + 0.03) * fade + end, (a[1] * (line + panel) + 0.02) * fade + end * 0.75, (a[2] * (line + panel) + 0.07) * fade + end * 0.95];
}
function sea(qx: number, qy: number, flow: number, seed: number): Three {
  const line = 0.03 + 0.012 * Math.sin(flow * 0.8), y = qy - line, sun = Math.hypot(qx, qy + 0.1);
  if (y < 0) {
    const up = Math.min(1, -y * 2), cloud = noise(qx * 3 + flow * 0.08, y * 11, seed) * 0.6 + noise(qx * 7 - flow * 0.05, y * 26, seed + 1) * 0.4;
    const sky = lay([1, 0.52, 0.22], [0.2, 0.13, 0.42], up), c = lay(sky, [1, 0.72, 0.62], smooth(0.5, 0.85, cloud) * 0.6), disc = 1 - smooth(0.085, 0.09, sun), halo = Math.exp(-sun * 7) * 0.7;
    return [mix(c[0], 1, disc) + halo, mix(c[1], 0.93, disc) + halo * 0.6, mix(c[2], 0.7, disc) + halo * 0.25];
  }
  const far = 0.22 / Math.max(y, 0.004), x = qx * far * 4, z = far * 2 + flow * 1.6, calm = Math.exp(-far * 0.05);
  const wave = noise(x * 1.2, z * 2.4, seed + 2) * 0.6 + noise(x * 2.9 + flow * 0.5, z * 5.1, seed + 3) * 0.4, tip = smooth(0.42, 0.8, wave) * calm;
  const path = Math.exp(-Math.abs(qx) * (9 - Math.min(7, y * 14))) * smooth(0.45, 0.62, wave), near = smooth(0, 0.5, y), c = lay(lay([0.95, 0.42, 0.25], [0.05, 0.16, 0.34], Math.sqrt(near)), [0.55, 0.45, 0.62], tip * 0.7);
  return [c[0] + path * 0.95, c[1] + path * 0.62, c[2] + path * 0.3];
}
function space(qx: number, qy: number, flow: number, seed: number): Three {
  const cloud = noise(qx * 2.2 + flow * 0.05, qy * 2.2, seed) * 0.6 + noise(qx * 5 - flow * 0.08, qy * 5, seed + 1) * 0.4, dust = smooth(0.4, 0.85, cloud);
  const c: Three = [0.01 + dust * 0.42, 0.012 + dust * 0.1, 0.05 + dust * 0.55];
  for (let i = 0; i < 5; i++) {
    const z = fract(i / 5 + flow * 0.09), scale = mix(16, 1.2, z), x = qx * scale + i * 31, y = qy * scale + i * 17, ix = Math.floor(x), iy = Math.floor(y);
    const d = Math.hypot(x - ix - 0.2 - 0.6 * hash(ix, iy, seed + i * 3), y - iy - 0.2 - 0.6 * hash(ix, iy, seed + i * 3 + 1)), size = 0.03 + 0.09 * hash(ix, iy, seed + i * 3 + 2);
    const light = (1 - smooth(size * 0.2, size, d)) * Math.sin(z * Math.PI) * 1.3;
    c[0] += light; c[1] += light * 0.95; c[2] += light;
  }
  const px = qx - 0.24 + 0.05 * Math.sin(flow * 0.2), py = qy + 0.14, r = 0.17, d = Math.hypot(px, py) / r;
  if (d < 1) {
    const z = Math.sqrt(1 - d * d), sun = clamp((px / r) * -0.75 + (py / r) * -0.45 + z * 0.48, 0, 1), band = noise(px * 9 + flow * 0.4, py * 34, seed + 40), t = lay([0.95, 0.52, 0.3], [0.5, 0.22, 0.4], band), k = sun * 1.15 + 0.02;
    const edge = 1 - smooth(0.97, 1, d);
    return [mix(c[0], t[0] * k, edge), mix(c[1], t[1] * k, edge), mix(c[2], t[2] * k, edge)];
  }
  const air = Math.exp(-(d - 1) * 9) * 0.3;
  return [c[0] + air, c[1] + air * 0.5, c[2] + air * 0.6];
}

/** How far the light parts stand up at a point, 0 to 1. */
function risen(fetch: Fetch, x: number, y: number, h: number, u: DepthUniforms): number {
  let edge = 1, l: number;
  if (u.kind > 0.5) {
    const s = u.size * h, cx = (Math.floor(x / s) + 0.5) * s, cy = (Math.floor(y / s) + 0.5) * s, out = u.kind > 1.5 ? Math.hypot(x - cx, y - cy) : Math.max(Math.abs(x - cx), Math.abs(y - cy));
    if (out > s * 0.45) edge = 0;
    l = softLum(fetch, cx, cy, s * 0.25);
  } else l = softLum(fetch, x, y, u.soft * h);
  return edge * clamp((l - u.level) / (1 - u.level), 0, 1);
}

const box = (x: number, y: number, a: number, b: number) => Math.max(Math.abs(x) - a, Math.abs(y) - b);

const SHADE: Record<DepthEffectType, Shade> = {
  "depth-portal": (x, y, own, _fetch, w, h, u) => {
    if (u.world > 2.5) return settle(own, own, 0, u.amount);
    const qx = (x + 0.5 - u.cx * w) / h, qy = (y + 0.5 - u.cy * h) / h, c = u.world < 0.5 ? corridor(qx, qy, u.flow, u.seed) : u.world < 1.5 ? sea(qx, qy, u.flow, u.seed) : space(qx, qy, u.flow, u.seed);
    // The color shift turns colors around gray.
    const g = (c[0] + c[1] + c[2]) / 3, k = 0.57735 * u.hs, i = g * (1 - u.hc), body = mix(1, 0.25 + 1.3 * luma(own), u.keep);
    return settle(own, [(c[0] * u.hc + (c[2] - c[1]) * k + i) * body, (c[1] * u.hc + (c[0] - c[2]) * k + i) * body, (c[2] * u.hc + (c[1] - c[0]) * k + i) * body].map((v) => clamp(v, 0, 1)), 1, u.amount);
  },
  "depth-marble": (x, y, own, fetch, _w, h, u) => {
    const r = h * 0.006, l = softLum(fetch, x, y, r), gx = softLum(fetch, x + r, y, r) - softLum(fetch, x - r, y, r), gy = softLum(fetch, x, y + r, r) - softLum(fetch, x, y - r, r);
    const nx = -gx * u.relief * 5, ny = -gy * u.relief * 5, long = Math.sqrt(nx * nx + ny * ny + 1), face = (nx * u.lx * 0.7 + ny * u.ly * 0.7 + 0.714) / long;
    const qx = x / h, qy = y / h, wx = noise(qx * 5, qy * 5, u.seed), wy = noise(qx * 5, qy * 5, u.seed + 1);
    const cloud = noise(qx * 4 + wx * 1.6, qy * 4 + wy * 1.6, u.seed + 2) * 0.65 + noise(qx * 9 + wy, qy * 9 + wx, u.seed + 3) * 0.35, vein = (1 - smooth(0, 0.05, Math.abs(cloud - 0.5))) * 0.8 + (1 - smooth(0, 0.2, Math.abs(cloud - 0.42))) * 0.25;
    const lit = (0.3 + 0.7 * Math.pow(l, 0.7)) * (0.25 + 1.05 * Math.max(0, face)), shine = smooth(0.93, 1, face) * 0.3, t = clamp(vein * u.veins, 0, 1);
    const stone = lay([u.s0, u.s1, u.s2], [u.v0, u.v1, u.v2], t).map((v) => v * lit + shine);
    // The nearest and the second nearest of the scattered middles: where they are equally far runs a crack.
    const s = u.size * h, ax = x / s + (noise(qx * 26, qy * 26, u.seed + 5) - 0.5) * 0.35, ay = y / s + (noise(qx * 26, qy * 26, u.seed + 6) - 0.5) * 0.35, ix = Math.floor(ax), iy = Math.floor(ay);
    let one = 9, two = 9, id = 0, tx = 0, ty = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const dx = ix + i + 0.1 + 0.8 * hash(ix + i, iy + j, u.seed + 7) - ax, dy = iy + j + 0.1 + 0.8 * hash(ix + i, iy + j, u.seed + 8) - ay, d = Math.sqrt(dx * dx + dy * dy);
      if (d < one) { two = one; one = d; id = hash(ix + i, iy + j, u.seed + 9); tx = -dx; ty = -dy; } else if (d < two) two = d;
    }
    const gap = (two - one) * 0.5, c = u.crack * 1.7 - id * 0.7, line = Math.min(1, Math.max(0, c) / 0.4) * 0.05, gone = smooth(0.4, 1, c) * 1.3, hole = Math.max(line, gone);
    if (c <= 0) return settle(own, stone, 1, u.amount);
    const open = 1 - smooth(hole * 0.75, hole + 0.004, gap), away = Math.max(1e-3, Math.sqrt(tx * tx + ty * ty)), rim = (1 - smooth(hole, hole + 0.09, gap)) * ((tx * u.lx + ty * u.ly) / away) * 0.5;
    const under = lay([0.03, 0.025, 0.03], own, smooth(0.15, 0.6, c)).map((v) => v * mix(0.35, 1, smooth(0, 0.16, hole - gap)));
    return settle(own, lay(stone.map((v) => clamp(v * (1 + rim), 0, 1)), under, open), 1, u.amount);
  },
  "depth-zipper": (x, y, own, fetch, w, h, u) => {
    const ax = u.x0 * w, ay = u.y0 * h, bx = u.x1 * w - ax, by = u.y1 * h - ay, L = Math.max(1, Math.sqrt(bx * bx + by * by)), ex = bx / L, ey = by / L, dx = x + 0.5 - ax, dy = y + 0.5 - ay;
    const a = (dx * ex + dy * ey) / L, on = clamp(a, 0, 1), off = L * (u.bend * 0.5 * Math.sin(Math.PI * on) + u.wave * 0.05 * Math.sin(TAU * 2 * on)), s = -dx * ey + dy * ex - off, side = s < 0 ? -1 : 1;
    const head = u.k * 1.3, since = head - a, far = smooth(0.72, 1, u.k), T = u.teeth * h;
    const G = Math.max(0, u.wide * h * 0.5 * smooth(0, 0.7, since)) + far * far * Math.max(w, h) * 1.6, R = u.curl * h * smooth(0, 0.08 * h, G), out = Math.abs(s) - G, step = (a * L) / Math.max(0.5, T * 0.9), pitch = fract(step + (side < 0 ? 0.5 : 0));
    let c: Three = [own[0], own[1], own[2]], solid = 1;
    if (out < 0) {
      // The hole: only the shadow of the rolls lies on what is behind.
      c = [0, 0, 0]; solid = 0.6 * Math.exp(out / Math.max(1, R + T * 2)) * Math.min(1, G / Math.max(1, T));
    } else if (out < 2 * R) {
      const t = out / R - 1, up = Math.sqrt(Math.max(0, 1 - t * t)), back = Math.max(0, G + R - R * (Math.PI - Math.asin(clamp(t, -1, 1)))), m = side * back - s, seen = fetch(x - ey * m, y + ex * m);
      const k = 0.25 + 0.75 * up + 0.35 * smooth(0.93, 1, up);
      c = lay([u.l0, u.l1, u.l2], seen, 0.3).map((v) => v * k) as Three;
    } else {
      const k = 1 - 0.55 * Math.exp(-(out - 2 * R) / Math.max(1, R * 0.7 + T)) * Math.min(1, G / Math.max(1, T) + 0.5);
      c = [own[0] * k, own[1] * k, own[2] * k];
    }
    // Teeth: closed ahead of the slider, one row on each edge behind it.
    const tooth = G < T * 0.5 ? (Math.abs(s) < T ? 1 : 0) : out < 0 && out > -T && pitch < 0.55 ? 1 : 0;
    if (tooth > 0.5 && a > -0.01 && a < 1.01) {
      const at = G < T * 0.5 ? fract(step) : pitch / 0.55, k = 0.35 + 0.8 * Math.sin(Math.PI * at) * (0.7 + 0.3 * (G < T * 0.5 ? 1 - Math.abs(s) / T : 1 + out / T));
      c = [u.m0 * k, u.m1 * k, u.m2 * k]; solid = 1;
    }
    const ly = (a - head) * L, body = box(s, ly, T * 2, T * 2.3), pull = Math.max(box(s, ly - T * 6, T * 1.1, T * 3.6), -box(s, ly - T * 7.5, T * 0.55, T * 1.2)), near = Math.min(body, pull);
    if (head < 1.06 && near < 0) {
      const k = 0.55 + 0.5 * smooth(0, T * 0.5, -near) + 0.25 * Math.sin((s / T) * 1.4 + 0.8);
      c = [u.m0 * k, u.m1 * k, u.m2 * k]; solid = 1;
    }
    return settle(own, c.map((v) => clamp(v, 0, 1)), solid, u.amount);
  },
  "depth-sculptor": (x, y, own, fetch, w, h, u) => {
    const mx = w / 2, my = h / 2, zoom = u.rise / (h * 2.4), at = (z: number): [number, number] => [mx + (x - mx) * (1 - z * zoom) - u.vx * u.rise * z, my + (y - my) * (1 - z * zoom) - u.vy * u.rise * z];
    // From the highest possible point down to the first solid one.
    let high = 1.02, low = 0;
    for (let i = 0; i < 44; i++) {
      const z = 1 - i / 44, q = at(z);
      if (risen(fetch, q[0], q[1], h, u) >= z) { low = z; break; }
      high = z;
    }
    if (low > 0) for (let i = 0; i < 5; i++) { const z = (low + high) / 2, q = at(z); if (risen(fetch, q[0], q[1], h, u) >= z) low = z; else high = z; }
    const [bx, by] = at(low), top = risen(fetch, bx, by, h, u), c = fetch(bx, by);
    let k = mix(1, mix(1 - u.dark, 1.12, smooth(0, 0.6, low)), u.amount);
    if (u.kind > 0.5) k *= top > low + 0.03 ? 0.42 : 1;
    else {
      const e = h * 0.006, gx = risen(fetch, bx + e, by, h, u) - risen(fetch, bx - e, by, h, u), gy = risen(fetch, bx, by + e, h, u) - risen(fetch, bx, by - e, h, u);
      k *= clamp(1 + ((gx + gy) * u.rise * 0.5) / (e * 2), 0.4, 1.45);
    }
    // A short walk towards the light finds what stands in its way.
    for (let i = 1; i <= 8; i++) { const z = low + i * 0.05; if (z < 1 && risen(fetch, bx - i * u.rise * 0.035, by - i * u.rise * 0.035, h, u) > z + 0.02) { k *= 0.62; break; } }
    return settle(own, [clamp(c[0] * k, 0, 1), clamp(c[1] * k, 0, 1), clamp(c[2] * k, 0, 1)], 1, smooth(0, 0.15, u.amount));
  },
  "depth-eclipse": (x, y, own, _fetch, w, h, u) => {
    const nx = -u.dy, ny = u.dx, reach = (Math.abs(u.dx) * w + Math.abs(u.dy) * h) / 2, across = (Math.abs(nx) * w + Math.abs(ny) * h) / 2, R = u.reveal > 0.5 ? Math.max(u.size * h, across * 1.08) : u.size * h;
    const way = mix(-1, 1, u.k) * (reach + R * 1.02), bow = u.reveal > 0.5 ? 0 : -u.bend * h * Math.cos(Math.PI * (u.k - 0.5)), sx = u.dx * way + nx * bow, sy = u.dy * way + ny * bow;
    const px = x + 0.5 - w / 2 - sx, py = y + 0.5 - h / 2 - sy, far = Math.max(1e-3, Math.sqrt(px * px + py * py)), r = far / R, ux = px / far, uy = py / far, off = Math.sqrt(sx * sx + sy * sy), total = 1 - smooth(0, R * 0.9 + 1, off);
    // The light stands behind the middle of the picture, so the lit side of the rim walks around the sphere.
    const facing = off > 0.5 ? (-ux * sx - uy * sy) / off : 1, rim = mix(smooth(-0.35, 1, facing), 1, total), g = (0.75 + 0.5 * noise(ux * 5 + 9, uy * 5 + 9 + u.k * 3, u.seed)) * rim * u.glow;
    const thrown = 1 - smooth(0.55, 1.45, Math.sqrt((px - sx * 0.3) ** 2 + (py - sy * 0.3) ** 2) / R), dim = 1 - u.shadow * Math.max(total * 0.75, thrown * 0.8);
    const halo = g * (0.55 * Math.exp(-Math.max(0, r - 1) * 7) + 0.5 * Math.exp(-Math.max(0, r - 1) * 45));
    let solid = 1, c: Three = [own[0] * dim + u.c0 * halo, own[1] * dim + u.c1 * halo, own[2] * dim + u.c2 * halo];
    if (u.reveal > 0.5 && px * u.dx + py * u.dy < 0) { solid = 0.6 * u.shadow * thrown; c = [0, 0, 0]; }
    const inside = 1 - smooth(1 - 1.5 / R, 1, r);
    if (inside > 0) {
      const z = Math.sqrt(Math.max(0, 1 - r * r)), rock = noise(ux * r * 6 / (0.4 + z) + 20 + u.k * 4, uy * r * 6 / (0.4 + z) + 20, u.seed + 1), edge = Math.pow(Math.min(1, r), 26) * g, k = 0.012 + 0.03 * rock * (0.3 + 0.7 * rim);
      c = lay(c.map((v) => v * solid), [k + u.c0 * edge, k + u.c1 * edge, k * 1.3 + u.c2 * edge], inside);
      solid = mix(solid, 1, inside); c = c.map((v) => v / Math.max(solid, 1e-4)) as Three;
    }
    return settle(own, c.map((v) => clamp(v, 0, 1)), solid, u.amount);
  },
};

export function applyDepthEffect(type: DepthEffectType, p: ResolvedProParams, data: Uint8ClampedArray, width: number, height: number): void {
  if (isDepthNeutral(p)) return;
  const src = new Uint8ClampedArray(data), u = depthEffectUniforms(type, p), shade = SHADE[type];
  const map = type === "depth-marble" || type === "depth-sculptor" ? new Float32Array(width * height) : null;
  if (map) for (let i = 0; i < map.length; i++) map[i] = (0.299 * src[i * 4] + 0.587 * src[i * 4 + 1] + 0.114 * src[i * 4 + 2]) / 255;
  /** The mix of the four pixels around a point. */
  const between = (from: ArrayLike<number>, step: number, c: number, x: number, y: number) => {
    x = clamp(x, 0, width - 1); y = clamp(y, 0, height - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = x0 + 1 < width ? x0 + 1 : x0, y1 = y0 + 1 < height ? y0 + 1 : y0, fx = x - x0, fy = y - y0;
    return mix(mix(from[(y0 * width + x0) * step + c], from[(y0 * width + x1) * step + c], fx), mix(from[(y1 * width + x0) * step + c], from[(y1 * width + x1) * step + c], fx), fy);
  };
  const fetch: Fetch = Object.assign((x: number, y: number) => [between(src, 4, 0, x, y) / 255, between(src, 4, 1, x, y) / 255, between(src, 4, 2, x, y) / 255], { light: (x: number, y: number) => between(map!, 1, 0, x, y) });
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4, c = shade(x, y, [src[o] / 255, src[o + 1] / 255, src[o + 2] / 255], fetch, width, height, u);
    data[o] = Math.round(c[0] * 255); data[o + 1] = Math.round(c[1] * 255); data[o + 2] = Math.round(c[2] * 255);
    if (c[3] < 1) data[o + 3] = Math.round(src[o + 3] * c[3]);
  }
}
