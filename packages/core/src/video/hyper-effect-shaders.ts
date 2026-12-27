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
vec4 discSoft(vec2 p, float r, float turn, float soft) {
  float sum = 0.0, sq = 0.0; vec2 g = vec2(0.0);
  for (int i = 0; i < 32; i++) {
    float t = float(i) * 2.399963229728653 + turn; vec2 at = vec2(cos(t), sin(t)) * sqrt((float(i) + 0.5) / 32.0);
    float l = soft <= 0.0 ? lumAt(p + at * r) : softLum(p + at * r, soft);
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
vec3 signal(float kind) {
  return kind < 1.0 ? vec3(1.0, 0.0, 0.0) : kind < 2.0 ? vec3(0.0, 1.0, 0.0) : kind < 3.0 ? vec3(0.0, 0.0, 1.0) : kind < 4.0 ? vec3(1.0, 1.0, 0.0)
    : kind < 5.0 ? vec3(1.0, 0.0, 0.6) : kind < 6.0 ? vec3(1.0) : kind < 7.0 ? vec3(0.0) : vec3(0.0, 1.0, 1.0);
}
vec3 brokenLine(vec3 c, float x, float off, float w, float h, float salt, float step) {
  float tall = h / 1080.0 * (1.5 + 3.5 * hashF(salt, step, 71));
  if (abs(off) > max(0.5, tall / 2.0)) return c;
  float len = h * (0.03 + 0.12 * hashF(salt, step, 72)), id = salt * 37.0 + floor(x / len), from = (hashF(salt, step, 73) * 1.3 - 0.3) * w;
  if (x < from || x > from + w * (0.25 + 0.6 * hashF(salt, step, 74)) || hashF(id, step, 75) < 0.22) return c;
  float k = floor(hashF(id, step, 76) * 8.0);
  return signal(k == 0.0 ? 7.0 : k == 1.0 ? 4.0 : k == 2.0 ? 0.0 : k == 3.0 ? 1.0 : k == 4.0 ? 5.0 : k == 5.0 ? 7.0 : k == 6.0 ? 2.0 : 3.0);
}
`;

const BODY: Record<HyperEffectType, string> = {
  "hyper-melt": `
  float s = h * 0.2, f = u_flow;
  vec2 q = p / s;
  float wx = noise(q + vec2(f * 0.31, -f * 0.23), u_seed) + 0.5 * noise(q * 2.3 + vec2(-f * 0.4, 0.0), u_seed + 1.0) - 0.75;
  float wy = noise(q + vec2(-f * 0.27, f * 0.35), u_seed + 2.0) + 0.5 * noise(q * 2.3 + vec2(0.0, f * 0.45), u_seed + 3.0) - 0.75;
  q = p + vec2(wx, wy) * u_warp * u_amount * 1.6;
  vec3 c = px(q);
  float sharp = softLum(q, h * 0.003), l = u_smooth > 0.0 ? discSoft(q, h * u_smooth * 1.5, 0.0, h * u_smooth * 0.25).x * 0.8 + sharp * 0.2 : sharp;
  float phase = l * u_bands - u_slide, six = phase * 6.0, held = (floor(six) + smoothT(0.2, 0.8, fract(six))) / 6.0;
  float v = mix(1.0, 0.3 + 0.8 * sqrt(clamp(l, 0.0, 1.0)), u_shade);
  vec3 col = clamp(vec3(u_pa0, u_pa1, u_pa2) + vec3(u_pb0, u_pb1, u_pb2) * cos(TAU * (held + vec3(u_pd0, u_pd1, u_pd2))), 0.0, 1.0);
  float hole = fract(l * u_bands * 0.6) < u_holes * 0.6 ? 0.0 : 1.0, white = u_whites * max(smoothT(0.8, 0.9, sharp), smoothT(0.68, 0.92, l) * 0.8);
  vec3 o = mix(u_warp > 0.0 ? c : own, clamp(mix(col * v * hole, vec3(1.0), white), 0.0, 1.0), u_amount);
  if (u_ink <= 0.0) return o;
  float grain = h * mix(0.012, 0.05, u_ink * u_ink);
  if (noise(p / (h * 0.02), u_seed + 9.0) > u_ink * 5.0) return o;
  float specks = noise(q / grain, u_seed + 5.0) - mix(0.8, 0.6, u_ink), lines = 0.02 - abs(noise(q / vec2(h * 0.07, h * 0.045), u_seed + 6.0) - 0.5);
  float shape = mix(l, 0.5 + 0.5 * sin(TAU * phase), 0.3) - u_level;
  return vec3(mix(max(specks * 2.0, lines * 4.0), shape * 2.0, u_ink * u_ink) > 0.0 ? 1.0 : 0.0);`,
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
  float s = max(2.0, floor(u_size * h)), across = ((p.x + 0.5) / w - 0.5) * 2.0;
  vec3 c = own;
  for (int i = 0; i < 6; i++) {
    if (float(i) >= u_strips) break;
    float id = u_seed + float(i) * 17.0, rows = 1.0 + floor(hashF(id, u_step, 11) * 2.6), arc = (hashF(id, u_step, 12) * 2.0 - 1.0) * u_bend * h * 0.12 * across * across;
    float row = floor((p.y + arc - (hashF(id, u_step, 13) * 1.06 - 0.03) * h) / s + rows / 2.0);
    if (row < 0.0 || row >= rows) continue;
    float cut = id * 131.0 + row, len = u_amount * (0.45 + 0.9 * hashF(cut, u_step, 14)), from = hashF(cut, u_step, 15) * max(0.0, 1.0 - len), at = (p.x + 0.5) / w;
    if (at < from || at > from + len) continue;
    float col = floor((p.x + hashF(cut, u_step, 16) * s * 3.0) / (s * (1.0 + floor(hashF(cut, u_step, 17) * 3.0)))), kind = floor(hashF(cut * 7.0 + col, u_step, 18) * 9.5);
    c = kind < 8.0 ? signal(kind) : px(vec2(mod(p.x + w * (0.2 + 0.6 * hashF(cut * 7.0 + col, u_step, 19)), w), p.y));
  }
  for (int i = 0; i < 10; i++) {
    if (float(i) >= u_lines * u_amount * 10.0) break;
    float id = u_seed + 200.0 + float(i), arc = (hashF(id, u_step, 12) * 2.0 - 1.0) * u_bend * h * 0.12 * across * across;
    c = brokenLine(c, p.x, p.y + arc - hashF(id, u_step, 13) * h, w, h, id, u_step);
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
  float turn = u_bend * smoothT(u_edge * 0.5, 1.1, length(q)), co = cos(turn), si = sin(turn);
  q = vec2(q.x * co - q.y * si, q.x * si + q.y * co);
  float e = u_edge * 0.5, pull = 1.0 - 0.985 * u_amount, r = length(q), side, beyond;
  vec2 to;
  if (u_rays > 0.5) {
    vec2 m = q / max(r, 1e-6);
    to = m * (r > e ? e + (r - e) * pull : r);
    side = noise(m * 60.0 + 90.0, u_seed + 1.0) * 0.6 + noise(m * 17.0 + 40.0, u_seed + 2.0) * 0.4; beyond = smoothT(e, e + 0.12, r);
  } else {
    float a = q.x * u_dx + q.y * u_dy, b = -q.x * u_dy + q.y * u_dx, at = abs(a) > e ? sign(a) * (e + (abs(a) - e) * pull) : a;
    to = vec2(at * u_dx - b * u_dy, at * u_dy + b * u_dx);
    side = noise(vec2(b / 0.011 + 200.0, 0.5), u_seed + 1.0) * 0.6 + noise(vec2(b / 0.045 + 90.0, 0.5), u_seed + 2.0) * 0.4; beyond = smoothT(e, e + 0.12, abs(a));
  }
  vec3 o = px(c + to * h);
  float l = lum(o);
  vec3 hot = neon(l * u_bands * 0.7 + u_hue + (side - 0.5) * u_streaks * beyond * 1.7) * mix(0.6, 1.0, smoothT(0.0, 0.08, l));
  return mix(o, hot, u_color * u_amount);`,
  "hyper-relief": `
  vec4 d = discSoft(p, h * u_smooth + 0.5, 0.0, h * u_smooth * 0.17 + 0.5);
  float torn = (noise(p / (h * 0.035), u_seed) - 0.5) * 0.2 + (noise(p / (h * 0.006), u_seed + 1.0) - 0.5) * 0.12;
  float v = clamp(0.24 + 0.52 * d.x - (d.y * 0.6 + d.z * 0.8) * u_depth * 0.16, 0.0, 1.0) * smoothT(u_edge * 0.6 - 0.006, u_edge * 0.6 + 0.006, u_edge > 0.0 ? d.x + torn : 1.0);
  return mix(own, vec3(v), u_amount);`,
  "hyper-band": `
  float across = ((p.x + 0.5) / w - 0.5) * 2.0, halfAt = u_half * (1.0 + (across * across - 0.5) * u_bow * 0.4);
  float lit = smoothT(u_level - 0.03, u_level + 0.03, softLum(p, h * 0.004)), figure = u_invert > 0.5 ? 1.0 - lit : lit;
  vec3 c = abs((p.y + 0.5) / h - 0.5) > halfAt ? vec3(0.0) : mix(vec3(u_c0, u_c1, u_c2), vec3(1.0), figure);
  for (int i = 0; i < 12; i++) {
    if (float(i) >= u_lines * 12.0) break;
    float id = u_seed + 300.0 + float(i), below = i % 2 == 0 ? 1.0 : -1.0;
    c = brokenLine(c, p.x, (p.y + 0.5) - h * (0.5 + below * (halfAt + hashF(id, u_step, 77) * hashF(id, u_step, 78) * 0.16)), w, h, id, u_step);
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
  float d = length(m / vec2(halfH * 1.28, halfH)), zoom = max(halfH * 2.56 / w, halfH * 2.0 / h);
  vec3 c = px(u_resolution / 2.0 + m / zoom - 0.5);
  float l = lum(c), wall = 0.012 * noise(p / (h * 0.01), u_seed);
  float lit = 1.0 - smoothT(0.25, 1.12, d), spot = 0.0;
  for (int i = 0; i < 10; i++) {
    float k = u_seed + float(i), r = h * (0.0015 + 0.006 * hashF(k, u_frame, 43));
    vec2 at = vec2(hashF(k, u_frame, 41) * w, hashF(k, u_frame, 42) * h);
    if (hashF(k, u_frame, 44) < u_dust) spot = max(spot, 1.0 - smoothT(r * 0.6, r, length(p - at)));
  }
  vec3 tint = mix(vec3(1.0), vec3(1.0, 0.7, 0.38), min(1.0, u_warmth * 1.5)), raw = mix(c, vec3(l), min(1.0, u_warmth * 1.2)) * tint * u_gain, pic = raw * 1.35 / (1.0 + 0.5 * raw);
  vec3 v = (pic * (1.0 - spot * 0.85) + 0.05 * tint) * lit + wall * tint;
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
  "hyper-flicker": `
  return clamp(own * u_gain, 0.0, 1.0);`,
  "hyper-outline": `
  float line = smoothT(u_level * 0.6, u_level, disc(p, u_width, 0.0).w * 2.0), halo = u_glow > 0.0 ? smoothT(u_level * 0.3, u_level * 2.2, disc(p, u_width + u_glow, 1.0).w * 2.0) : 0.0;
  return mix(own, clamp(mix(own * u_keep + vec3(u_c0, u_c1, u_c2) * halo * 0.75, vec3(1.0), line), 0.0, 1.0), u_amount);`,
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
