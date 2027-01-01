/**
 * The graphics card version of the "Hyperjumper Style" effects: the same sums as SHADE in hyper-effects.ts, in the same
 * order. Every uniform comes from hyperEffectUniforms. Alpha is left alone, except by the cut-out.
 */
import { HYPER_EFFECT_SPECS, HYPER_EFFECT_TYPES, hyperAddsLight, hyperEffectUniforms, hyperMovesAlpha, type HyperEffectType } from "./hyper-effects";
import { isLookEffectType, LOOK, LOOK_EFFECT_TYPES, type LookEffectType } from "./look-effects";
import { isLightLed, LIGHT_GLSL } from "./clip-light";
import { HYPER_LIGHT, HYPER_LIGHT_TYPES, type HyperLightType } from "./hyper-light-effects";
import { PRELUDE } from "./pro-effect-prelude";

export const HYPER_HELPERS = `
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
vec3 softPx(vec2 p, float r) { return (px(p) * 2.0 + px(p + vec2(r, 0.0)) + px(p - vec2(r, 0.0)) + px(p + vec2(0.0, r)) + px(p - vec2(0.0, r))) / 6.0; }
vec4 discSoft(vec2 p, float r, float turn, float soft) {
  float sum = 0.0, sq = 0.0; vec2 g = vec2(0.0);
  for (int i = 0; i < 32; i++) {
    float t = float(i) * 2.399963229728653 + turn; vec2 at = vec2(cos(t), sin(t)) * sqrt((float(i) + 0.5) / 32.0);
    vec2 q = p + at * r, a = vec2(cos(t), sin(t)) * soft, b = vec2(-a.y, a.x);
    float l = soft <= 0.0 ? lumAt(q) : (lumAt(q) * 2.0 + lumAt(q + a) + lumAt(q - a) + lumAt(q + b) + lumAt(q - b)) / 6.0;
    sum += l; g += l * at; sq += l * l;
  }
  sum /= 32.0;
  return vec4(sum, g / 8.0, sqrt(max(0.0, sq / 32.0 - sum * sum)));
}
vec4 disc(vec2 p, float r, float turn) { return discSoft(p, r, turn, 0.0); }
vec3 neon(float t) {
  t = fract(t);
  vec3 c = vec3(0.1, 0.0, 0.72);
  c = mix(c, vec3(0.0, 1.0, 1.0), smoothT(0.14, 0.22, t));
  c = mix(c, vec3(1.0), smoothT(0.38, 0.44, t));
  c = mix(c, vec3(1.0, 0.08, 0.9), smoothT(0.54, 0.62, t));
  c = mix(c, vec3(1.0, 1.0, 0.1), smoothT(0.8, 0.83, t));
  return mix(c, vec3(0.1, 0.0, 0.72), smoothT(0.88, 0.96, t));
}
/* Candy and acid: six flat colors a turn. */
vec3 flatColor(float acid, float k) {
  k = mod(k, 6.0);
  if (acid > 0.5) return k < 1.0 ? vec3(1.0, 0.92, 0.0) : k < 2.0 ? vec3(1.0, 0.5, 0.0) : k < 3.0 ? vec3(1.0, 1.0, 0.1) : k < 4.0 ? vec3(0.0, 0.95, 0.95) : k < 5.0 ? vec3(0.75, 1.0, 0.0) : vec3(1.0, 0.68, 0.0);
  return k < 1.0 ? vec3(1.0, 1.0, 0.0) : k < 2.0 ? vec3(0.0, 1.0, 1.0) : k < 3.0 ? vec3(1.0, 0.0, 0.9) : k < 4.0 ? vec3(1.0, 1.0, 0.0) : k < 5.0 ? vec3(1.0, 0.25, 0.75) : vec3(0.15, 0.85, 1.0);
}
/* How far inside a round dot a point is; one dot of its own size in every square of the grid. */
float dots(vec2 p, float salt) {
  vec2 i = floor(p);
  float r = 0.08 + 0.4 * hashF(i.x, i.y, int(salt)) * hashF(i.x, i.y, int(salt) + 1);
  vec2 c = mix(vec2(r), vec2(1.0 - r), vec2(hashF(i.x, i.y, int(salt) + 2), hashF(i.x, i.y, int(salt) + 3)));
  return r - length(p - i - c);
}
vec3 signal(float kind) {
  return kind < 1.0 ? vec3(1.0, 0.0, 0.0) : kind < 2.0 ? vec3(0.0, 1.0, 0.0) : kind < 3.0 ? vec3(0.0, 0.0, 1.0) : kind < 4.0 ? vec3(1.0, 1.0, 0.0)
    : kind < 5.0 ? vec3(1.0, 0.0, 0.6) : kind < 6.0 ? vec3(1.0) : kind < 7.0 ? vec3(0.0) : vec3(0.0, 1.0, 1.0);
}
vec3 brokenLine(vec3 c, float x, float off, float w, float h, float salt, float step, float thick, vec3 own, float share) {
  float tall = h / 1080.0 * (1.5 + 3.5 * hashF(salt, step, 71)) * thick;
  if (abs(off) > max(0.5, tall / 2.0)) return c;
  float len = h * (0.03 + 0.12 * hashF(salt, step, 72)), id = salt * 37.0 + floor(x / len), from = (hashF(salt, step, 73) * 1.3 - 0.3) * w;
  if (x < from || x > from + w * (0.25 + 0.6 * hashF(salt, step, 74)) || hashF(id, step, 75) < 0.22) return c;
  if (hashF(id, step, 79) < share) return mix(c, own, min(1.0, tall));
  float k = floor(hashF(id, step, 76) * 8.0);
  return mix(c, signal(k == 0.0 ? 7.0 : k == 1.0 ? 4.0 : k == 2.0 ? 0.0 : k == 3.0 ? 1.0 : k == 4.0 ? 5.0 : k == 5.0 ? 7.0 : k == 6.0 ? 2.0 : 3.0), min(1.0, tall));
}
`;

/** `k`: 1 inside a spot, 0 outside, with the soft edge around it. */
const SPOT = `
  vec2 away = abs((p + 0.5) / u_resolution - vec2(u_cx, u_cy)) / max(vec2(u_hw, u_hh), 1e-4);
  float k = 1.0 - smoothT(1.0, 1.0 + u_edge, u_box > 0.5 ? max(away.x, away.y) : length(away));`;

const BODY: Record<HyperEffectType, string> = {
  "hyper-melt": `
  float s = h * 0.2, f = u_flow;
  vec2 q = p / s;
  float wx = noise(q + vec2(f * 0.31, -f * 0.23), u_seed) + 0.5 * noise(q * 2.3 + vec2(-f * 0.4, 0.0), u_seed + 1.0) - 0.75;
  float wy = noise(q + vec2(-f * 0.27, f * 0.35), u_seed + 2.0) + 0.5 * noise(q * 2.3 + vec2(0.0, f * 0.45), u_seed + 3.0) - 0.75;
  q = p + vec2(wx, wy) * u_warp * u_amount * 1.6;
  vec3 c = px(q);
  float sharp = softLum(q, h * 0.003), l = u_smooth > 0.0 ? discSoft(q, h * u_smooth * 1.5, 0.0, h * u_smooth * 0.25).x * 0.8 + sharp * 0.2 : sharp;
  float phase = l * u_bands - u_slide, six = phase * 6.0, part = fract(six), lo = mix(0.42, 0.0, u_edge), hi = 1.0 - lo, held = (floor(six) + smoothT(mix(0.2, 0.0, u_edge), mix(0.8, 1.0, u_edge), part)) / 6.0;
  float v = mix(1.0, 0.3 + 0.8 * sqrt(clamp(l, 0.0, 1.0)), u_shade);
  vec3 col = clamp(vec3(u_pa0, u_pa1, u_pa2) + vec3(u_pb0, u_pb1, u_pb2) * cos(TAU * (held + vec3(u_pd0, u_pd1, u_pd2))), 0.0, 1.0);
  if (u_flat > 0.0) {
    // Flat islands with a thin violet line around each.
    float k = floor(six) + 12.0, edge = (1.0 - smoothT(0.03, 0.1, abs(part - 0.5))) * (1.0 - u_edge);
    col = mix(mix(flatColor(u_flat - 1.0, k), flatColor(u_flat - 1.0, k + 1.0), smoothT(lo, hi, part)), u_flat > 1.5 ? vec3(0.1, 0.35, 0.3) : vec3(0.45, 0.1, 0.85), edge * 0.9);
  }
  if (u_hueCos < 1.0) col = clamp(col * u_hueCos + (col.zxy - col.yzx) * u_hueSin / sqrt(3.0) + (col.r + col.g + col.b) / 3.0 * (1.0 - u_hueCos), 0.0, 1.0);
  if (u_gray > 0.0) col = mix(col, vec3(clamp(l * 1.1, 0.0, 1.0)), mix(grayBand(floor(six)), grayBand(floor(six) + 1.0), smoothT(lo, hi, part)));
  float hole = fract(l * u_bands * 0.6) < u_holes * 0.6 ? 0.0 : 1.0, white = u_whites * max(smoothT(0.8, 0.9, sharp), smoothT(0.68, 0.92, l) * 0.8);
  vec3 o = mix(u_warp > 0.0 ? c : own, clamp(mix(col * v * hole, vec3(1.0), max(white, u_whites * 0.45 * smoothT(0.5, 0.85, l))), 0.0, 1.0), u_amount);
  if (u_ink <= 0.0) return o;
  float grain = h * mix(0.012, 0.05, u_ink * u_ink);
  if (noise(p / (h * 0.07), u_seed + 9.0) > 0.62 + u_ink * 1.2) return o;
  vec2 m = mix(p, q, 0.4);
  float specks = max(max(dots(m / (grain * 2.6), u_seed + 5.0), dots(m / (grain * 1.1), u_seed + 25.0)) - 0.08, noise(q / grain, u_seed + 5.0) - mix(1.0, 0.7, u_ink));
  float lines = 0.009 - abs(noise(q / vec2(h * 0.11, h * 0.07), u_seed + 6.0) - 0.5);
  float shape = mix(l, 0.5 + 0.5 * sin(TAU * phase), 0.3) - u_level;
  return vec3(mix(max(specks * 2.0, lines * 4.0), shape * 2.0, u_ink * u_ink) > 0.0 ? 1.0 : 0.0);`,
  "hyper-burn": `
  float l = clamp((lum(own) - u_middle) * u_contrast + 0.42, 0.0, 1.0);
  vec3 a = vec3(u_a0, u_a1, u_a2), b = vec3(u_b0, u_b1, u_b2), d;
  if (l < 0.5) { d = mix(a * 0.25, b, smoothT(0.0, 0.5, l) * 0.999); d = mix(d, a, 1.0 - abs(l - 0.25) * 4.0); }
  else d = mix(b, vec3(1.0), smoothT(0.62, 0.95, l));
  if (u_fine > 0.0 || u_grain > 0.0) {
    float at = lum(own), lost = u_fine > 0.0 ? ((at - softLum(p, h * 0.0025)) * 2.4 + (at - softLum(p, h * 0.007)) * 1.6) * u_fine : 0.0;
    float add = clamp(lost, -0.75, 0.75) + (hashF(p.x, p.y, int(u_seed + u_frame)) - 0.5) * u_grain * 0.55 * smoothT(0.3, 0.7, l);
    d = clamp(d * (1.0 + min(0.0, add)) + max(0.0, add) * mix(b, vec3(1.0), 0.5), 0.0, 1.0);
  }
  return mix(own, d, u_amount);`,
  "hyper-one-color": `
  float g = 0.0;
  if (u_glow > 0.0) for (int i = 0; i < 32; i++) {
    float r = h * 0.09 * sqrt((float(i) + 0.5) / 32.0), t = float(i) * 2.399963229728653;
    g += max(0.0, lumAt(p + r * vec2(cos(t), sin(t))) - 0.55);
  }
  float l = clamp((lum(own) - u_middle) * u_contrast + 0.45, 0.0, 1.0), glow = g / 32.0 * u_glow * 2.6, top = smoothT(0.7, 1.0, l) * 0.85;
  vec3 c = vec3(u_c0, u_c1, u_c2);
  return mix(own, clamp(mix(c * l * 1.15, vec3(1.0), top) + c * glow, 0.0, 1.0), u_amount);`,
  "hyper-blocks": `
  float across = ((p.x + 0.5) / w - 0.5) * 2.0;
  vec3 c = own;
  for (int i = 0; i < 6; i++) {
    if (float(i) >= u_strips) break;
    float id = u_seed + float(i) * 17.0, rows = 1.0 + floor(hashF(id, u_step, 11) * 2.6), arc = (hashF(id, u_step, 12) * 2.0 - 1.0) * u_bend * h * 0.12 * across * across;
    float y = p.y + arc - (hashF(id, u_step, 13) * 1.06 - 0.03) * h + rows * u_size * h * 0.5, s = 0.0, row = -1.0;
    // Every row has its own height.
    for (int r = 0; r < 3; r++) {
      if (float(r) >= rows || y < 0.0) break;
      s = u_size * h * mix(0.3, 1.9, hashF(id * 5.0 + float(r), u_step, 20));
      if (y < s) { row = float(r); break; }
      y -= s;
    }
    if (row < 0.0) continue;
    float cut = id * 131.0 + row, len = u_amount * (0.45 + 0.9 * hashF(cut, u_step, 14)), from = hashF(cut, u_step, 15) * max(0.0, 1.0 - len), at = (p.x + 0.5) / w;
    if (at < from || at > from + len) continue;
    s = u_size * h;
    float place = (p.x + hashF(cut, u_step, 16) * s * 3.0) / (s * (1.0 + floor(hashF(cut, u_step, 17) * 3.0))), col = floor(place), kind = floor(hashF(cut * 7.0 + col, u_step, 18) * 9.5);
    vec3 one = kind < 8.0 ? signal(kind) : px(vec2(mod(p.x + w * (0.2 + 0.6 * hashF(cut * 7.0 + col, u_step, 19)), w), p.y));
    // A few strips run their colors into each other.
    if (hashF(cut, u_step, 24) < 0.25) one = mix(one, signal(min(7.0, floor(hashF(cut * 7.0 + col + 1.0, u_step, 18) * 9.5))), smoothT(0.35, 1.0, place - col));
    c = one;
  }
  for (int i = 0; i < 10; i++) {
    if (float(i) >= u_lines * u_amount * 10.0) break;
    float id = u_seed + 200.0 + float(i), arc = (hashF(id, u_step, 12) * 2.0 - 1.0) * u_bend * h * 0.12 * across * across;
    c = brokenLine(c, p.x, p.y + arc - hashF(id, u_step, 13) * h, w, h, id, u_step, 1.0, c, 0.0);
  }
  return c;`,
  "hyper-tv": `
  vec2 d = ((p + 0.5) / u_resolution - 0.5) * 2.0;
  float r2 = dot(d, d);
  d *= 1.0 + u_curve * 0.16 * r2;
  vec2 q = (d / 2.0 + 0.5) * u_resolution - 0.5;
  float s = u_split * (0.3 + r2), inside = 1.0 - smoothT(0.985, 1.005, max(abs(d.x), abs(d.y)));
  float wobble = (noise(vec2(q.y / (h * 0.03), u_frame), u_seed) - 0.5) * u_noise * h * 0.006;
  vec3 c = vec3(px(vec2(q.x + s + wobble, q.y)).r, px(vec2(q.x + wobble, q.y)).g, px(vec2(q.x - s + wobble, q.y)).b);
  float pitch = h / 270.0, line = TAU * q.y / max(3.0, pitch), a = 0.5 + 0.5 * sin(line), b = 0.5 + 0.5 * sin(line + TAU * (q.y * 0.035 + q.x * 0.012 + u_frame * 0.7) / pitch), cell = max(1.0, h / 540.0);
  float gain = (1.0 - u_lines * 0.55 * a * (0.6 + 0.4 * b) + u_lines * 0.18) * u_gain * (1.0 - u_curve * 0.35 * smoothT(0.6, 2.0, r2));
  float add = (hashF(floor(p.x / cell) + u_seed, floor(p.y / cell), int(u_frame)) - 0.5) * u_noise * 0.6 * min(1.0, h / 540.0);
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
  float light = clamp(a * a * a * a * 1.7 - far * (1.6 - 1.6 * a), 0.0, 1.0);
  return clamp(mix(own, sum * (1.0 + a * 1.1), smoothT(0.0, 0.25, a)) + light, 0.0, 1.0);`,
  "hyper-stretch": `
  vec2 c = vec2(u_cx, u_cy) * (u_resolution - 1.0), q = (p - c) / h;
  float far = length(q), turn = u_bend * smoothT(u_edge * 0.5, 1.1, far), co = cos(turn), si = sin(turn);
  q = vec2(q.x * co - q.y * si, q.x * si + q.y * co);
  float e = u_edge * 0.5, pull = 1.0 - 0.985 * u_amount, r = length(q), at, beyond, thin;
  vec2 to, across, lane;
  if (u_rays > 0.5) {
    vec2 m = q / max(r, 1e-6);
    to = m * (r > e ? e + (r - e) * pull : r); across = vec2(-m.y, m.x); lane = m * 9.0 + 90.0; thin = 14.0; beyond = smoothT(e, e + 0.12, r);
  } else {
    float a = q.x * u_dx + q.y * u_dy, b = -q.x * u_dy + q.y * u_dx;
    at = abs(a) > e ? sign(a) * (e + (abs(a) - e) * pull) : a;
    to = vec2(at * u_dx - b * u_dy, at * u_dy + b * u_dx); across = vec2(-u_dy, u_dx); lane = vec2(b * 9.0 + 90.0, 0.5); thin = 14.0; beyond = smoothT(e, e + 0.12, abs(a));
  }
  // Mostly wide soft bands; thin lines only here and there.
  float some = smoothT(0.55, 0.75, noise(lane * 0.7 + 30.0, u_seed + 3.0)), fine = noise(lane * thin, u_seed + 1.0);
  float side = noise(lane, u_seed + 2.0) * 0.7 + noise(lane * 3.0, u_seed + 4.0) * 0.3 + (fine - 0.5) * some * (1.0 - u_soft);
  vec3 sharp = px(c + to * h), o = sharp;
  float wide = beyond * (1.0 - some * 0.8) * 0.018 * u_streaks, blurred = u_soft * 0.075 * mix(0.25, 1.0, beyond);
  if (blurred > 0.0) {
    o = vec3(0.0);
    for (int i = 0; i < 24; i++) { float t = float(i) * 2.399963229728653; o += softPx(c + to * h + vec2(cos(t), sin(t)) * sqrt((float(i) + 0.5) / 24.0) * blurred * h, blurred * h * 0.2) / 24.0; }
  } else if (wide > 0.0) { o = sharp * 0.25; for (int i = 1; i < 4; i++) { vec2 d = across * wide * float(i) / 3.0 * 1.6; o += (px(c + (to + d) * h) + px(c + (to - d) * h)) * (i == 1 ? 0.18 : i == 2 ? 0.125 : 0.07); } }
  float l = lum(o);
  vec3 hot = neon(l * u_bands * 0.7 + u_hue + (side - 0.5) * u_streaks * beyond * 1.3) * mix(0.6, 1.0, smoothT(0.0, 0.08, l));
  hot = mix(hot, vec3(1.0), smoothT(0.8, 0.93, l));
  o = mix(o, hot, u_color * u_amount);
  float shine = u_rays * u_color * u_amount * smoothT(0.62, 0.0, r) * smoothT(e * 0.5, e + 0.08, r) * mix(0.35, 1.0, noise(lane * 2.5, u_seed + 5.0));
  return mix(o, vec3(1.0), clamp(shine * 1.1, 0.0, 1.0));`,
  "hyper-relief": `
  vec4 d = discSoft(p, h * u_smooth + 0.5, 0.0, h * u_smooth * 0.17 + 0.5);
  float slope = (d.y * 0.6 + d.z * 0.8) * u_depth * 0.16, v = 0.3 + 0.4 * d.x - slope * 0.8 / (1.0 + abs(slope) * 9.0) + clamp((u_smooth > 0.06 ? discSoft(p, h * u_smooth * 0.22, 0.0, h * u_smooth * 0.05).x : softLum(p, h * 0.002)) - d.x, -0.09, 0.09) * 0.7;
  if (u_edge > 0.0) {
    // Black only where the picture is dark over a large area, sooner toward the edges of the frame, with a finely torn rim.
    vec2 m = abs((p + 0.5) / u_resolution - 0.5) * 2.0;
    float rim = smoothT(0.35, 1.05, max(m.x, m.y * 0.8)), big = disc(p, h * 0.11, 0.7).x;
    float torn = (noise(p / (h * 0.16), u_seed) - 0.5) * 0.3 + (noise(p / (h * 0.03), u_seed + 2.0) - 0.5) * 0.09 + (noise(p / (h * 0.007), u_seed + 1.0) - 0.5) * 0.05 + (noise(p / max(1.0, h * 0.0022), u_seed + 3.0) - 0.5) * 0.03;
    float cut = u_edge * 1.1 * (0.12 + 0.62 * rim);
    v *= smoothT(cut - 0.006, cut + 0.006, big * 0.75 + d.x * 0.25 + torn);
  }
  return mix(own, vec3(clamp(v, 0.0, 1.0)), u_amount);`,
  "hyper-band": `
  float across = ((p.x + 0.5) / w - 0.5) * 2.0, halfAt = u_half * (1.0 + (across * across - 0.5) * u_bow * 0.4);
  float lit = smoothT(u_level - 0.03, u_level + 0.03, softLum(p, h * 0.004)), figure = u_invert > 0.5 ? 1.0 - lit : lit;
  vec3 tone = vec3(u_c0, u_c1, u_c2);
  float worn = 0.8 + 0.12 * noise(p / vec2(h * 0.05, h * 0.02), u_seed + 7.0) + 0.14 * noise(p / max(1.0, h * 0.004), u_seed + 8.0);
  vec3 c = abs((p.y + 0.5) / h - 0.5) > halfAt ? vec3(0.0) : mix(tone * worn, vec3(1.0), figure);
  for (int i = 0; i < 24; i++) {
    if (float(i) >= u_lines * 24.0) break;
    float id = u_seed + 300.0 + float(i), below = i % 2 == 0 ? 1.0 : -1.0, big = hashF(id, u_step, 80);
    c = brokenLine(c, p.x, (p.y + 0.5) - h * (0.5 + below * (halfAt + hashF(id, u_step, 77) * hashF(id, u_step, 78) * 0.2)), w, h, id, u_step, 1.0 + 5.0 * big * big, tone, 0.45);
  }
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
  if (u_thin > 0.5) {
    if (u_clusters > 0.0) {
      vec3 c = own;
      for (int i = 0; i < 8; i++) {
        if (float(i) >= u_clusters) break;
        float k = u_seed + 400.0 + float(i) * 13.0, tall = max(1.0, rnd(h / 540.0 * (1.0 + 3.0 * hashF(k, u_step, 91)))), high = h * mix(0.03, 0.16, hashF(k, u_step, 92));
        vec2 home = vec2(hashF(k, u_step, 94), hashF(k, u_step, 93));
        if (u_near > 0.0) {
          // Of a few places around the center, the one with the hardest edge in the picture: that is mostly the outline.
          float best = -1.0, r = h * 0.03; vec2 found = vec2(0.0);
          for (int j = 0; j < 7; j++) {
            float b = k + float(j) * 97.0;
            vec2 one = clamp(vec2(u_cx, u_cy) + (vec2(hashF(b, u_step, 101), hashF(b, u_step, 102)) - 0.5) * vec2(0.7, 0.9), 0.0, 1.0), q = one * vec2(w, h);
            float hard = abs(lumAt(q + vec2(r, 0.0)) - lumAt(q - vec2(r, 0.0))) + abs(lumAt(q + vec2(0.0, r)) - lumAt(q - vec2(0.0, r)));
            if (hard > best) { best = hard; found = one; }
          }
          home = mix(home, found, u_near);
        }
        float y = p.y - home.y * h, x = p.x - home.x * w, reach = w * (0.03 + 0.53 * u_length) * mix(0.5, 1.3, hashF(k, u_step, 95));
        if (abs(y) < high) {
          float row = floor(y / tall), id = k * 7.0 + row, thick = hashF(id, u_step, 81), from = (hashF(id, u_step, 83) * 2.0 - 1.0) * reach, len = reach * mix(0.15, 1.0, hashF(id, u_step, 84));
          if (thick < 0.95 * (1.0 - abs(y) / high) + 0.1 && x > from - len && x < from + len && hashF(id, floor(x / (w * 0.05)), 85) > 0.12) {
            float kind = hashF(floor(id / 2.0), u_step, 82);
            c = kind < 0.4 ? vec3(0.0, 1.0, 0.85) : kind < 0.6 ? vec3(0.1, 1.0, 0.3) : kind < 0.8 ? vec3(1.0, 0.1, 0.8) : vec3(u_c0, u_c1, u_c2);
          }
        }
        // Two small outlined boxes beside each cluster.
        for (int j = 0; j < 2; j++) {
          float b = k + float(j) * 5.0; vec2 size = h * vec2(mix(0.02, 0.14, hashF(b, u_step, 96)), mix(0.012, 0.06, hashF(b, u_step, 97)));
          vec2 off = abs(vec2(x, y) - vec2((hashF(b, u_step, 98) * 2.0 - 1.0) * reach, (hashF(b, u_step, 99) * 2.0 - 1.0) * high * 1.5)) - size;
          float line = max(off.x, off.y);
          if (line <= 0.0 && line > -max(1.0, h / 540.0)) c = hashF(b, u_step, 100) < 0.6 ? vec3(0.0, 1.0, 0.85) : vec3(1.0, 0.1, 0.8);
        }
      }
      return mix(own, c, u_amount);
    }
    float tall = max(1.0, rnd(h / 360.0)), row = floor(p.y / tall), id = u_seed + row, group = noise(vec2(row * 0.045, u_step * 5.1), u_seed + 3.0);
    if (hashF(id, u_step, 81) > smoothT(0.35, 0.8, group) * 0.9) return own;
    float run = noise(vec2(p.x / (w * mix(0.05, 0.3, u_length)) + row * 7.7 + 40.0, u_step * 2.3), u_seed + 4.0), kind = hashF(id, u_step, 82);
    vec3 c = kind < 0.4 ? vec3(0.0, 1.0, 0.85) : kind < 0.6 ? vec3(0.1, 1.0, 0.3) : kind < 0.8 ? vec3(1.0, 0.1, 0.8) : vec3(u_c0, u_c1, u_c2);
    return mix(own, c, (run > 0.48 ? 1.0 : 0.0) * u_amount);
  }
  vec2 c = vec2(u_cx, u_cy) * (u_resolution - 1.0), d = p - c;
  float turn = (d.x == 0.0 && d.y == 0.0 ? 0.0 : atan(d.y, d.x)) / TAU + 0.5, sum = 0.0;
  float spoke = noise(vec2(turn * 90.0, u_step * 3.7), u_seed) * noise(vec2(turn * 23.0, u_step * 1.9), u_seed + 1.0);
  for (int i = 0; i < 28; i++) sum += smoothT(0.45, 0.8, lumAt(c + d * (1.0 - u_length * 0.9 * (float(i) + 0.5) / 28.0))) * (1.0 - float(i) / 28.0 * 0.7);
  float ray = clamp(sum / 28.0 * smoothT(0.12, 0.45, spoke) * 3.2, 0.0, 1.0) * u_amount;
  return clamp(own + (vec3(u_c0, u_c1, u_c2) + ray * ray * 0.5) * ray, 0.0, 1.0);`,
  "hyper-projector": `
  float halfH = h * u_size / 2.0;
  vec2 m = p + 0.5 - u_resolution / 2.0;
  float d = length(m / vec2(halfH * 1.28, halfH)), zoom = mix(1.0, max(halfH * 2.56 / w, halfH * 2.0 / h), u_oval);
  // A dark bar that the shutter leaves behind, soft at both ends.
  float shade = 1.0 - u_rolling * 0.85 * (1.0 - smoothT(0.04, 0.26, abs(mod(mod((p.y + 0.5) / h - u_roll, 1.0) + 0.5, 1.0) - 0.5)));
  vec2 at0 = u_resolution / 2.0 + m / zoom - 0.5 + vec2(u_jx, u_jy);
  vec3 c = px(at0);
  if (u_double > 0.0) c = mix(c, px(at0 + vec2(u_dx * w, u_dy * h)), u_double);
  float l = lum(c), wall = 0.012 * noise(p / (h * 0.01), u_seed);
  float lit = mix(1.0, 1.0 - smoothT(0.25, 1.12, d), u_oval), spot = 0.0;
  for (int i = 0; i < 10; i++) {
    float k = u_seed + float(i), r = h * (0.0015 + 0.006 * hashF(k, u_frame, 43));
    vec2 at = vec2(hashF(k, u_frame, 41) * w, hashF(k, u_frame, 42) * h);
    if (hashF(k, u_frame, 44) < u_dust) spot = max(spot, 1.0 - smoothT(r * 0.6, r, length(p - at)));
  }
  vec3 tint = mix(vec3(1.0), vec3(1.0, 0.7, 0.38), min(1.0, u_warmth * 1.5)), raw = mix(c, vec3(l), min(1.0, u_warmth * 1.2));
  // Dark pictures stay dark: the contrast is always there, and more of it the warmer it is. The bright start is rolled off.
  raw = max(vec3(0.0), mix(raw, (raw - 0.4) * 1.45 + 0.4, mix(0.5, 1.0, min(1.0, u_warmth)))) * tint * u_gain;
  vec3 pic = 1.0 - exp(-raw * 1.7);
  vec3 v = (pic * (1.0 - spot * 0.85) * shade + 0.03 * u_oval * min(1.5, u_gain) * tint) * lit + wall * u_oval * tint;
  return mix(own, clamp(v, 0.0, 1.0), u_amount);`,
  "hyper-pull": `
  if (u_pull <= 0.0) return own;
  if (u_focusSize > 0.0) {
    float r = u_focusSize * min(w, h);
    vec2 d = (p + 0.5 - vec2(u_cx * w, u_cy * h)) / r;
    float fall = max(0.0, 1.0 - dot(d, d));
    if (fall <= 0.0) return own;
    float k = r * fall * fall * u_pull, dir = u_way != 0.0 ? u_way : (u_flip > 0.0 ? 1.0 : -1.0);
    float at = 40.0 + u_step * 5.7;
    float ripple = (noise(vec2(at, d.y * (2.0 + 5.0 * u_streaks) + 48.0), u_seed + 5.0) * 2.0 - 1.0) * 1.5 + (noise(vec2(at, d.y * (12.0 + 24.0 * u_streaks) + 48.0), u_seed + 6.0) * 2.0 - 1.0) * 0.6;
    float drag = dir * u_long * (0.36 + 0.42 * u_streaks * ripple);
    return px(p - k * vec2(d.x * u_bulge + drag, d.y * u_bulge * 0.78));
  }
  float t = u_step * 5.7, big = u_bulge * u_pull * h;
  vec2 q = p + vec2((noise(p / h * 2.2 + vec2(40.0, t), u_seed + 1.0) - 0.5) * 0.42, (noise(p / h * 2.6 + vec2(40.0, t), u_seed + 2.0) - 0.5) * 0.24) * big;
  float v = q.y / h + 8.0;
  // Which rows are caught, how hard each one is, and which way it goes.
  float caught = smoothT(0.36, 0.56, noise(vec2(v * 3.4, t), u_seed + 3.0) * 0.75 + noise(vec2(v * 10.0, t), u_seed + 4.0) * 0.25), hair = noise(vec2(v * 140.0, t), u_seed + 5.0) * 0.55 + noise(vec2(v * 38.0, t), u_seed + 6.0) * 0.45;
  float lean = u_way != 0.0 ? u_way : clamp((noise(vec2(v * 1.9, t), u_seed + 7.0) - 0.5) * 10.0, -1.0, 1.0), pull = u_pull * caught * abs(lean) * mix(1.0, 0.25 + hair, u_streaks), way = lean < 0.0 ? -1.0 : 1.0;
  // From a point inside the picture on, one thin slice of it is drawn out over the length of the pull; the rest is pushed along.
  float at = w * (0.2 + 0.6 * noise(vec2(v * 1.4, t), u_seed + 8.0)), d = (q.x - at) * way, far = u_long * w * mix(1.0, 0.4 + 1.2 * hair, u_streaks), k = 0.985 * min(1.0, pull);
  return px(vec2(at + (d <= 0.0 ? d : d < far ? d * (1.0 - k) : d - far * k) * way, q.y));`,
  "hyper-quick": `
  return own;`,
  "hyper-invert": `
  return mix(own, 1.0 - own, u_amount);`,
  "hyper-holy-glow": `
  vec2 c = vec2(u_cx, u_cy) * (u_resolution - 1.0), d = p - c;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 40; i++) {
    float at = (float(i) + 0.5) / 40.0, r = h * (0.02 + 0.28 * u_size) * at, t = float(i) * 2.399963229728653;
    sum += lightOf(softPx(p + r * vec2(cos(t), sin(t)), r * 0.24), u_level) * (1.0 - at) * 0.075 * (0.4 + u_size);
  }
  for (int i = 0; i < 32; i++) {
    float at = (float(i) + 0.5) / 32.0;
    sum += lightOf(px(c + d * (1.0 - 0.85 * at)), u_level) * (1.0 - at) * 0.07 * u_rays;
  }
  return clamp(1.0 - (1.0 - own) * exp(-sum * u_amount * 1.3), 0.0, 1.0);`,
  "hyper-flicker": `
  float gain = mix(u_gain, 1.0, u_gain < 1.0 ? u_whites * smoothT(u_white, u_white + 0.2, lum(own)) : 0.0);
  // Bright light is rolled off, so dark lines stay darker than what they are drawn on. What was near white still ends up white.
  return mix(clamp(own * gain, 0.0, 1.0), own * gain / (1.0 + own * max(0.0, gain - 1.0)), gain > 1.0 ? u_lines * (1.0 - u_whites * smoothT(0.6, 0.85, lum(own))) : 0.0);`,
  "hyper-outline": `
  float line = smoothT(u_level * 0.6, u_level, disc(p, u_width, 0.0).w * 2.0), halo = 0.0;
  if (u_glow > 0.0) {
    // How mixed light and dark are around the point, near ones counting most: it fades to nothing by itself.
    float sum = 0.0, sq = 0.0, all = 0.0, R = u_width + u_glow;
    for (int i = 0; i < 56; i++) {
      float at = sqrt((float(i) + 0.5) / 56.0), t = float(i) * 2.399963229728653, k = exp(-2.5 * at * at), l = softLum(p + vec2(cos(t), sin(t)) * at * R, R * 0.26);
      sum += l * k; sq += l * l * k; all += k;
    }
    sum /= all; halo = 1.0 - exp(-max(0.0, sq / all - sum * sum) / (u_level * u_level) * 0.9);
  }
  if (u_broken > 0.0) {
    vec2 block = floor(p / (h * vec2(0.022, 0.011))); float salt = u_seed + u_step * 13.0, left = noise(block / vec2(5.0, 7.0), salt) * 0.65 + hashF(block.x, block.y, int(salt + 1.0)) * 0.35 < 0.12 + u_broken * 0.75 ? 0.0 : 1.0;
    line *= left; halo *= mix(0.45, 1.0, left);
  }
  float l = softLum(p, 1.0);
  vec3 tint = vec3(u_c0, u_c1, u_c2), base = mix(own * u_keep, tint * smoothT(0.2, 0.55, l) * 0.9, min(1.0, u_fill * 1.5));
  float white = max(line, min(1.0, u_fill * 2.0) * smoothT(0.55, 0.72, l));
  vec3 c = clamp(mix(base + tint * halo, vec3(1.0), white), 0.0, 1.0);
  if (u_rings > 0.0) {
    // Fine lines that follow the soft shape of the figure and spread from it, like light waves crossing.
    float big = disc(p, h * 0.13, 0.7).x, away = length(vec2(p.x - w * 0.5, (p.y - h * 0.5) * 1.15)) / h;
    float wave = cos((away * 52.0 + big * 15.0) * TAU) * 0.6 + cos((away * 41.0 - big * 22.0) * TAU) * 0.4;
    float ring = smoothT(0.05, 0.75, wave) * u_rings * (1.0 - white) * mix(1.0, 0.35, smoothT(0.35, 1.0, away)), kind = smoothT(0.35, 0.65, noise(p / (h * 0.28), 77.0));
    c = clamp(c + mix(vec3(1.0, 0.03, 0.14), vec3(0.52, 0.08, 1.0), kind) * ring, 0.0, 1.0);
  }
  return mix(own, c, u_amount);`,
  "hyper-detail-light": HYPER_LIGHT["hyper-detail-light"].body,
  "hyper-plaster": HYPER_LIGHT["hyper-plaster"].body,
  "hyper-gem": HYPER_LIGHT["hyper-gem"].body,
  "hyper-threads": HYPER_LIGHT["hyper-threads"].body,
  "hyper-word-glow": HYPER_LIGHT["hyper-word-glow"].body,
  "hyper-cutout": `
  return own;`,
  "spot-hide": `${SPOT}
  k *= u_amount;
  if (k <= 0.0) return own;
  if (u_style > 1.5) return mix(own, vec3(u_c0, u_c1, u_c2), k);
  float reach = min(u_hw * w, u_hh * h) * u_size;
  vec3 sum = vec3(0.0);
  if (u_style > 0.5) {
    float cell = max(2.0, reach * 0.8);
    vec2 o = vec2(u_cx * w, u_cy * h) - 0.5, corner = o + floor((p - o) / cell) * cell;
    for (int i = 0; i < 25; i++) sum += px(corner + (vec2(float(i % 5), float(i / 5)) + 0.5) / 5.0 * cell) / 25.0;
    return mix(own, sum, k);
  }
  float all = 0.0;
  for (int i = 0; i < 48; i++) {
    float at = sqrt((float(i) + 0.5) / 48.0), t = float(i) * 2.399963229728653, weight = exp(-2.0 * at * at);
    sum += softPx(p + vec2(cos(t), sin(t)) * at * reach, reach * 0.14) * weight; all += weight;
  }
  return mix(own, sum / all, k);`,
  "spot-light": `${SPOT}
  k = (1.0 - k) * u_amount;
  return mix(own, vec3(lum(own)), k * u_gray) * (1.0 - k * u_dim);`,
  ...(Object.fromEntries(LOOK_EFFECT_TYPES.map((type) => [type, LOOK[type].body])) as Record<LookEffectType, string>),
};

/** Of the six colors of a turn, these lose theirs one after the other (GRAY_ORDER in hyper-effects.ts). */
const GRAY_BAND = `float grayBand(float band) {
  float k = mod(band, 6.0);
  return clamp(u_gray * 6.0 - (k < 0.5 ? 3.0 : k < 1.5 ? 0.0 : k < 2.5 ? 5.0 : k < 3.5 ? 2.0 : k < 4.5 ? 4.0 : 1.0), 0.0, 1.0);
}`;
const PX = "vec3 px(vec2 p) { return fetchCont(p).rgb; }";
/** For effects that move the see-through parts too: the picture first, then how solid it is, with the same movement. */
const PX_MOVES = `bool solid = false;
vec4 onBlack(vec2 q) { vec4 c = fetchPx(q); return vec4(c.rgb * c.a, c.a); }
vec3 px(vec2 p) {
  vec4 c = fetchCont(p);
  if (c.a < 0.999) {
    p = clamp(p, vec2(0.0), u_resolution - 1.0); vec2 q = floor(p), f = p - q;
    c = mix(mix(onBlack(q), onBlack(q + vec2(1.0, 0.0)), f.x), mix(onBlack(q + vec2(0.0, 1.0)), onBlack(q + 1.0), f.x), f.y);
  }
  return solid ? c.aaa : c.rgb;
}`;
/** For effects that add light: what is see-through counts as dark. */
const PX_ON_BLACK = "vec3 px(vec2 p) { vec4 c = fetchCont(p); return c.rgb * c.a; }";

/** The uniform names of one effect are the keys its mapping returns for the default settings. */
export const HYPER_UNIFORMS = Object.fromEntries(HYPER_EFFECT_TYPES.map((type) => [type, Object.keys(
  hyperEffectUniforms(type, Object.fromEntries(HYPER_EFFECT_SPECS[type].params.map((param) => [param.key, param.default]))),
)])) as unknown as Record<HyperEffectType, readonly string[]>;

/** Effects led by light read the picture evened out. */
const helpersOf = (type: HyperEffectType): string => {
  const text = hyperMovesAlpha(type) ? HYPER_HELPERS.replace(PX, PX_MOVES) : hyperAddsLight(type) ? HYPER_HELPERS.replace(PX, PX_ON_BLACK) : HYPER_HELPERS;
  return isLightLed(type) ? text.replace(PX, `${LIGHT_GLSL}vec3 px(vec2 p) { return evened(fetchCont(p).rgb); }`).replace(PX_ON_BLACK, `${LIGHT_GLSL}vec3 px(vec2 p) { vec4 c = fetchCont(p); return evened(c.rgb * c.a); }`) : text;
};
/** The effect on one point, in GLSL. */
const shaded = (type: HyperEffectType, own: string): string =>
  isLightLed(type) ? `onItsOwnLight(clamp(shade(p, evened(${own}), u_resolution.x, u_resolution.y), 0.0, 1.0), ${own}, evened(${own}))` : `shade(p, ${own}, u_resolution.x, u_resolution.y)`;

export const HYPER_GLSL = Object.fromEntries(HYPER_EFFECT_TYPES.map((type) => [type, `${PRELUDE}
${HYPER_UNIFORMS[type].map((name) => `uniform float u_${name};`).join("\n")}
${helpersOf(type)}
${type === "hyper-melt" ? GRAY_BAND : ""}
${(HYPER_LIGHT_TYPES as readonly string[]).includes(type) ? HYPER_LIGHT[type as HyperLightType].functions ?? "" : isLookEffectType(type) ? LOOK[type].functions ?? "" : ""}
vec3 shade(vec2 p, vec3 own, float w, float h) {${BODY[type]}
}
void main() {
  vec2 p = pxPos();
  vec4 own = fetchPx(p);
  ${hyperMovesAlpha(type) ? `vec3 c = shade(p, own.rgb * own.a, u_resolution.x, u_resolution.y);
  solid = true;
  float a = clamp(shade(p, own.aaa, u_resolution.x, u_resolution.y).r, 0.0, 1.0);
  fragColor = emit(a > 0.0 ? c / a : vec3(0.0), a);` : hyperAddsLight(type) ? `vec3 lit = clamp(${shaded(type, "(own.rgb * own.a)")}, 0.0, 1.0);
  fragColor = vec4(lit, max(own.a, max(lit.r, max(lit.g, lit.b))));` : `fragColor = emit(${shaded(type, "own.rgb")}, own.a${type === "hyper-cutout" ? " * (1.0 - u_amount)" : ""});`}
}
`])) as Record<HyperEffectType, string>;
