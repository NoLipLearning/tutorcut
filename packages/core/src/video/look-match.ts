/**
 * "Match a Look": any clip takes on the light, colors and texture of a look. A look is only numbers, read from a
 * picture or a few frames of a video: how light is spread, which color every brightness has, how much fine drawing
 * there is and how colorful it is. The clip is measured the same way, once over its whole length, so the picture never
 * pumps. Then its light is moved to where the look has it, but never stretched further than its noise allows.
 */
import { advanced, choice, clamp, disc, GOLDEN, luma, mix, n, num, strength, type HyperParts, type HyperUniforms, type Pixel } from "./hyper-parts";
import type { ResolvedProParams } from "./pro-effects";

const TONES = 17, COLORS = 9;
export interface LookNumbers {
  /** The brightness that so many sixteenths of the picture stay under. */
  readonly tone: readonly number[];
  /** The color of every brightness, from black to white in eight steps. */
  readonly ramp: readonly (readonly [number, number, number])[];
  /** How much a point differs from its close and its wider neighborhood. */
  readonly fine: number;
  readonly coarse: number;
  /** How much of the color comes from the look and not from the clip. */
  readonly color: number;
}
export interface LookPicture { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number }

/** Reads a look, or a clip, from pictures that are about 480 points wide. Null when there is nothing in them. */
export function readLook(pictures: readonly LookPicture[]): LookNumbers | null {
  const steps = new Float64Array(256), sums = new Float64Array(256 * 3);
  let all = 0, fine = 0, coarse = 0, near = 0, colorful = 0;
  for (const { data, width, height } of pictures) {
    const light = new Float32Array(width * height);
    for (let i = 0, o = 0; o < data.length; i++, o += 4) {
      const r = data[o], g = data[o + 1], b = data[o + 2], l = 0.299 * r + 0.587 * g + 0.114 * b;
      light[i] = l / 255;
      if (data[o + 3] < 128) { light[i] = -1; continue; }
      const v = Math.round(l);
      steps[v]++; sums[v * 3] += r; sums[v * 3 + 1] += g; sums[v * 3 + 2] += b; all++;
      colorful += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    }
    const small = Math.max(1, Math.round(height / 180)), wide = small * 5;
    for (let y = wide; y < height - wide; y += 2) for (let x = wide; x < width - wide; x += 2) {
      const i = y * width + x, l = light[i], cross = (r: number) => (light[i - r] + light[i + r] + light[i - r * width] + light[i + r * width]) / 4;
      if (l < 0) continue;
      fine += Math.abs(l - cross(small)); coarse += Math.abs(l - cross(wide)); near++;
    }
  }
  if (!all) return null;
  const tone: number[] = [];
  for (let k = 0, v = 0, sum = 0; k < TONES; k++) {
    const want = (0.004 + (0.992 * k) / (TONES - 1)) * all;
    while (v < 255 && sum + steps[v] < want) sum += steps[v++];
    tone.push(v / 255);
  }
  const ramp = Array.from({ length: COLORS }, (_, k): [number, number, number] => {
    // The colors around this brightness. Where the picture has none, the nearest it has, moved to the right brightness.
    let weight = 1e-9; const color = [0, 0, 0], at = k / (COLORS - 1);
    for (let v = 0; v < 256; v++) { if (!steps[v]) continue; const w = Math.exp(-(((v / 255 - at) / 0.06) ** 2)) + 1e-7 / (0.02 + (v / 255 - at) ** 2); weight += w * steps[v]; for (let c = 0; c < 3; c++) color[c] += (w * sums[v * 3 + c]) / 255; }
    const got = color.map((c) => c / weight), off = at - (0.299 * got[0] + 0.587 * got[1] + 0.114 * got[2]);
    return got.map((c) => clamp(c + off * 0.85, 0, 1)) as [number, number, number];
  });
  return { tone, ramp, fine: fine / Math.max(1, near), coarse: coarse / Math.max(1, near), color: clamp(0.35 + (1.1 * colorful) / all, 0.4, 0.85) };
}

const hex = (v: number) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, "0");
export const lookToText = (look: LookNumbers): string => [...look.tone, ...look.ramp.flat(), look.fine * 4, look.coarse * 4, look.color].map(hex).join("");
export function lookFromText(text: unknown): LookNumbers | null {
  if (typeof text !== "string" || !/^[0-9a-f]{94}$/.test(text)) return null;
  const v = Array.from({ length: 47 }, (_, i) => parseInt(text.slice(i * 2, i * 2 + 2), 16) / 255);
  return { tone: v.slice(0, TONES), ramp: Array.from({ length: COLORS }, (_, k) => v.slice(TONES + k * 3, TONES + k * 3 + 3) as unknown as [number, number, number]), fine: v[44] / 4, coarse: v[45] / 4, color: v[46] };
}

const look = (tone: readonly number[], ramp: readonly number[], fine: number, coarse: number, color: number): LookNumbers =>
  ({ tone: tone.map((v) => v / 100), ramp: Array.from({ length: COLORS }, (_, k) => [ramp[k * 3] / 100, ramp[k * 3 + 1] / 100, ramp[k * 3 + 2] / 100] as const), fine, coarse, color });
export const MATCH_LOOKS: Readonly<Record<string, { readonly label: string; readonly look: LookNumbers }>> = {
  furnace: { label: "Furnace", look: look([4, 13, 19, 25, 28, 39, 50, 65, 76, 86, 96, 98, 98, 99, 99, 99, 100], [16, 0, 0, 42, 5, 3, 73, 13, 2, 82, 27, 6, 89, 43, 8, 92, 59, 10, 93, 75, 19, 95, 89, 54, 100, 100, 92], 0.013, 0.035, 0.82) },
  signal: { label: "Deep Blue", look: look([0, 1, 2, 3, 4, 6, 8, 11, 14, 17, 21, 26, 32, 39, 48, 62, 98], [0, 0, 5, 5, 13, 29, 11, 26, 55, 19, 40, 71, 28, 53, 88, 40, 66, 93, 52, 80, 97, 71, 91, 99, 96, 100, 100], 0.008, 0.02, 0.68) },
  theater: { label: "Old Theater", look: look([1, 8, 12, 17, 22, 27, 31, 35, 38, 41, 44, 47, 50, 55, 61, 73, 99], [0, 2, 0, 9, 14, 10, 21, 27, 19, 33, 40, 29, 46, 52, 39, 59, 65, 49, 71, 77, 60, 86, 89, 75, 100, 100, 96], 0.012, 0.03, 0.62) },
  toxic: { label: "Toxic Night", look: look([0, 2, 4, 6, 9, 12, 16, 20, 25, 31, 37, 44, 52, 61, 72, 85, 99], [0, 3, 2, 2, 16, 8, 5, 32, 12, 14, 48, 12, 32, 65, 14, 56, 80, 22, 78, 92, 42, 92, 98, 72, 100, 100, 94], 0.012, 0.03, 0.8) },
  dusk: { label: "Violet Dusk", look: look([2, 5, 8, 12, 16, 20, 25, 30, 35, 41, 47, 54, 61, 69, 78, 89, 99], [4, 1, 10, 17, 6, 34, 34, 12, 54, 56, 22, 62, 78, 36, 60, 93, 54, 54, 99, 73, 58, 100, 89, 76, 100, 98, 94], 0.009, 0.025, 0.75) },
  print: { label: "Black Print", look: look([0, 0, 1, 1, 2, 3, 5, 9, 18, 36, 58, 76, 87, 93, 96, 98, 100], [2, 2, 3, 13, 13, 14, 26, 25, 25, 38, 38, 37, 51, 50, 48, 63, 62, 60, 76, 75, 72, 89, 88, 84, 100, 99, 95], 0.02, 0.05, 0.85) },
  memory: { label: "Faded Memory", look: look([14, 20, 25, 30, 34, 39, 43, 47, 52, 56, 61, 66, 71, 76, 82, 88, 94], [16, 10, 12, 27, 20, 20, 40, 31, 28, 52, 43, 37, 64, 55, 46, 76, 67, 56, 87, 79, 67, 95, 90, 80, 100, 98, 91], 0.006, 0.018, 0.6) },
};
/** A clip nobody has measured yet counts as an ordinary one. */
const ORDINARY: LookNumbers = look([1, 6, 11, 16, 21, 26, 31, 36, 42, 48, 54, 60, 67, 74, 82, 91, 99], Array(27).fill(0), 0.012, 0.03, 0.5);

const between = (at: number, xs: readonly number[], ys: readonly number[]) => {
  let i = 1; while (i < xs.length - 1 && xs[i] < at) i++;
  return mix(ys[i - 1], ys[i], clamp((at - xs[i - 1]) / Math.max(1e-6, xs[i] - xs[i - 1]), 0, 1));
};
/** What every brightness of the clip becomes: 17 points, close together in the dark. */
export function lookCurve(clip: LookNumbers, goal: LookNumbers, far: number): number[] {
  const from = clip.tone.map((v, i) => v + i * 1e-4), to = goal.tone.map((v, i) => mix(i / (TONES - 1), v, far)), cap = clamp(0.045 / (clip.fine + 0.004), 1.6, 3.4), out = [0];
  for (let i = 1; i < TONES; i++) out.push(out[i - 1] + Math.min(cap, (to[i] - to[i - 1]) / Math.max(1e-4, from[i] - from[i - 1])) * (from[i] - from[i - 1]));
  // Held at the middle; a flat clip keeps its place in the light instead of sliding to one end.
  const off = to[8] - out[8], xs = [0, ...from, 1.01], ys = [Math.max(0, out[0] + off - from[0]), ...out.map((v) => v + off), Math.max(1, out[TONES - 1] + off)];
  return Array.from({ length: TONES }, (_, i) => clamp(between((i / (TONES - 1)) ** 2, xs, ys), 0, 1));
}

/** The same numbers in rows: looking them up by name for every point would take far longer than the drawing. */
const rows = new WeakMap<HyperUniforms, { readonly tone: Float64Array; readonly color: Float64Array }>();
function rowsOf(u: HyperUniforms) {
  let known = rows.get(u);
  if (!known) rows.set(u, known = { tone: Float64Array.from({ length: TONES }, (_, i) => u[`t${i}`]), color: Float64Array.from({ length: COLORS * 3 }, (_, i) => u[`${"rgb"[i % 3]}${Math.floor(i / 3)}`]) });
  return known;
}
const curveAt = (l: number, tone: Float64Array) => { const at = Math.sqrt(clamp(l, 0, 1)) * 16, i = Math.min(15, Math.floor(at)); return mix(tone[i], tone[i + 1], at - i); };
const colorAt = (t: number, color: Float64Array): Pixel => { const at = clamp(t, 0, 1) * 8, i = Math.min(7, Math.floor(at)), k = at - i, o = i * 3; return [mix(color[o], color[o + 3], k), mix(color[o + 1], color[o + 4], k), mix(color[o + 2], color[o + 5], k)]; };
const list = (name: string, count: number) => Array.from({ length: count }, (_, i) => `u_${name}${i}`).join(", ");
const CALM = 14, GLOW = 24;

export const LOOK_MATCH: HyperParts = {
  label: "Match a Look",
  description: "Gives the clip the light, colors and texture of a look, or of a picture or video of yours",
  params: [
    strength(), choice("look", "Look", [...Object.entries(MATCH_LOOKS).map(([id, { label }]) => [id, label] as const), ["own", "Learned from yours"]]), num("light", "Light", 0, 100, 1, 65, "%"), num("color", "Color", 0, 150, 1, 100, "%"), num("texture", "Fine drawing", 0, 200, 1, 100, "%"), num("glow", "Glow", 0, 100, 1, 45, "%"),
    ...advanced(num("depth", "Depth", 0, 100, 1, 40, "%"), num("calm", "Smooth the noise", 0, 100, 1, 50, "%")),
  ],
  uniforms: (p: ResolvedProParams, amount) => {
    const goal = (p.look === "own" ? lookFromText(p.lookNumbers) : null) ?? MATCH_LOOKS[String(p.look)]?.look ?? MATCH_LOOKS.furnace.look, clip = lookFromText(p.clipLook) ?? ORDINARY;
    const quiet = Math.min(1, 0.02 / (clip.fine + 0.004)), more = (a: number, b: number) => (clamp((a + 1e-3) / (b + 1e-3), 0.6, 2.4) - 1) * 0.7 * quiet;
    return {
      amount, ...Object.fromEntries(lookCurve(clip, goal, n(p, "light") / 100).map((v, i) => [`t${i}`, v])), ...Object.fromEntries(goal.ramp.flatMap(([r, g, b], i) => [[`r${i}`, r], [`g${i}`, g], [`b${i}`, b]])),
      color: clamp(goal.color * (n(p, "color") / 100), 0, 1), fine: Math.max(0, (0.6 + more(goal.fine, clip.fine)) * (n(p, "texture") / 100)), depth: Math.max(0, (0.35 + more(goal.coarse, clip.coarse)) * (n(p, "depth") / 100)), glow: n(p, "glow") / 100,
      calm: (n(p, "calm") / 50) * (0.008 + clip.fine * 1.2),
    };
  },
  shade: (x, y, own, fetch, _w, h, u) => {
    const { tone, color } = rowsOf(u), l = luma(own), s = h / 540;
    let calm = l;
    if (u.calm > 0) {
      let sum = l, all = 1;
      for (let i = 0; i < CALM; i++) { const at = Math.sqrt((i + 0.5) / CALM), t = i * GOLDEN, v = luma(fetch(x + Math.cos(t) * at * 6 * s, y + Math.sin(t) * at * 6 * s)), k = Math.exp(-at * at - 0.5 * ((v - l) / u.calm) ** 2); sum += v * k; all += k; }
      calm = sum / all;
    }
    const soft = curveAt(calm, tone); let t = soft;
    // What the smoothing took away comes back as drawing, as much of it as the look has.
    t += (curveAt(l, tone) - t) * u.fine;
    if (u.depth > 0) t += (soft - curveAt(disc(fetch, x, y, h * 0.11, 0, h * 0.03)[0], tone)) * u.depth;
    t = clamp(t, 0, 1);
    const c = colorAt(t, color), k = (t + 0.03) / (l + 0.03), out = [0, 1, 2].map((i) => mix(clamp(own[i] * k, 0, 1), c[i], u.color)) as Pixel;
    if (u.glow > 0) {
      let near = 0;
      for (let i = 0; i < GLOW; i++) { const at = Math.sqrt((i + 0.5) / GLOW), a = i * GOLDEN; near += Math.max(0, curveAt(luma(fetch(x + Math.cos(a) * at * 52 * s, y + Math.sin(a) * at * 52 * s)), tone) - 0.62) * Math.exp(-2 * at * at); }
      const warm = colorAt(0.8, color), g = (near / (GLOW * 0.43)) * u.glow;
      for (let i = 0; i < 3; i++) out[i] = 1 - (1 - out[i]) * Math.exp(-g * mix(own[i], warm[i], u.color) * 1.6);
    }
    return [mix(own[0], out[0], u.amount), mix(own[1], out[1], u.amount), mix(own[2], out[2], u.amount)];
  },
  functions: `
float curveAt(float l) { float c[17] = float[17](${list("t", TONES)}); float at = sqrt(clamp(l, 0.0, 1.0)) * 16.0; int i = min(15, int(floor(at))); return mix(c[i], c[i + 1], at - float(i)); }
vec3 colorAt(float t) {
  vec3 c[9] = vec3[9](${Array.from({ length: COLORS }, (_, i) => `vec3(u_r${i}, u_g${i}, u_b${i})`).join(", ")});
  float at = clamp(t, 0.0, 1.0) * 8.0; int i = min(7, int(floor(at))); return mix(c[i], c[i + 1], at - float(i));
}`,
  body: `
  float l = lum(own), s = h / 540.0, calm = l;
  if (u_calm > 0.0) {
    float sum = l, all = 1.0;
    for (int i = 0; i < ${CALM}; i++) { float at = sqrt((float(i) + 0.5) / ${CALM}.0), t = float(i) * 2.399963229728653, v = lumAt(p + vec2(cos(t), sin(t)) * at * 6.0 * s), k = exp(-at * at - 0.5 * (v - l) / u_calm * (v - l) / u_calm); sum += v * k; all += k; }
    calm = sum / all;
  }
  float soft = curveAt(calm), t = soft + (curveAt(l) - soft) * u_fine;
  if (u_depth > 0.0) t += (soft - curveAt(discSoft(p, h * 0.11, 0.0, h * 0.03).x)) * u_depth;
  t = clamp(t, 0.0, 1.0);
  vec3 o = mix(clamp(own * (t + 0.03) / (l + 0.03), 0.0, 1.0), colorAt(t), u_color);
  if (u_glow > 0.0) {
    float near = 0.0;
    for (int i = 0; i < ${GLOW}; i++) { float at = sqrt((float(i) + 0.5) / ${GLOW}.0), a = float(i) * 2.399963229728653; near += max(0.0, curveAt(lumAt(p + vec2(cos(a), sin(a)) * at * 52.0 * s)) - 0.62) * exp(-2.0 * at * at); }
    o = 1.0 - (1.0 - o) * exp(-near / ${(GLOW * 0.43).toFixed(4)} * u_glow * mix(own, colorAt(0.8), u_color) * 1.6);
  }
  return mix(own, o, u_amount);`,
};
