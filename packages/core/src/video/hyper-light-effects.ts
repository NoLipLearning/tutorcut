/**
 * "Hyperjumper Style" effects that work with light (the gem is in hyper-gem-effect.ts): Detail Light, which hits the picture hard without burning it to
 * white, and Living Plaster, which puts the picture on a rough wall. For each: the settings, the numbers, the processor's
 * version and the graphics card's, side by side because they must stay the same.
 * The light is added up in linear light, like in the 3D scenes.
 */
import { advanced, blend, choice, clamp, colorOf, GOLDEN, hash, luma, mix, n, num, point, rate, rgb, seeded, seedOf, smooth, stepOf, strength, type HyperParts, type HyperUniforms, type Pixel } from "./hyper-parts";
import { HYPER_GEM } from "./hyper-gem-effect";
import { HYPER_THREADS, HYPER_WORD_GLOW } from "./hyper-glow-effects";
import type { ResolvedProParams } from "./pro-effects";
import { SURFACE_GLSL, SURFACE_KINDS, SURFACE_MIX, surfaceAt, surfaceNumbers, type SurfaceKind, type SurfaceNumbers } from "./surface-material";

export const HYPER_LIGHT_TYPES = ["hyper-detail-light", "hyper-plaster", "hyper-gem", "hyper-threads", "hyper-word-glow"] as const;
export type HyperLightType = (typeof HYPER_LIGHT_TYPES)[number];

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const screen = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const linearPx = (c: readonly number[]): Pixel => [linear(c[0]), linear(c[1]), linear(c[2])];
const top = (c: readonly number[]) => Math.max(c[0], c[1], c[2]);
const times = (c: readonly number[], k: number): Pixel => [c[0] * k, c[1] * k, c[2] * k];
export const LINEAR_GLSL = `
vec3 linear3(vec3 c) { return mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 screen3(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
float top3(vec3 c) { return max(c.r, max(c.g, c.b)); }`;

/** Brings what is too bright down as a whole, so its color and its drawing stay. */
export const protect = (peak: number, knee: number, guard: number): number => {
  if (peak <= knee) return 1;
  const range = Math.max(1 - knee, 0.001);
  return mix(peak, knee + range * (1 - Math.exp(-(peak - knee) / range)), guard) / peak;
};
export const PROTECT_GLSL = `
float protect(float peak, float knee, float guard) {
  if (peak <= knee) return 1.0;
  float range = max(1.0 - knee, 0.001);
  return mix(peak, knee + range * (1.0 - exp(-(peak - knee) / range)), guard) / peak;
}`;

const beam = (x: number, y: number, w: number, h: number, u: HyperUniforms) => {
  const d = Math.hypot(x + 0.5 - u.cx * w, y + 0.5 - u.cy * h) / (h * u.size);
  return 1 - smooth(0.15, 1, d);
};
const detailLight: HyperParts = {
  label: "Detail Light",
  description: "A hard light on the picture that keeps faces and drawing instead of burning them to white",
  params: [
    strength(), num("power", "Light power", -4, 6, 0.1, 1.5, "EV"), num("rescue", "Detail rescue", 0, 100, 1, 72, "%"), num("guard", "Highlight guard", 0, 100, 1, 80, "%"),
    ...point(50, 42), num("size", "Light size", 5, 300, 1, 80, "%"), ...rgb("tint", "Light color", [255, 244, 228]),
    ...advanced(num("floor", "Ambient floor", 0, 100, 1, 18, "%"), num("shadow", "Shadow depth", 0, 100, 1, 85, "%"), num("knee", "Highlight knee", 20, 95, 1, 65, "%"), num("radius", "Texture size", 1, 48, 0.5, 6, "px"),
      num("limit", "Detail limit", 0, 3, 0.05, 0.65, "EV"), num("keep", "Keep surface color", 0, 100, 1, 25, "%"), num("glow", "Glow energy", 0, 200, 1, 65, "%"), num("vary", "Light variation", 0, 100, 1, 0, "%"), rate(8), ...seeded),
  ],
  uniforms: (p, amount) => {
    const c = colorOf(p, "tint", "c"), lit = linearPx([c.c0, c.c1, c.c2]), gray = luma(lit), keep = n(p, "keep") / 100;
    const gain = Math.pow(2, n(p, "power")) * (1 + (hash(seedOf(p), stepOf(p), 21) * 2 - 1) * 0.65 * (n(p, "vary") / 100));
    return {
      amount, cx: n(p, "centerX") / 100, cy: n(p, "centerY") / 100, size: n(p, "size") / 100, l0: mix(lit[0], gray, keep) * gain, l1: mix(lit[1], gray, keep) * gain, l2: mix(lit[2], gray, keep) * gain,
      base: mix(1, n(p, "floor") / 100, n(p, "shadow") / 100), // Most of what they do comes early, so the usual settings already keep most of the drawing.
      rescue: 1 - (1 - n(p, "rescue") / 100) ** 2, guard: 1 - (1 - n(p, "guard") / 100) ** 2, knee: n(p, "knee") / 100, radius: n(p, "radius"), limit: n(p, "limit"), glow: n(p, "glow") / 100,
    };
  },
  shade: (x, y, own, fetch, w, h, u) => {
    const light = (px: number, py: number): Pixel => { const b = beam(px, py, w, h, u); return [u.base + u.l0 * b, u.base + u.l1 * b, u.base + u.l2 * b]; };
    const here = light(x, y), base = linearPx(own), raw: Pixel = [base[0] * here[0], base[1] * here[1], base[2] * here[2]], held = times(raw, protect(top(raw), u.knee, u.guard));
    const seen = Math.log2(luma(base) + 0.001), lit = Math.log2(luma(held) + 0.001);
    // What stands out from its surroundings, before and after the light. Points that are very different do not count: that is an edge, not drawing.
    let before = 0, after = 0, all = 0, wide = 0;
    for (let i = 0; i < 24; i++) {
      const at = Math.sqrt((i + 0.5) / 24) * u.radius * 2, t = i * GOLDEN, c = linearPx(fetch(x + Math.cos(t) * at, y + Math.sin(t) * at));
      const r: Pixel = [c[0] * here[0], c[1] * here[1], c[2] * here[2]], l = Math.log2(luma(c) + 0.001), k = Math.exp(-((l - seen) * (l - seen)) / 4.5);
      before += l * k; wide += (l - seen) * (l - seen) * k; after += Math.log2(luma(r) * protect(top(r), u.knee, u.guard) + 0.001) * k; all += k;
    }
    all = Math.max(all, 1e-4);
    const missing = seen - before / all - (lit - after / all), hot = smooth(u.knee * 0.7, 1.2, top(raw)), some = smooth(0.003, 0.03, luma(base));
    let c = times(held, Math.pow(2, clamp(missing, -u.limit, u.limit) * u.rescue * hot * some));
    // The surroundings step down by as much as the drawing swings, so its bright side has somewhere to go.
    const swing = Math.sqrt(Math.max(0, wide / all - (before / all - seen) ** 2));
    c = times(c, Math.pow(2, -1.35 * Math.min(swing, u.limit) * u.rescue * hot * some));
    c = times(c, mix(1, protect(top(c), mix(u.knee, 0.92, u.rescue), 1), u.guard * hot));
    if (u.glow > 0) {
      const sum: Pixel = [0, 0, 0];
      for (let i = 0; i < 40; i++) {
        const at = (i + 0.5) / 40, t = i * GOLDEN + 0.4, px = x + Math.cos(t) * at * h * 0.16, py = y + Math.sin(t) * at * h * 0.16, there = light(px, py), s = linearPx(fetch(px, py));
        const r: Pixel = [s[0] * there[0], s[1] * there[1], s[2] * there[2]], over = (1 - protect(top(r), u.knee, 1)) * (1 - at) * 0.05;
        for (let j = 0; j < 3; j++) sum[j] += Math.min(r[j], 6) * over;
      }
      // Most of the glow stays off what the light already hits, or it would wash the drawing out again.
      for (let j = 0; j < 3; j++) c[j] = 1 - (1 - Math.min(1, c[j])) * Math.exp(-sum[j] * u.glow * mix(1, 0.3 * (1 - 0.7 * u.rescue), beam(x, y, w, h, u)));
    }
    return blend(own, [screen(clamp(c[0], 0, 1)), screen(clamp(c[1], 0, 1)), screen(clamp(c[2], 0, 1))], u.amount);
  },
  functions: `${LINEAR_GLSL}${PROTECT_GLSL}
float beam(vec2 p, float w, float h) { return 1.0 - smoothT(0.15, 1.0, length(p + 0.5 - vec2(u_cx * w, u_cy * h)) / (h * u_size)); }
vec3 light(vec2 p, float w, float h) { return u_base + vec3(u_l0, u_l1, u_l2) * beam(p, w, h); }`,
  body: `
  vec3 here = light(p, w, h), base = linear3(own), raw = base * here, held = raw * protect(top3(raw), u_knee, u_guard);
  float seen = log2(lum(base) + 0.001), lit = log2(lum(held) + 0.001), before = 0.0, after = 0.0, all = 0.0, wide = 0.0;
  for (int i = 0; i < 24; i++) {
    float at = sqrt((float(i) + 0.5) / 24.0) * u_radius * 2.0, t = float(i) * 2.399963229728653;
    vec3 c = linear3(px(p + vec2(cos(t), sin(t)) * at)), r = c * here;
    float l = log2(lum(c) + 0.001), k = exp(-(l - seen) * (l - seen) / 4.5);
    before += l * k; wide += (l - seen) * (l - seen) * k; after += log2(lum(r) * protect(top3(r), u_knee, u_guard) + 0.001) * k; all += k;
  }
  all = max(all, 1e-4);
  float missing = seen - before / all - (lit - after / all), hot = smoothT(u_knee * 0.7, 1.2, top3(raw)), some = smoothT(0.003, 0.03, lum(base));
  vec3 c = held * exp2(clamp(missing, -u_limit, u_limit) * u_rescue * hot * some);
  float off = before / all - seen;
  c *= exp2(-1.35 * min(sqrt(max(0.0, wide / all - off * off)), u_limit) * u_rescue * hot * some);
  c *= mix(1.0, protect(top3(c), mix(u_knee, 0.92, u_rescue), 1.0), u_guard * hot);
  if (u_glow > 0.0) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 40; i++) {
      float at = (float(i) + 0.5) / 40.0, t = float(i) * 2.399963229728653 + 0.4; vec2 q = p + vec2(cos(t), sin(t)) * at * h * 0.16;
      vec3 r = linear3(px(q)) * light(q, w, h);
      sum += min(r, 6.0) * (1.0 - protect(top3(r), u_knee, 1.0)) * (1.0 - at) * 0.05;
    }
    c = 1.0 - (1.0 - min(c, 1.0)) * exp(-sum * u_glow * mix(1.0, 0.3 * (1.0 - 0.7 * u_rescue), beam(p, w, h)));
  }
  return mix(own, screen3(clamp(c, 0.0, 1.0)), u_amount);`,
};

const pct = (p: ResolvedProParams, key: string) => n(p, key) / 100;
const plaster: HyperParts = {
  label: "Living Plaster",
  description: "Puts the picture on a rough wall whose bumps, chips and cracks catch the light",
  params: [
    strength(), choice("kind", "Surface", [["plaster", "Old plaster"], ["concrete", "Raw concrete"], ["brick", "Painted brick"], ["canvas", "Rough canvas"], ["stone", "Volcanic stone"], ["planks", "Planks"]]),
    num("rough", "Roughness", 0, 100, 1, 65, "%"), num("grain", "Grain size", 10, 500, 1, 100, "%"), num("catch", "Light catch", 0, 200, 1, 110, "%"),
    num("angle", "Light from", 0, 360, 1, 215, "°"), num("height", "Light height", 5, 85, 1, 32, "°"),
    ...advanced(num("depth", "Relief depth", 0, 30, 0.1, 7), num("fine", "Fine grain", 0, 100, 1, SURFACE_MIX.fine * 100, "%"), num("bumps", "Large bumps", 0, 100, 1, SURFACE_MIX.bumps * 100, "%"), num("pits", "Pits", 0, 100, 1, SURFACE_MIX.pits * 100, "%"),
      num("cracks", "Cracks", 0, 100, 1, SURFACE_MIX.cracks * 100, "%"), num("crackWidth", "Crack width", 0.25, 12, 0.05, SURFACE_MIX.crackWidth), num("loss", "Paint loss", 0, 100, 1, SURFACE_MIX.loss * 100, "%"),
      num("shadows", "Small shadows", 0, 100, 1, 65, "%"), num("occlusion", "Dark hollows", 0, 100, 1, 40, "%"), num("shine", "Shine", 0, 100, 1, 8, "%"), num("gloss", "Shine width", 5, 100, 1, 85, "%"),
      num("warp", "Picture warp", 0, 100, 1, 20, "%"), num("turn", "Turn the surface", -180, 180, 1, 0, "°"), ...rgb("tint", "Wall color", [216, 211, 199]), num("tintMix", "Wall color amount", 0, 100, 1, 15, "%"), num("seed", "Seed", 0, 9999, 1, 1, undefined, false)),
  ],
  uniforms: (p, amount) => {
    const { seed: _seed, ...mixed } = surfaceNumbers((SURFACE_KINDS as readonly string[]).includes(String(p.kind)) ? (p.kind as SurfaceKind) : "plaster",
      { fine: pct(p, "fine"), bumps: pct(p, "bumps"), pits: pct(p, "pits"), cracks: pct(p, "cracks"), crackWidth: n(p, "crackWidth"), loss: pct(p, "loss"), seed: 0 });
    const a = (n(p, "angle") * Math.PI) / 180, up = (n(p, "height") * Math.PI) / 180, turn = (n(p, "turn") * Math.PI) / 180, tint = colorOf(p, "tint", "c"), c = linearPx([tint.c0, tint.c1, tint.c2]);
    // The noise takes whole numbers up to 65536, thirty-two of them for every seed.
    return { ...mixed, amount, seed: seedOf(p) % 2000, depth: n(p, "depth") * pct(p, "rough") * 1.5, grain: Math.max(0.1, pct(p, "grain")), catch: pct(p, "catch"), lx: Math.cos(a) * Math.cos(up), ly: Math.sin(a) * Math.cos(up), lz: Math.sin(up),
      shadows: pct(p, "shadows"), occlusion: pct(p, "occlusion"), shine: pct(p, "shine"), gloss: 2 / Math.pow(Math.max(0.05, pct(p, "gloss")), 4), warp: pct(p, "warp"), ca: Math.cos(turn), sa: Math.sin(turn), c0: c[0], c1: c[1], c2: c[2], tintMix: pct(p, "tintMix") };
  },
  shade: (x, y, own, fetch, w, h, u) => {
    const unit = h > w ? w / 1080 : h / 1080, foot = 1 / (unit * u.grain), numbers = u as unknown as SurfaceNumbers;
    // Into the wall's own directions, and back.
    const rx = (x + 0.5 - w / 2) / (unit * u.grain), ry = (y + 0.5 - h / 2) / (unit * u.grain), sx = rx * u.ca + ry * u.sa + 4000, sy = -rx * u.sa + ry * u.ca + 4000;
    const e = Math.max(1.5, foot), at = (px: number, py: number) => surfaceAt(px, py, numbers, foot), [high, chip, hollow, tone] = at(sx, sy);
    const gx = ((at(sx + e, sy)[0] - high) * u.depth * 4) / e, gy = ((at(sx, sy + e)[0] - high) * u.depth * 4) / e;
    let nx = -(gx * u.ca - gy * u.sa), ny = -(gx * u.sa + gy * u.ca);
    const long = Math.hypot(nx, ny, 1), nz = 1 / long;
    nx /= long; ny /= long;
    const lx = u.lx * u.ca + u.ly * u.sa, ly = -u.lx * u.sa + u.ly * u.ca;
    let shadow = 0;
    if (u.shadows > 0) for (let i = 1; i < 5; i++) {
      const d = i * i * 1.6;
      shadow = Math.max(shadow, smooth(0, 1.6, (at(sx + lx * d, sy + ly * d)[0] - high) * u.depth * 4 - (d * u.lz) / 0.9) * (1 - i * 0.12));
    }
    const push = u.warp * unit * 26, c = linearPx(push > 0 ? fetch(x + nx * push, y + ny * push) : own);
    // Turned to 1 on the flat wall, so the picture keeps its brightness and only the bumps change it.
    const facing = Math.max(0, nx * u.lx + ny * u.ly + nz * u.lz) / u.lz, light = clamp(1 + (facing - 1) * u.catch, 0, 4) * (1 - shadow * u.shadows * 0.75);
    const dark = 1 - u.occlusion * clamp(hollow * 0.8 + smooth(0.05, -0.35, high) * 0.6, 0, 1), body = luma(c), glint = Math.pow(Math.max(0, nx * u.lx * 0.7 + ny * u.ly * 0.7 + nz * Math.sqrt((1 + u.lz) / 2)), u.gloss) * u.shine * Math.min(light, 2);
    const out = [0, 1, 2].map((k) => {
      const wall = [u.c0, u.c1, u.c2][k], painted = mix(c[k], c[k] * wall * 1.25 + wall * 0.02, u.tintMix) * mix(1, 0.8 + 0.4 * tone, 0.6), bare = wall * (0.12 + body * 0.7);
      const v = mix(painted, bare, chip * 0.7) * light * dark + glint * (1 - chip) * (0.1 + body * 0.4);
      return screen(clamp(v < 0.7 ? v : 0.7 + 0.3 * (1 - Math.exp((0.7 - v) / 0.6)), 0, 1));
    });
    return blend(own, out, u.amount);
  },
  functions: `#define PI 3.141592653589793
${LINEAR_GLSL}${SURFACE_GLSL}`,
  body: `
  float unit = min(w, h) / 1080.0, foot = 1.0 / (unit * u_grain);
  vec2 r = (p + 0.5 - vec2(w, h) * 0.5) / (unit * u_grain), s = vec2(r.x * u_ca + r.y * u_sa, -r.x * u_sa + r.y * u_ca) + 4000.0;
  float e = max(1.5, foot);
  vec4 here = surfaceAt(s, foot);
  vec2 g = (vec2(surfaceAt(s + vec2(e, 0.0), foot).x, surfaceAt(s + vec2(0.0, e), foot).x) - here.x) * u_depth * 4.0 / e;
  vec3 n = normalize(vec3(-(g.x * u_ca - g.y * u_sa), -(g.x * u_sa + g.y * u_ca), 1.0));
  vec2 way = vec2(u_lx * u_ca + u_ly * u_sa, -u_lx * u_sa + u_ly * u_ca);
  float shadow = 0.0;
  if (u_shadows > 0.0) for (int i = 1; i < 5; i++) {
    float d = float(i * i) * 1.6;
    shadow = max(shadow, smoothT(0.0, 1.6, (surfaceAt(s + way * d, foot).x - here.x) * u_depth * 4.0 - d * u_lz / 0.9) * (1.0 - float(i) * 0.12));
  }
  float push = u_warp * unit * 26.0;
  vec3 c = linear3(push > 0.0 ? px(p + n.xy * push) : own);
  float facing = max(0.0, dot(n, vec3(u_lx, u_ly, u_lz))) / u_lz, light = clamp(1.0 + (facing - 1.0) * u_catch, 0.0, 4.0) * (1.0 - shadow * u_shadows * 0.75);
  float dark = 1.0 - u_occlusion * clamp(here.z * 0.8 + smoothT(0.05, -0.35, here.x) * 0.6, 0.0, 1.0), body = lum(c);
  float glint = pow(max(0.0, n.x * u_lx * 0.7 + n.y * u_ly * 0.7 + n.z * sqrt((1.0 + u_lz) / 2.0)), u_gloss) * u_shine * min(light, 2.0);
  vec3 wall = vec3(u_c0, u_c1, u_c2), painted = mix(c, c * wall * 1.25 + wall * 0.02, u_tintMix) * mix(1.0, 0.8 + 0.4 * here.w, 0.6);
  vec3 v = mix(painted, wall * (0.12 + body * 0.7), here.y * 0.7) * light * dark + glint * (1.0 - here.y) * (0.1 + body * 0.4);
  v = mix(v, 0.7 + 0.3 * (1.0 - exp((0.7 - v) / 0.6)), step(0.7, v));
  return mix(own, screen3(clamp(v, 0.0, 1.0)), u_amount);`,
};

export const HYPER_LIGHT: Readonly<Record<HyperLightType, HyperParts>> = { "hyper-detail-light": detailLight, "hyper-plaster": plaster, "hyper-gem": HYPER_GEM, "hyper-threads": HYPER_THREADS, "hyper-word-glow": HYPER_WORD_GLOW };
