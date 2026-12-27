/**
 * The graphics card version of the "Hyperjumper Style" effects: the same sums as SHADE in hyper-effects.ts, in the same
 * order. Every uniform comes from hyperEffectUniforms. Alpha is left alone, except by the cut-out.
 */
import { HYPER_EFFECT_SPECS, HYPER_EFFECT_TYPES, hyperEffectUniforms, type HyperEffectType } from "./hyper-effects";
import { PRELUDE } from "./pro-effect-prelude";

const HELPERS = `
#define TAU 6.283185307179586
float hashU(int a, int b, int c) {
  uint h = uint(a) * 374761393u + uint(b) * 668265263u;
  h += uint(c) * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h ^= (h >> 16u);
  return float(h) / 4294967296.0;
}
float hashF(float a, float b, int c) { return hashU(int(a), int(b), c); }
float smoothT(float a, float b, float v) { float t = clamp((v - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 px(vec2 p) { return fetchCont(p).rgb; }
float lumAt(vec2 p) { return lum(px(p)); }
float noise(vec2 p, float salt) {
  vec2 i = floor(p), u = p - i, f = u * u * (3.0 - 2.0 * u);
  int x = int(i.x), y = int(i.y), s = int(salt);
  return mix(mix(hashU(x, y, s), hashU(x + 1, y, s), f.x), mix(hashU(x, y + 1, s), hashU(x + 1, y + 1, s), f.x), f.y);
}
vec3 lightOf(vec3 c, float level) {
  return smoothT(level, level + 0.3, lum(c)) * mix(c / max(max(c.r, c.g), max(c.b, 0.001)), vec3(1.0), 0.12);
}
float softLum(vec2 p, float r) {
  return (lumAt(p) * 2.0 + lumAt(p + vec2(r, 0.0)) + lumAt(p - vec2(r, 0.0)) + lumAt(p + vec2(0.0, r)) + lumAt(p - vec2(0.0, r))) / 6.0;
}
`;

const BODY: Record<HyperEffectType, string> = {
  "hyper-melt": `
  float s = h * 0.2, f = u_flow;
  vec2 q = p / s;
  float wx = noise(q + vec2(f * 0.31, -f * 0.23), u_seed) + 0.5 * noise(q * 2.3 + vec2(-f * 0.4, 0.0), u_seed + 1.0) - 0.75;
  float wy = noise(q + vec2(-f * 0.27, f * 0.35), u_seed + 2.0) + 0.5 * noise(q * 2.3 + vec2(0.0, f * 0.45), u_seed + 3.0) - 0.75;
  q = p + vec2(wx, wy) * u_warp * u_amount * 1.6;
  float l = softLum(q, h * 0.007), phase = l * u_bands - u_slide, v = 0.3 + 0.8 * sqrt(clamp(l, 0.0, 1.0));
  vec3 col = clamp(vec3(u_pa0, u_pa1, u_pa2) + vec3(u_pb0, u_pb1, u_pb2) * cos(TAU * (phase + vec3(u_pd0, u_pd1, u_pd2))), 0.0, 1.0);
  vec3 o = mix(u_warp > 0.0 ? px(q) : own, clamp(col * v, 0.0, 1.0), u_amount);
  float ink = mix(l, 0.5 + 0.5 * sin(TAU * phase), 0.3) > u_level ? 1.0 : 0.0;
  return mix(o, vec3(ink), u_ink * u_amount);`,
  "hyper-burn": `
  float l = clamp((lum(own) - 0.42) * u_contrast + 0.42, 0.0, 1.0);
  vec3 a = vec3(u_a0, u_a1, u_a2), b = vec3(u_b0, u_b1, u_b2), d;
  if (l < 0.5) { d = mix(a * 0.25, b, smoothT(0.0, 0.5, l) * 0.999); d = mix(d, a, 1.0 - abs(l - 0.25) * 4.0); }
  else d = mix(b, vec3(1.0), smoothT(0.62, 0.95, l));
  return mix(own, d, u_amount);`,
  "hyper-one-color": `
  float g = 0.0;
  if (u_glow > 0.0) for (int i = 0; i < 32; i++) {
    float r = h * 0.09 * sqrt((float(i) + 0.5) / 32.0), t = float(i) * 2.399963229728653;
    g += max(0.0, lumAt(p + r * vec2(cos(t), sin(t))) - 0.55);
  }
  float l = clamp((lum(own) - 0.45) * u_contrast + 0.45, 0.0, 1.0), glow = g / 32.0 * u_glow * 2.6, top = smoothT(0.7, 1.0, l) * 0.85;
  vec3 c = vec3(u_c0, u_c1, u_c2);
  return mix(own, clamp(mix(c * l * 1.15, vec3(1.0), top) + c * glow, 0.0, 1.0), u_amount);`,
  "hyper-blocks": `
  float s = max(2.0, floor(u_size * h)), row = floor(p.y / s), wide = 1.0 + floor(hashF(u_seed + row, u_step, 11) * 5.0);
  float col = floor((p.x + hashF(u_seed + row, u_step, 12) * s * 5.0) / (s * wide)), id = u_seed + row * 131.0 + col, pick = hashF(id, u_step, 13);
  if (pick >= u_amount * 0.75) return own;
  float kind = floor(hashF(id, u_step, 14) * 7.0);
  if (kind >= 5.0) return px(vec2(mod(p.x + w * (0.2 + 0.6 * pick), w), p.y));
  return kind == 0.0 ? vec3(1.0, 0.0, 0.0) : kind == 1.0 ? vec3(0.0, 1.0, 0.0) : kind == 2.0 ? vec3(0.0, 0.0, 1.0) : kind == 3.0 ? vec3(1.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.6);`,
  "hyper-tv": `
  vec2 d = ((p + 0.5) / u_resolution - 0.5) * 2.0;
  float r2 = dot(d, d);
  d *= 1.0 + u_curve * 0.16 * r2;
  vec2 q = (d / 2.0 + 0.5) * u_resolution - 0.5;
  float s = u_split * (0.3 + r2), inside = 1.0 - smoothT(0.985, 1.005, max(abs(d.x), abs(d.y)));
  float wobble = (noise(vec2(q.y / (h * 0.03), u_frame), u_seed) - 0.5) * u_noise * h * 0.006;
  vec3 c = vec3(px(vec2(q.x + s + wobble, q.y)).r, px(vec2(q.x + wobble, q.y)).g, px(vec2(q.x - s + wobble, q.y)).b);
  float pitch = h / 270.0, a = 0.5 + 0.5 * sin(TAU * q.y / pitch), b = 0.5 + 0.5 * sin(TAU * (q.y * 1.035 + q.x * 0.012 + u_frame * 0.7) / pitch);
  float gain = (1.0 - u_lines * 0.55 * a * (0.6 + 0.4 * b) + u_lines * 0.18) * u_gain * (1.0 - u_curve * 0.35 * smoothT(0.6, 2.0, r2));
  float add = (hashF(floor(p.x / 2.0) + u_seed, floor(p.y / 2.0), int(u_frame)) - 0.5) * u_noise * 0.6;
  for (int i = 0; i < 3; i++) {
    float k = u_seed + float(i), slot = floor(u_frame / 2.0), at = hashF(k, slot, 21) * w;
    if (hashF(k, slot, 22) < u_noise * 1.2 && abs(p.x - at) < max(0.6, w * 0.0006)) add += 0.45 * noise(vec2(p.y / (h * 0.2), float(i)), u_frame);
  }
  return clamp(c * gain * inside + add * inside, 0.0, 1.0);`,
  "hyper-drift": `
  float row = floor(p.y / u_line), slow = noise(vec2(row * 0.09, u_step * 7.3), u_seed) * 2.0 - 1.0, quick = hashF(u_seed + row, u_step, 31) * 2.0 - 1.0;
  return px(vec2(mod(p.x + (slow * abs(slow) * 1.5 + quick * 0.22) * u_shift, w), p.y));`,
  "hyper-lens": `
  vec2 c = vec2(u_cx, u_cy) * (u_resolution - 1.0), d = p - c;
  float R = u_radius * min(w, h) / 2.0, r = length(d);
  if (r >= R || r == 0.0) return own;
  return px(c + d * (R * pow(r / R, u_e) / r));`,
  "hyper-light-burst": `
  vec2 c = vec2(u_cx, u_cy) * (u_resolution - 1.0), d = p - c;
  float far = length(d) / h, a = u_amount;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 24; i++) sum += max(px(c + d * (1.0 - u_stretch * a * 0.92 * (float(i) + 0.5) / 24.0)), own * 0.4) / 24.0;
  float light = clamp(a * a * a * 2.2 - far * (1.9 - 1.9 * a), 0.0, 1.0) + a * a * a * a;
  return clamp(mix(own, sum * (1.0 + a * 1.8), smoothT(0.0, 0.25, a)) + light, 0.0, 1.0);`,
  "hyper-stretch": `
  vec2 c = vec2(u_cx, u_cy) * (u_resolution - 1.0), q = (p - c) / h;
  float turn = u_bend * smoothT(u_edge * 0.5, 1.1, length(q)), co = cos(turn), si = sin(turn);
  q = vec2(q.x * co - q.y * si, q.x * si + q.y * co);
  float a = q.x * u_dx + q.y * u_dy, b = -q.x * u_dy + q.y * u_dx, e = u_edge * 0.5;
  float held = abs(a) > e ? sign(a) * (e + (abs(a) - e) * (1.0 - 0.985 * u_amount)) : a;
  vec3 o = px(c + vec2(held * u_dx - b * u_dy, held * u_dy + b * u_dx) * h);
  float l = lum(o);
  vec3 hot = clamp(0.5 + 0.55 * cos(TAU * (l * u_bands + u_hue + vec3(0.5, 0.17, 0.83))), 0.0, 1.0) * (0.3 + 0.8 * l);
  return mix(o, hot, u_color * u_amount);`,
  "hyper-relief": `
  float r = h / 360.0;
  vec2 g = vec2(softLum(p + vec2(r, 0.0), r) - softLum(p - vec2(r, 0.0), r), softLum(p + vec2(0.0, r), r) - softLum(p - vec2(0.0, r), r));
  vec2 n = -g * u_depth;
  float light = (n.x * -0.45 + n.y * -0.6 + 0.66) / sqrt(dot(n, n) + 1.0), spec = pow(clamp(light, 0.0, 1.0), 12.0) * 0.35;
  float ragged = noise(p / (h * 0.008), u_seed) * 0.6 + 0.7, cut = 1.0 - smoothT(0.1, 0.22, length(g) * ragged * u_edge * 2.2);
  return mix(own, vec3(clamp((0.18 + 0.72 * light + spec) * cut, 0.0, 1.0)), u_amount);`,
  "hyper-band": `
  float lit = smoothT(u_level - 0.03, u_level + 0.03, softLum(p, h * 0.004)), figure = u_invert > 0.5 ? 1.0 - lit : lit;
  vec3 c = abs((p.y + 0.5) / h - 0.5) > u_half ? vec3(0.0) : mix(vec3(u_c0, u_c1, u_c2), vec3(1.0), figure);
  return mix(own, c, u_amount);`,
  "hyper-fractal": `
  vec2 q = vec2(((p.x + 0.5) / w - 0.5) * (w / h), (p.y + 0.5) / h - 0.5);
  for (int i = 0; i < 6; i++) {
    if (float(i) >= u_copies) break;
    q = abs(q) - vec2(0.23, 0.17);
    q = vec2(q.x * u_ca - q.y * u_sa, q.x * u_sa + q.y * u_ca) * 1.45;
  }
  q = vec2(q.x * h / w, q.y) + 0.5;
  vec3 c = px((1.0 - abs(fract(q * 0.5) * 2.0 - 1.0)) * (u_resolution - 1.0));
  return mix(own, mix(c, vec3(lum(c) > 0.45 ? 1.0 : 0.0), u_contrast), u_amount);`,
  "hyper-rays": `
  vec2 c = vec2(u_cx, u_cy) * (u_resolution - 1.0), d = p - c;
  float turn = (d.x == 0.0 && d.y == 0.0 ? 0.0 : atan(d.y, d.x)) / TAU + 0.5, sum = 0.0;
  float spoke = noise(vec2(turn * 90.0, u_step * 3.7), u_seed) * noise(vec2(turn * 23.0, u_step * 1.9), u_seed + 1.0);
  for (int i = 0; i < 28; i++) sum += smoothT(0.45, 0.8, lumAt(c + d * (1.0 - u_length * 0.9 * (float(i) + 0.5) / 28.0))) * (1.0 - float(i) / 28.0 * 0.7);
  float ray = clamp(sum / 28.0 * smoothT(0.12, 0.45, spoke) * 3.2, 0.0, 1.0) * u_amount;
  return clamp(own + (vec3(u_c0, u_c1, u_c2) + ray * ray * 0.5) * ray, 0.0, 1.0);`,
  "hyper-projector": `
  float halfH = h * u_size / 2.0;
  vec2 m = p + 0.5 - u_resolution / 2.0;
  float d = length(m / vec2(halfH * 1.28, halfH)), zoom = max(halfH * 2.56 / w, halfH * 2.0 / h);
  vec3 c = px(u_resolution / 2.0 + m / zoom - 0.5);
  float l = lum(c), wall = 0.02 + 0.05 * noise(p / (h * 0.01), u_seed) * noise(p / (h * 0.11), u_seed + 1.0), spill = exp(-max(0.0, d - 0.9) * 5.0) * 0.16;
  float lit = (1.0 - smoothT(0.9, 1.02, d)) * (1.05 - 0.45 * d * d), spot = 0.0;
  for (int i = 0; i < 10; i++) {
    float k = u_seed + float(i), r = h * (0.0015 + 0.006 * hashF(k, u_frame, 43));
    vec2 at = vec2(hashF(k, u_frame, 41) * w, hashF(k, u_frame, 42) * h);
    if (hashF(k, u_frame, 44) < u_dust) spot = max(spot, 1.0 - smoothT(r * 0.6, r, length(p - at)));
  }
  vec3 tint = mix(vec3(1.0), vec3(1.0, 0.8, 0.52), u_warmth), pic = mix(c, vec3(l), u_warmth * 0.75) * tint * u_gain;
  vec3 v = (pic * (1.0 - spot * 0.85) + 0.05 * tint) * lit + (wall + spill * u_gain * 0.6) * tint * (1.0 - lit * 0.8);
  return mix(own, clamp(v, 0.0, 1.0), u_amount);`,
  "hyper-invert": `
  return mix(own, 1.0 - own, u_amount);`,
  "hyper-holy-glow": `
  vec2 c = vec2(u_cx, u_cy) * (u_resolution - 1.0), d = p - c;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 40; i++) {
    float at = (float(i) + 0.5) / 40.0, r = h * (0.02 + 0.28 * u_size) * at, t = float(i) * 2.399963229728653;
    sum += lightOf(px(p + r * vec2(cos(t), sin(t))), u_level) * (1.0 - at) * 0.075 * (0.4 + u_size);
  }
  for (int i = 0; i < 32; i++) {
    float at = (float(i) + 0.5) / 32.0;
    sum += lightOf(px(c + d * (1.0 - 0.85 * at)), u_level) * (1.0 - at) * 0.07 * u_rays;
  }
  return clamp(1.0 - (1.0 - own) * exp(-sum * u_amount * 1.3), 0.0, 1.0);`,
  "hyper-cutout": `
  return own;`,
};

/** The uniform names of one effect are the keys its mapping returns for the default settings. */
export const HYPER_UNIFORMS = Object.fromEntries(HYPER_EFFECT_TYPES.map((type) => [type, Object.keys(
  hyperEffectUniforms(type, Object.fromEntries(HYPER_EFFECT_SPECS[type].params.map((param) => [param.key, param.default]))),
)])) as unknown as Record<HyperEffectType, readonly string[]>;

export const HYPER_GLSL = Object.fromEntries(HYPER_EFFECT_TYPES.map((type) => [type, `${PRELUDE}
${HELPERS}
${HYPER_UNIFORMS[type].map((name) => `uniform float u_${name};`).join("\n")}
vec3 shade(vec2 p, vec3 own, float w, float h) {${BODY[type]}
}
void main() {
  vec2 p = pxPos();
  vec4 own = fetchPx(p);
  fragColor = emit(shade(p, own.rgb, u_resolution.x, u_resolution.y), own.a${type === "hyper-cutout" ? " * (1.0 - u_amount)" : ""});
}
`])) as Record<HyperEffectType, string>;
