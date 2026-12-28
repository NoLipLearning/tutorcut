/** The shot as a drawing, and the two that repair: less noise, smoother skin. */
import { advanced, choice, clamp, fract, GOLDEN, luma, mix, n, noise, num, seedOf, seeded, smooth, softPx, strength, type Fetch, type HyperParts, type Pixel } from "./hyper-parts";

const lay = (a: readonly number[], b: readonly number[], t: number): Pixel => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
/** How strong an outline is here. */
const outline = (fetch: Fetch, x: number, y: number, e: number) => {
  const at = (dx: number, dy: number) => luma(softPx(fetch, x + dx * e, y + dy * e, e * 0.6));
  return Math.hypot(at(1, 0) - at(-1, 0), at(0, 1) - at(0, -1));
};
export const LOOK_DRAWN: HyperParts = {
  label: "Drawn Look",
  description: "Turns the shot into a comic, a pencil drawing, a painting or an ink drawing",
  params: [
    strength(), choice("kind", "Kind", [["comic", "Comic"], ["pencil", "Pencil"], ["paint", "Painting"], ["ink", "Ink"]]), num("line", "Line strength", 0, 100, 1, 60, "%"), num("size", "Size", 20, 400, 1, 100, "%"), num("color", "Keep the colors", 0, 100, 1, 100, "%"),
    ...advanced(num("levels", "Shades", 2, 12, 1, 5), num("rate", "Redrawn per second", 0, 24, 1, 0), ...seeded),
  ],
  uniforms: (p, amount) => ({ amount, kind: Math.max(0, ["comic", "pencil", "paint", "ink"].indexOf(String(p.kind))), line: n(p, "line") / 100, size: n(p, "size") / 100, color: n(p, "color") / 100, levels: Math.max(2, Math.round(n(p, "levels"))), step: Math.floor(Math.max(0, n(p, "time")) * n(p, "rate") + 1e-4) % 65536, seed: seedOf(p) }),
  shade: (x, y, own, fetch, _w, h, u) => {
    const unit = (h / 1080) * u.size; let c: Pixel;
    if (u.kind === 2) {
      // Of four corners around the point, the calmest one gives the color: flat dabs with hard edges.
      const r = Math.max(1, unit * 9), sum: Pixel = [0, 0, 0]; let all = 0;
      for (let q = 0; q < 4; q++) {
        const sx = q % 2 === 0 ? -1 : 1, sy = q < 2 ? -1 : 1, mean: Pixel = [0, 0, 0]; let sq = 0;
        for (let i = 0; i < 16; i++) { const got = fetch(x + (sx * (i % 4) * r) / 3, y + (sy * Math.floor(i / 4) * r) / 3), l = luma(got); mean[0] += got[0] / 16; mean[1] += got[1] / 16; mean[2] += got[2] / 16; sq += (l * l) / 16; }
        const m = luma(mean), k = (1 / (1 + Math.max(0, sq - m * m) * 900)) ** 6 + 1e-6;
        sum[0] += mean[0] * k; sum[1] += mean[1] * k; sum[2] += mean[2] * k; all += k;
      }
      const l = luma(sum) / all, cloth = (noise(x / unit / 5, y / unit / 26, u.seed + u.step) + noise(x / unit / 26, y / unit / 5, u.seed + u.step + 1) - 1) * 0.07 * (0.3 + u.line);
      c = [0, 1, 2].map((k) => { const v = sum[k] / all; return mix(l, l + (v - l) * 1.25, u.color) + cloth; }) as Pixel;
    } else {
      const wob = u.step > 0 || u.kind === 1 ? (noise(x / unit / 30, y / unit / 30, u.seed + u.step) - 0.5) * 2.4 * unit : 0, smoothed = softPx(fetch, x + wob, y + wob, Math.max(1, unit * 2.2)), l = luma(smoothed), edge = smooth(0.24 - u.line * 0.2, 0.34 - u.line * 0.16, outline(fetch, x + wob, y + wob, Math.max(0.8, unit * 1.7))) * Math.min(1, u.line * 3);
      if (u.kind === 0) {
        const ramp = l * u.levels, step = Math.floor(ramp), flat = (step + smooth(0.42, 0.58, ramp - step)) / u.levels, dot = Math.max(3, unit * 9), a = (x + y) / dot / 1.4142, b = (x - y) / dot / 1.4142, d = Math.hypot(fract(a) - 0.5, fract(b) - 0.5), shade = (1 - smooth(0.02, 0.09, d - 0.62 * clamp(0.62 - l, 0, 0.6))) * smooth(0.6, 0.4, l) * 0.5;
        c = [0, 1, 2].map((k) => { const v = clamp(mix(flat, (smoothed[k] / Math.max(l, 0.02)) * flat, 1), 0, 1.4), rich = flat + (v - flat) * 1.35; return mix(flat, rich, u.color) * 1.08 * (1 - shade) * (1 - edge); }) as Pixel;
      } else if (u.kind === 1) {
        const s = Math.max(2.5, unit * 5), paper = 0.965 - 0.07 * noise(x / unit / 2.5, y / unit / 2.5, u.seed + 7), hatch = (px: number, py: number, below: number) => { const v = fract((px + (noise(px / s / 9, py / s / 9, u.seed + 8 + u.step) - 0.5) * s * 1.4) / s); return (1 - smooth(0.1, 0.34, Math.abs(v - 0.5))) * smooth(below, below - 0.22, l); };
        const ink = Math.min(1, hatch(x * 0.7071 + y * 0.7071, y, 0.72) * 0.4 + hatch(x * 0.7071 - y * 0.7071, x, 0.46) * 0.42 + hatch(y, x, 0.26) * 0.4 + edge * 0.9) * (0.72 + 0.4 * noise(x / unit / 3, y / unit / 3, u.seed + 9));
        c = [0, 1, 2].map((k) => paper * mix(1, 0.35 + 0.75 * clamp(smoothed[k] + 0.12, 0, 1), u.color * 0.8) * (1 - ink * 0.85)) as Pixel;
      } else {
        const v = smooth(0.4, 0.5, l + (noise(x / unit / 14, y / unit / 14, u.seed + u.step) - 0.5) * 0.12) * (1 - edge), rich = [0, 1, 2].map((k) => clamp(l + (smoothed[k] - l) * 1.4, 0, 1) * 0.35 + 0.65);
        c = [0, 1, 2].map((k) => v * mix(0.97, rich[k], u.color * 0.9) + 0.03) as Pixel;
      }
    }
    return lay(own, c, u.amount);
  },
  functions: `
float drawnLum(vec2 p, float e) { return lum(softPx(p, e * 0.6)); }
float outlineAt(vec2 p, float e) { return length(vec2(drawnLum(p + vec2(e, 0.0), e) - drawnLum(p - vec2(e, 0.0), e), drawnLum(p + vec2(0.0, e), e) - drawnLum(p - vec2(0.0, e), e))); }
float hatchAt(vec2 q, float s, float below, float l) { float v = fract((q.x + (noise(q / s / 9.0, u_seed + 8.0 + u_step) - 0.5) * s * 1.4) / s); return (1.0 - smoothT(0.1, 0.34, abs(v - 0.5))) * (1.0 - smoothT(below - 0.22, below, l)); }`,
  body: `
  float unit = h / 1080.0 * u_size; vec3 c;
  if (u_kind > 1.5 && u_kind < 2.5) {
    float r = max(1.0, unit * 9.0), all = 0.0; vec3 sum = vec3(0.0);
    for (int q = 0; q < 4; q++) {
      vec2 way = vec2(q % 2 == 0 ? -1.0 : 1.0, q < 2 ? -1.0 : 1.0); vec3 mean = vec3(0.0); float sq = 0.0;
      for (int i = 0; i < 16; i++) { vec3 got = px(p + way * vec2(float(i % 4), float(i / 4)) * r / 3.0); float l = lum(got); mean += got / 16.0; sq += l * l / 16.0; }
      float m = lum(mean), k = pow(1.0 / (1.0 + max(0.0, sq - m * m) * 900.0), 6.0) + 1e-6; sum += mean * k; all += k;
    }
    sum /= all; float l = lum(sum), cloth = (noise(p / unit / vec2(5.0, 26.0), u_seed + u_step) + noise(p / unit / vec2(26.0, 5.0), u_seed + u_step + 1.0) - 1.0) * 0.07 * (0.3 + u_line);
    c = mix(vec3(l), l + (sum - l) * 1.25, u_color) + cloth;
  } else {
    float wob = u_step > 0.0 || u_kind > 0.5 && u_kind < 1.5 ? (noise(p / unit / 30.0, u_seed + u_step) - 0.5) * 2.4 * unit : 0.0;
    vec3 s = softPx(p + wob, max(1.0, unit * 2.2)); float l = lum(s), edge = smoothT(0.24 - u_line * 0.2, 0.34 - u_line * 0.16, outlineAt(p + wob, max(0.8, unit * 1.7))) * min(1.0, u_line * 3.0);
    if (u_kind < 0.5) {
      float ramp = l * u_levels, flat_ = (floor(ramp) + smoothT(0.42, 0.58, fract(ramp))) / u_levels, dot_ = max(3.0, unit * 9.0), d = length(fract(vec2(p.x + p.y, p.x - p.y) / dot_ / 1.4142) - 0.5), shade_ = (1.0 - smoothT(0.02, 0.09, d - 0.62 * clamp(0.62 - l, 0.0, 0.6))) * (1.0 - smoothT(0.4, 0.6, l)) * 0.5;
      vec3 v = clamp(s / max(l, 0.02) * flat_, 0.0, 1.4);
      c = mix(vec3(flat_), flat_ + (v - flat_) * 1.35, u_color) * 1.08 * (1.0 - shade_) * (1.0 - edge);
    } else if (u_kind < 1.5) {
      float g = max(2.5, unit * 5.0), paper = 0.965 - 0.07 * noise(p / unit / 2.5, u_seed + 7.0);
      float ink = min(1.0, hatchAt(vec2((p.x + p.y) * 0.7071, p.y), g, 0.72, l) * 0.4 + hatchAt(vec2((p.x - p.y) * 0.7071, p.x), g, 0.46, l) * 0.42 + hatchAt(p.yx, g, 0.26, l) * 0.4 + edge * 0.9) * (0.72 + 0.4 * noise(p / unit / 3.0, u_seed + 9.0));
      c = paper * mix(vec3(1.0), 0.35 + 0.75 * clamp(s + 0.12, 0.0, 1.0), u_color * 0.8) * (1.0 - ink * 0.85);
    } else {
      float v = smoothT(0.4, 0.5, l + (noise(p / unit / 14.0, u_seed + u_step) - 0.5) * 0.12) * (1.0 - edge);
      c = v * mix(vec3(0.97), clamp(l + (s - l) * 1.4, 0.0, 1.0) * 0.35 + 0.65, u_color * 0.9) + 0.03;
    }
  }
  return mix(own, c, u_amount);`,
};

/** The average of what looks alike around a point. Each neighbor is compared softened, so noise does not decide. */
const alike = (fetch: Fetch, x: number, y: number, r: number, near: number, count: number): Pixel => {
  const here = softPx(fetch, x, y, 1), own = fetch(x, y), sum: Pixel = [own[0], own[1], own[2]]; let all = 1;
  for (let i = 0; i < count; i++) {
    const at = Math.sqrt((i + 0.5) / count) * r, t = i * GOLDEN, sx = x + Math.cos(t) * at, sy = y + Math.sin(t) * at, soft = softPx(fetch, sx, sy, 1), got = fetch(sx, sy), d = (soft[0] - here[0]) ** 2 + (soft[1] - here[1]) ** 2 + (soft[2] - here[2]) ** 2, k = Math.exp(-d / (near * near));
    for (let m = 0; m < 3; m++) sum[m] += got[m] * k;
    all += k;
  }
  return [sum[0] / all, sum[1] / all, sum[2] / all];
};
const ALIKE = `
vec3 alike(vec2 p, float r, float near, int count) {
  vec3 here = softPx(p, 1.0), sum = px(p); float all = 1.0;
  for (int i = 0; i < 48; i++) {
    if (i >= count) break;
    float at = sqrt((float(i) + 0.5) / float(count)) * r, t = float(i) * 2.399963229728653; vec2 s = p + vec2(cos(t), sin(t)) * at; vec3 e = softPx(s, 1.0) - here; float k = exp(-dot(e, e) / (near * near));
    sum += px(s) * k; all += k;
  }
  return sum / all;
}`;
export const LOOK_CLEAN: HyperParts = {
  label: "Clean Up Video",
  description: "Takes the noise out of dark or cheap footage and keeps the edges sharp",
  params: [strength(70), num("near", "How much noise", 1, 100, 1, 35, "%"), num("color", "Color noise", 0, 100, 1, 80, "%"), num("sharp", "Bring back detail", 0, 100, 1, 20, "%"), ...advanced(num("size", "Size", 1, 30, 0.5, 6, "px"))],
  uniforms: (p, amount) => ({ amount, near: 0.015 + (n(p, "near") / 100) * 0.28, color: n(p, "color") / 100, sharp: n(p, "sharp") / 100, size: Math.max(1, n(p, "size")) }),
  shade: (x, y, own, fetch, _w, _h, u) => {
    const c = alike(fetch, x, y, u.size, u.near, 48), l = luma(c), was = luma(own), light = mix(was, l, u.amount) + (l - luma(softPx(fetch, x, y, u.size * 0.5))) * u.sharp * u.amount * 1.2;
    return [0, 1, 2].map((k) => light + mix(own[k] - was, c[k] - l, Math.min(1, u.color * u.amount * 1.4))) as Pixel;
  },
  functions: ALIKE,
  body: `
  vec3 c = alike(p, u_size, u_near, 48); float l = lum(c), was = lum(own), light = mix(was, l, u_amount) + (l - lum(softPx(p, u_size * 0.5))) * u_sharp * u_amount * 1.2;
  return light + mix(own - was, c - l, min(1.0, u_color * u_amount * 1.4));`,
};

/** How much a color looks like skin, light or dark: red over green over blue in the proportions skin has. */
const skinOf = (c: readonly number[], range: number) => {
  const top = Math.max(c[0], 0.02), a = ((c[0] - c[1]) / top - 0.27) / (0.2 * range), b = ((c[1] - c[2]) / top - 0.15) / (0.19 * range);
  return (1 - smooth(0.75, 1.35, Math.hypot(a, b))) * smooth(0.06, 0.16, luma(c));
};
export const LOOK_SKIN: HyperParts = {
  label: "Smooth Skin",
  description: "Softens skin and leaves eyes, hair and clothes sharp",
  params: [strength(60), num("size", "Softness", 2, 60, 0.5, 14, "px"), num("texture", "Keep the texture", 0, 100, 1, 35, "%"), num("range", "What counts as skin", 30, 200, 1, 100, "%"), num("light", "Brighten the skin", 0, 100, 1, 0, "%")],
  uniforms: (p, amount) => ({ amount, size: n(p, "size"), texture: n(p, "texture") / 100, range: n(p, "range") / 100, light: n(p, "light") / 100 }),
  shade: (x, y, own, fetch, _w, _h, u) => {
    const skin = skinOf(softPx(fetch, x, y, Math.max(1, u.size * 0.35)), u.range) * u.amount;
    if (skin <= 0) return [own[0], own[1], own[2]];
    const c = alike(fetch, x, y, u.size, 0.13, 48), fine = softPx(fetch, x, y, Math.max(1, u.size * 0.12));
    return [0, 1, 2].map((k) => { const v = c[k] + (own[k] - fine[k]) * u.texture; return mix(own[k], v + (1 - v) * v * u.light * 0.5, skin); }) as Pixel;
  },
  functions: `${ALIKE}
float skinOf(vec3 c, float range) {
  float top = max(c.r, 0.02); vec2 a = vec2(((c.r - c.g) / top - 0.27) / (0.2 * range), ((c.g - c.b) / top - 0.15) / (0.19 * range));
  return (1.0 - smoothT(0.75, 1.35, length(a))) * smoothT(0.06, 0.16, lum(c));
}`,
  body: `
  float skin = skinOf(softPx(p, max(1.0, u_size * 0.35)), u_range) * u_amount;
  if (skin <= 0.0) return own;
  vec3 v = alike(p, u_size, 0.13, 48) + (own - softPx(p, max(1.0, u_size * 0.12))) * u_texture;
  return mix(own, v + (1.0 - v) * v * u_light * 0.5, skin);`,
};
