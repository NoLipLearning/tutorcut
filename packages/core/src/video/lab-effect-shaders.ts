/**
 * The graphics card version of the "Effects Lab" effects: the same sums as SHADE in lab-effects.ts, in the same order.
 * Every uniform comes from labEffectUniforms, those that start with `s_` from the sheet (see LabSheet), which is the
 * second picture, `u_extra`.
 */
import { LAB_EFFECT_SPECS, LAB_EFFECT_TYPES, LAB_EFFECTS_WRITING_ALPHA, LAB_MAX_CELLS, LAB_MAX_RINGS, labGpuUniforms, type LabEffectType } from "./lab-effects";
import { HYPER_HELPERS } from "./hyper-effect-shaders";
import { PRELUDE } from "./pro-effect-prelude";

const array = (name: string, count: number) => `float[${count}](${Array.from({ length: count }, (_, i) => `u_${name}${i}`).join(", ")})`;

const LOOK = `
uniform sampler2D u_extra;
/* A point of the sheet, kept inside one of its pictures. */
vec3 sheetPx(vec2 p, vec2 from, vec2 size) {
  vec2 all = vec2(textureSize(u_extra, 0)), at = from + clamp(p, vec2(0.0), size - 1.0) + 0.5;
  return texture(u_extra, vec2(at.x, all.y - at.y) / all).rgb;
}
vec3 cell(float i, vec2 q) {
  if (i < 0.5 || u_s_cells < 0.5) return px(q * u_resolution - 0.5);
  float k = i - 1.0, row = floor(k / u_s_cols + 0.001); vec2 size = vec2(u_s_cw, u_s_ch);
  return sheetPx(q * size - 0.5, vec2(k - row * u_s_cols, row) * size, size);
}
float mask(float i, vec2 q) {
  if (u_s_cells < 0.5) return 0.0;
  float row = floor(i / u_s_cols + 0.001); vec2 size = vec2(u_s_mw, u_s_mh);
  return sheetPx(q * size - 0.5, vec2(0.0, u_s_mt) + vec2(i - row * u_s_cols, row) * size, size).r;
}
bool nobody() { return u_s_cells > 0.5 && u_s_person < 0.5; }
bool inside(vec2 q) { return q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0; }
float fbm(vec2 p, float salt) { return noise(p, salt) * 0.55 + noise(p * 2.7, salt + 1.0) * 0.29 + noise(p * 7.1, salt + 2.0) * 0.16; }
`;

const SPOT = `
float spotAt(vec2 q, bool box) {
  vec2 d = abs(q - vec2(u_cx, u_cy)) / max(vec2(u_hw, u_hh), vec2(1e-4));
  return 1.0 - smoothT(1.0, 1.0 + u_edge, box ? max(d.x, d.y) : length(d));
}
`;

const SUBJECT = `${SPOT}
float subject(vec2 q) { return u_what > 2.5 ? 0.0 : u_what > 0.5 ? spotAt(q, u_what > 1.5) : mask(0.0, q); }
float gapAt(vec2 q) { return u_s_filled > 0.5 ? mask(1.0, q) : smoothT(0.03, 0.25, subject(q)); }
vec3 behind(vec2 q, vec3 own) {
  if (u_s_filled > 0.5) return cell(1.0, q);
  float S = min(u_resolution.x, u_resolution.y), all = 0.0; vec3 sum = vec3(0.0);
  for (int i = 0; i < 48; i++) {
    float at = (float(i) + 0.5) / 48.0, r = at * 0.75 * S, t = float(i) * 2.399963229728653;
    vec2 a = q + vec2(cos(t), sin(t)) * r / u_resolution;
    if (!inside(a)) continue;
    float k = (1.0 - smoothT(0.02, 0.2, subject(a))) / (0.01 + at * at);
    if (k <= 0.0) continue;
    sum += softPx(a * u_resolution - 0.5, r * 0.16 + 1.0) * k; all += k;
  }
  return all > 0.02 ? sum / all : own;
}
`;

/** Functions one effect has to itself. */
const OWN: Partial<Record<LabEffectType, string>> = {
  "lab-time-cathedral": `
float middle() { return u_s_person > 0.5 ? (u_s_al + u_s_ar) / 2.0 : 0.5; }
float solid(float i, vec2 q) { return !inside(q) ? 0.0 : u_s_person > 0.5 ? smoothT(0.3, 0.7, mask(i, q)) : 1.0; }
vec3 glass(vec2 g, float salt) {
  vec2 c = floor(g), f = fract(g); vec3 tint = vec3(u_c0, u_c1, u_c2);
  float k = hashF(c.x, c.y, int(u_seed + salt)), lead = smoothT(0.0, 0.14, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
  vec3 hue = k < 0.55 ? tint : k < 0.8 ? vec3(tint.b, tint.r * 0.55, tint.g) : vec3(tint.g * 0.5, tint.b, tint.r);
  return hue * (0.55 + 0.75 * hashF(c.x, c.y, int(u_seed + salt) + 1)) * lead * u_light;
}
vec3 hall(vec3 o, vec3 d, out float far, out bool onFloor) {
  float A = 2.7, H = 3.1, L = 24.0; vec3 tint = vec3(u_c0, u_c1, u_c2);
  int kind = 0; far = (-L - o.z) / d.z;
  if (d.y < -1e-5 && -o.y / d.y < far) { far = -o.y / d.y; kind = 1; }
  if (abs(d.x) > 1e-5) { float t = ((d.x > 0.0 ? A : -A) - o.x) / d.x; if (t < far && o.y + d.y * t < H) { far = t; kind = 2; } }
  float qa = dot(d.xy, d.xy), qb = o.x * d.x + (o.y - H) * d.y, qc = o.x * o.x + (o.y - H) * (o.y - H) - A * A, disk = qb * qb - qa * qc;
  if (qa > 1e-8 && disk > 0.0) { float t = (-qb + sqrt(disk)) / qa; if (t > 0.0 && t < far && o.y + d.y * t >= H) { far = t; kind = 3; } }
  vec3 p = o + d * far;
  float bay = p.z / 2.6 + 0.5, f = abs(fract(bay) - 0.5), b = floor(bay);
  float stone = 0.75 + 0.5 * fbm(vec2(kind == 2 ? p.z : p.x, kind == 1 ? p.z : p.y) * 2.2, u_seed + 7.0);
  onFloor = kind == 1;
  if (kind == 0) {
    vec2 r2 = vec2(p.x, p.y - 2.7); float r = length(r2), a = (r < 1e-5 ? 0.0 : atan(r2.y, r2.x)) / TAU + 0.5;
    return r < 1.9 ? glass(vec2(a * 12.0, r * 2.4), 60.0) * 1.9 : vec3(0.1, 0.095, 0.09) * stone;
  }
  if (kind == 1) {
    float tile = mod(floor(p.x * 1.4) + floor(p.z * 1.4), 2.0) < 0.5 ? 0.15 : 0.085, side = abs(p.x) - 1.5;
    return vec3(1.0, 0.95, 0.9) * tile * stone + tint * exp(-side * side * 1.6) * smoothT(0.36, 0.12, f) * 0.3 * u_light;
  }
  if (kind == 2) {
    float up = clamp((p.y - 1.7) / 1.15, 0.0, 1.0), open = 0.27 * sqrt(1.0 - up * up);
    if (p.y > 0.75 && p.y < 2.85 && f < open) return glass(vec2(fract(bay) * 11.0 + b * 3.0, p.y * 3.6), 40.0) * 1.15;
    float pillar = smoothT(0.34, 0.5, f);
    return vec3(0.27, 0.255, 0.235) * stone * (0.45 + 1.5 * pillar * (1.0 - 0.6 * pillar) + 0.35 * smoothT(0.03, 0.0, abs(f - open - 0.02)));
  }
  float rib = smoothT(0.42, 0.46, f), a = atan(p.y - H, p.x), cross_ = smoothT(0.035, 0.015, abs(f - abs(a - 1.5707963267948966) * 0.318));
  return vec3(0.2, 0.19, 0.175) * stone * (0.5 + 1.3 * max(rib, cross_));
}
float fogOf(float z) { return 1.0 - exp(-(u_camz - z) * 0.12 * u_fade); }
void people(vec3 o, vec3 d, float most, float gain, inout vec3 sum, inout float left) {
  float X[${LAB_MAX_CELLS}] = ${array("x", LAB_MAX_CELLS)}, Z[${LAB_MAX_CELLS}] = ${array("z", LAB_MAX_CELLS)}, I[${LAB_MAX_CELLS}] = ${array("i", LAB_MAX_CELLS)};
  float tall = 2.15 * u_size, wide = tall * u_resolution.x / u_resolution.y; vec3 tint = vec3(u_c0, u_c1, u_c2), fog = tint * (0.16 * u_light + 0.03);
  for (int j = 0; j < ${LAB_MAX_CELLS}; j++) {
    if (left <= 0.01) break;
    float i = I[j];
    if (float(j) >= u_count || i < 0.0 || i >= max(1.0, u_s_cells)) continue;
    float t = (Z[j] - o.z) / d.z;
    if (t <= 0.0 || t >= most) continue;
    vec2 q = vec2((o.x + d.x * t - X[j]) / wide + middle(), 1.0 - (o.y + d.y * t) / tall);
    float k = solid(i, q) * left * gain;
    if (k <= 0.0) continue;
    sum += mix(cell(i, q) * mix(vec3(1.0), 0.55 + 0.6 * tint, 0.45) * (i < 0.5 ? 1.0 : 0.92), fog, i < 0.5 ? 0.0 : fogOf(Z[j])) * k;
    left -= k;
  }
}
`,
  "lab-liquid-portrait": `${SPOT}
float runs(vec2 q) {
  float s = spotAt(q, false);
  if (u_what > 0.5 && u_what < 1.5) return s;
  float m = (u_s_person > 0.5 ? smoothT(0.25, 0.75, mask(0.0, q)) : 1.0) * (1.0 - s);
  if (u_what < 0.5 || m <= 0.0) return m;
  float l = lum(cell(0.0, q));
  return m * (u_what < 2.5 ? smoothT(0.5, 0.25, l) : smoothT(0.5, 0.75, l));
}
float top(float a, float b) { return noise(vec2(a * 7.0 + 50.0, b * 1.6 - u_flow * 1.3 + 90.0), u_seed + 11.0); }
`,
  "lab-perspective-theft": `${SUBJECT}
vec2 back(vec2 p, vec2 o, float S) {
  float F = 1.5; vec2 v = (p - o - vec2(u_sx, u_sy)) / S;
  float a = v.x * F / max(0.15, F * u_ct - v.x * u_st), b = v.y * (F + a * u_st) / F;
  float d = b * F / max(0.15, F * u_cp - b * u_sp), e = a * (F + d * u_sp) / F, near = u_grow * (1.0 + u_bulge * 0.6 * exp(-(e * e + d * d) * 5.0));
  return (o + vec2(e, d) / near * S) / u_resolution;
}
float taken(vec2 q) { return !inside(q) ? 0.0 : smoothT(0.3, 0.7, subject(q)); }
`,
  "lab-elastic-horizon": SUBJECT,
  "lab-sound-fossils": `
float turnOf(float z, float x) { return (abs(z) + abs(x) < 1e-7 ? 0.0 : atan(z, x)) + u_turn; }
float waveOf(float a, float salt) { vec2 d = vec2(cos(a), sin(a)); return noise(d * 9.0 + 20.0, salt) - 0.5 + (noise(d * 19.0 + 60.0, salt + 1.0) - 0.5) * 0.4; }
float wideOf(float v, float l) { return 1.0 + v * 0.07 * u_ridge * (0.4 + l); }
float riseOf(float v, float high) { return high * (1.0 - 0.7 * u_ridge * clamp(0.5 - v, 0.0, 1.0)); }
`,
  "lab-wet-fresco": `
float wallUp(vec2 a) {
  return noise(vec2(a.x * 8.0 + a.y * 3.0, a.y * 3.4 - a.x + 9.0), u_seed + 40.0) * 0.5 + noise(vec2(a.x * 16.6 + a.y * 13.2, a.y * 16.6 - a.x * 13.2) + 50.0, u_seed + 41.0) * 0.2
    + noise(vec2(a.x * 31.0 - a.y * 52.0, a.y * 31.0 + a.x * 52.0) + 90.0, u_seed + 42.0) * 0.07 + noise(vec2(a.x * 210.0 + a.y * 40.0, a.y * 210.0 - a.x * 40.0 + 99.0), u_seed + 43.0) * 0.035;
}
`,
};

/** `p` is the pixel, `own` its color; the answer is the color and how solid it is. */
const BODY: Record<LabEffectType, string> = {
  "lab-time-cathedral": `
  float S = min(w, h), left = 1.0; vec2 q = (p + 0.5) / vec2(w, h); vec3 tint = vec3(u_c0, u_c1, u_c2), sum = vec3(0.0);
  if (u_own > 0.5) {
    float X[${LAB_MAX_CELLS}] = ${array("x", LAB_MAX_CELLS)}, Z[${LAB_MAX_CELLS}] = ${array("z", LAB_MAX_CELLS)}, I[${LAB_MAX_CELLS}] = ${array("i", LAB_MAX_CELLS)};
    float front = u_s_person > 0.5 ? solid(0.0, q) : 0.0;
    sum += own * front; left -= front;
    for (int j = 0; j < ${LAB_MAX_CELLS}; j++) {
      if (left <= 0.01) break;
      float i = I[j];
      if (float(j) >= u_count || i < 0.5 || i >= u_s_cells) continue;
      float s = u_size / (1.0 - Z[j] * 0.2); vec2 a = vec2((q.x - middle() - X[j] * 0.2) / s + middle(), 1.0 - (1.0 - q.y) / s);
      float k = solid(i, a) * left * (1.0 - u_fade * (1.0 - exp(Z[j] * 0.35)));
      if (k <= 0.0) continue;
      sum += cell(i, a) * k; left -= k;
    }
    return vec4(mix(own, sum + own * left, u_amount), 1.0);
  }
  vec3 o = vec3(u_camx, u_camy, u_camz), d = vec3((p.x + 0.5 - w / 2.0) / S, -(p.y + 0.5 - h / 2.0) / S, -1.15), fog = tint * (0.16 * u_light + 0.03);
  float far; bool onFloor; vec3 c = hall(o, d, far, onFloor), hit = o + d * far;
  people(o, d, far, 1.0, sum, left);
  if (left > 0.01) {
    if (onFloor) {
      float X[${LAB_MAX_CELLS}] = ${array("x", LAB_MAX_CELLS)}, Z[${LAB_MAX_CELLS}] = ${array("z", LAB_MAX_CELLS)}, shade_ = 0.0;
      for (int j = 0; j < ${LAB_MAX_CELLS}; j++) if (float(j) < u_count) { float a = hit.x - X[j], b = hit.z - Z[j]; shade_ = max(shade_, exp(-a * a * 2.5 - b * b * 9.0)); }
      c *= 1.0 - 0.75 * shade_;
      people(vec3(hit.x, 0.0, hit.z), vec3(d.x, -d.y, d.z), 1e6, 0.3, sum, left);
    }
    sum += mix(c, fog, fogOf(hit.z)) * left;
  }
  vec2 g = d.xy - vec2(-u_camx, 2.7 - u_camy) / (u_camz + 24.0) * 1.15; float r = length(g);
  float shine = (exp(-r * 5.0) * 0.35 + exp(-r * 1.9) * 0.24 * noise((r < 1e-5 ? vec2(0.0) : g / r) * 6.0 + 20.0, u_seed + 3.0)) * u_light;
  return vec4(mix(own, clamp(sum + tint * shine, 0.0, 1.0), u_amount), 1.0);`,
  "lab-liquid-portrait": `
  float S = min(w, h), still = u_what > 0.5 && u_what < 1.5 ? 0.0 : spotAt((p + 0.5) / vec2(w, h), false);
  if (still >= 1.0 || u_stretch <= 0.0 || (nobody() && !(u_what > 0.5 && u_what < 1.5))) return vec4(own, 1.0);
  float across = (-p.x * u_dy + p.y * u_dx) / S * u_scale, along = (p.x * u_dx + p.y * u_dy) / S * u_scale;
  float finger = smoothT(0.22, 0.78, noise(vec2(across * 9.0 + 50.0, along * 0.7 - u_flow + 4200.0), u_seed)), slow = noise(vec2(across * 3.0 + 20.0, along * 0.5 - u_flow * 0.6 + 4200.0), u_seed + 1.0);
  float side = (noise(vec2(across * 4.0 + 20.0, along * 2.2 - u_flow * 1.2 + 9000.0), u_seed + 5.0) - 0.5) * 0.22, long_ = u_stretch * u_amount * (0.12 + 0.55 * finger + 0.33 * slow);
  vec2 way = vec2(u_dx + u_dy * side, u_dy - u_dx * side); float d = long_, here = runs((p + 0.5) / vec2(w, h));
  if (here > 0.5) {
    float near = 0.0, far = 0.0;
    for (int i = 1; i <= 10; i++) { float t = long_ * 3.0 * float(i) / 10.0; if (runs((p - way * t + 0.5) / vec2(w, h)) < 0.6) { far = t; break; } near = t; }
    if (far > 0.0) {
      for (int i = 0; i < 6; i++) { float t = (near + far) / 2.0; if (runs((p - way * t + 0.5) / vec2(w, h)) < 0.6) far = t; else near = t; }
      float t = near / (long_ * 3.0);
      d = long_ * t * (2.0 - t);
    }
  }
  float wet = max(runs((p - way * d + 0.5) / vec2(w, h)), here > 0.5 ? smoothT(0.5, 0.75, here) : 0.0) * (1.0 - still); vec3 sum = mix(own, px(p - way * d), wet);
  float e = 0.05, t0 = top(across, along), lean = (top(across + e, along) - t0) * 0.8 + (top(across, along + e * 3.0) - t0) * 0.6, shine = smoothT(0.1, 0.24, lean) * u_gloss * wet * u_amount;
  return vec4(clamp(sum * (1.0 + lean * 0.9 * u_gloss * wet * u_amount) + shine * 0.4, 0.0, 1.0), 1.0);`,
  "lab-shadow-rebellion": `
  if (u_s_person < 0.5) return vec4(own, 1.0);
  float S = min(w, h), i = u_s_cells > 1.5 ? 1.0 : 0.0, high = max(1.0, (u_s_bb - u_s_bt) * h); vec2 foot = vec2((u_s_bl + u_s_br) / 2.0 * w, u_s_bb * h);
  vec2 v = p + 0.5 - foot - vec2(u_sx + u_roam * S, u_sy);
  float co = cos(u_turn), si = sin(u_turn), up = clamp(-v.y / (high * u_size), 0.0, 1.5);
  v.x += v.y * u_lean + sin(v.y / S * 7.0 + u_phase) * u_wave * S * up;
  vec2 a = vec2((v.x * co - v.y * si) / u_size * u_flip, (v.x * si + v.y * co) / u_size); float soft = u_blur * (0.4 + up) / u_size + 0.5, dark = 0.0;
  for (int k = 0; k < 28; k++) {
    float r = sqrt((float(k) + 0.5) / 28.0) * soft, t = float(k) * 2.399963229728653; vec2 q = (foot + a + vec2(cos(t), sin(t)) * r) / vec2(w, h);
    if (inside(q)) dark += smoothT(0.3, 0.7, mask(i, q)) / 28.0;
  }
  dark *= (1.0 - smoothT(0.3, 0.7, mask(0.0, (p + 0.5) / vec2(w, h)))) * u_dark * u_amount;
  return vec4(own * mix(vec3(1.0), vec3(u_c0, u_c1, u_c2), dark), 1.0);`,
  "lab-perspective-theft": `
  bool person = u_what < 0.5;
  if (person && u_s_person < 0.5) return vec4(own, 1.0);
  float S = min(w, h); vec2 q0 = (p + 0.5) / vec2(w, h), o = (person ? vec2((u_s_al + u_s_ar) / 2.0, mix(u_s_at, u_s_ab, 0.12)) : vec2(u_cx, u_cy)) * vec2(w, h);
  vec3 c = own; float gap = gapAt(q0) * u_fill * smoothT(0.0, 0.12, u_amount), dark = 0.0;
  if (gap > 0.0) c = mix(c, behind(q0, own), gap);
  if (u_shadow > 0.0) for (int i = 0; i < 16; i++) {
    float r = sqrt((float(i) + 0.5) / 16.0) * 0.05 * S * u_amount, t = float(i) * 2.399963229728653;
    dark += taken(back(p + 0.5 - vec2(0.045, 0.05) * S * u_amount + vec2(cos(t), sin(t)) * r, o, S)) / 16.0;
  }
  c *= 1.0 - dark * u_shadow * min(1.0, u_amount);
  vec2 q = back(p + 0.5, o, S); float k = taken(q);
  return vec4(k > 0.0 ? mix(c, cell(0.0, q), k) : c, 1.0);`,
  "lab-time-slits": `
  if (u_all < 0.5 && nobody()) return vec4(own, 1.0);
  float many = max(1.0, u_s_cells), wide = (w * abs(u_dx) + h * abs(u_dy)) / u_strips;
  float s = ((p.x + 0.5 - w / 2.0) * u_dx + (p.y + 0.5 - h / 2.0) * u_dy) / wide + u_strips / 2.0 + u_slide, id = floor(s), f = s - id;
  float step_ = u_order > 0.5 && u_order < 1.5 ? abs(id - floor(u_strips / 2.0 + u_slide)) : id, loop = max(1.0, 2.0 * (many - 1.0)), m = step_ - floor(step_ / loop) * loop;
  float k = u_order > 1.5 ? min(many - 1.0, floor(hashF(id, 3.0, int(u_seed)) * many)) : m > many - 1.0 ? loop - m : m;
  float off = (hashF(id, 7.0, int(u_seed)) * 2.0 - 1.0) * u_shift * u_amount; vec2 q = (p + 0.5 + vec2(-u_dy, u_dx) * off) / vec2(w, h);
  float here = u_all > 0.5 || u_s_person < 0.5 ? 1.0 : max(smoothT(0.15, 0.5, mask(0.0, (p + 0.5) / vec2(w, h))), smoothT(0.15, 0.5, mask(k, q)));
  if (here <= 0.0) return vec4(own, 1.0);
  float rim = abs(f - 0.5) * 2.0, line = u_line > 0.0 ? smoothT(u_line * 0.5 + 0.5, u_line * 0.5 - 0.5, min(f, 1.0 - f) * wide) : 0.0, rim2 = rim * rim;
  float light = (1.0 + (0.5 - f) * 0.5 * u_depth - rim2 * rim2 * rim2 * 0.5 * u_depth) * (1.0 - line);
  return vec4(mix(own, clamp(cell(k, q) * light, 0.0, 1.0), here * u_amount), 1.0);`,
  "lab-wet-fresco": `
  float S = min(w, h), f = 9.0; vec2 a = (p + 0.5) / S;
  for (int i = 0; i < 12; i++) {
    if (float(i) >= u_drops) break;
    vec2 d = a - vec2(hashU(i, 1, int(u_seed)) * w, hashU(i, 2, int(u_seed)) * h) / S;
    f = min(f, length(d) / (0.7 + 0.6 * hashU(i, 3, int(u_seed))) + 0.18 * hashU(i, 4, int(u_seed)));
  }
  float thin = fbm(a * 5.0, u_seed + 20.0) - 0.5, fine = fbm(a * 26.0, u_seed + 30.0) - 0.5;
  float e = u_at * (1.15 + 0.5 * u_rough) - f - (thin * 0.75 + fine * 0.22) * u_rough - 0.02, done = smoothT(0.92, 1.0, u_at), cover = max(done, smoothT(0.0, 0.035, e)), age = max(done, smoothT(0.0, 0.42, e));
  float t0 = wallUp(a), bump = (t0 - wallUp(a + 0.004)) * 4.2, damp = u_wet * exp(-max(0.0, -e) * 14.0) * (1.0 - done), grain = 1.0 + clamp(bump, -0.22, 0.22) + (t0 - 0.4) * 0.3;
  vec3 wall = vec3(u_c0, u_c1, u_c2) * grain * (1.0 - vec3(0.32, 0.34, 0.38) * damp);
  float edge = (e - 0.018) / 0.016, pool = u_pool * exp(-edge * edge) * (1.0 - done), stay = mix(1.0, grain, mix(1.0, u_keep, age));
  vec3 stain = wall * mix(vec3(1.0), own, 0.75), paint = mix(stain, own * stay, age) * (1.0 - 0.18 * u_wet * (1.0 - age));
  vec3 c = clamp(mix(mix(wall, paint, cover), own * own * 0.55, pool), 0.0, 1.0);
  return vec4(mix(own, c, u_amount), mix(1.0, u_clear > 0.5 ? max(cover, pool) : 1.0, u_amount));`,
  "lab-chemical-bloom": `
  float S = min(w, h), l0 = lum(own); vec2 a = (p + 0.5) / S; vec3 c = own;
  float rag = (fbm(a * 4.0, u_seed + 20.0) - 0.5) * 0.42 * u_rough + (fbm(a * 17.0, u_seed + 30.0) - 0.5) * 0.13 * u_rough, grain = noise((p + 0.5) / max(1.0, S / 540.0), u_seed + 9.0) - 0.5;
  for (int i = 0; i < 10; i++) {
    if (float(i) >= u_blooms) break;
    float t = clamp((u_at - float(i) / u_blooms * 0.55) / 0.45, 0.0, 1.0);
    if (t <= 0.0) continue;
    vec2 d = a - vec2(hashU(i, 11, int(u_seed)) * w, hashU(i, 12, int(u_seed)) * h) / S;
    float reach = u_size * (0.55 + 0.6 * hashU(i, 13, int(u_seed))) * sqrt(t), e = reach - length(d) - rag * min(1.0, reach * 3.0);
    if (e <= -0.02) continue;
    float cover = smoothT(0.0, 0.012, e), age = smoothT(0.0, 0.3, e), roll = fract(hashU(1, 14, int(u_seed)) + float(i) * 0.618034) * (u_develop + u_dissolve + u_recolor); vec3 v;
    if (roll < u_develop) {
      v = mix(mix(1.0 - c, vec3(1.0 - l0), vec3(0.6, 0.6, 0.55)), clamp((c - 0.45) * 1.3 + 0.45, 0.0, 1.0), smoothT(0.15, 0.85, age));
      v = mix(c, v, min(1.0, u_develop * 1.4));
    } else if (roll < u_develop + u_dissolve) {
      v = mix(c, vec3(0.95, 0.91, 0.82), smoothT(0.0, 0.35, l0 + age * 0.9 - 0.35 + grain * 0.25) * min(1.0, u_dissolve * 1.4) * 0.85);
    } else {
      float l = clamp((lum(c) - 0.45) * 1.15 + 0.48, 0.0, 1.0);
      v = mix(c, mix(vec3(u_a0, u_a1, u_a2), vec3(u_b0, u_b1, u_b2), l), min(1.0, u_recolor * 1.2) * smoothT(0.0, 0.5, age + 0.25));
    }
    float rim = (e - 0.007) / 0.006, ring = u_rings * (exp(-rim * rim) * 0.75 + (0.5 + 0.5 * cos(e * 190.0)) * exp(-max(0.0, e) * 22.0) * 0.3);
    c = mix(c, v * (1.0 - clamp(ring, 0.0, 1.0)), cover);
  }
  return vec4(mix(own, c, u_amount), 1.0);`,
  "lab-elastic-horizon": `
  float S = min(w, h), mx = (p.x + 0.5) / w - 0.5, line = u_y * h + u_slope * mx * w + u_bend * (mx * mx * 4.0 - 0.33) * 0.3 * S, d = p.y + 0.5 - line, room = max(1.0, d < 0.0 ? line : h - line), near = min(1.0, abs(d) / room);
  vec2 s = vec2(w / 2.0 + mx * w / (1.0 + u_wide * (1.0 - near * near) * (1.0 - near * near)), line + (d < 0.0 ? -1.0 : 1.0) * (near <= 0.0 ? 0.0 : pow(near, u_e)) * room), q = clamp(s / vec2(w, h), 0.0, 1.0);
  float front = smoothT(0.3, 0.7, subject((p + 0.5) / vec2(w, h)));
  if (front >= 1.0) return vec4(own, 1.0);
  vec3 c = px(s - 0.5); float twice = gapAt(q);
  if (twice > 0.0) c = mix(c, behind(q, c), twice);
  return vec4(mix(c, own, front), 1.0);`,
  "lab-sound-fossils": `
  float G[${LAB_MAX_RINGS}] = ${array("g", LAB_MAX_RINGS)}, L[${LAB_MAX_RINGS}] = ${array("l", LAB_MAX_RINGS)}, T[${LAB_MAX_RINGS}] = ${array("h", LAB_MAX_RINGS)};
  float S = min(w, h), R = u_size * 0.5, reach = R / u_most, seen = 0.0, front = u_s_person > 0.5 ? smoothT(0.3, 0.7, mask(0.0, (p + 0.5) / vec2(w, h))) : 0.0; vec3 sum = vec3(0.0);
  bool flat_ = u_layout < 0.5, tower = u_layout > 0.5 && u_layout < 1.5;
  for (int q = 0; q < 4; q++) {
    float X = (p.x + 0.25 + 0.5 * float(q % 2) - u_cx * w) / S, V = (p.y + 0.25 + 0.5 * float(q / 2) - u_cy * h) / S, best = -9.0; vec3 c = vec3(0.0);
    for (int i = 0; i < ${LAB_MAX_RINGS}; i++) {
      float g = G[i], l = L[i], salt = u_seed + float(i) * 3.0;
      if (float(i) >= u_most || g <= 0.0) continue;
      float at = (float(i) + 0.7) / u_most, radius = R * (flat_ ? 0.36 + 0.64 * at : tower ? 0.5 + 0.35 * l : 0.3 + 0.7 * at) * g;
      float base = R * u_tall * (flat_ ? 0.0 : tower ? (at - 0.35) * 1.5 : (1.0 - at) * (1.0 - at) * 0.9), half_ = max(0.0012, reach * 0.42 * u_thick * (0.5 + 0.7 * l) * g * (flat_ ? 0.64 : 1.0)), high = (0.02 + 0.16 * l) * u_tall * g * (flat_ ? 1.0 : 0.55) + 0.002;
      if (abs(X) > (radius + half_) * 1.2) continue;
      for (int part = 0; part < 3; part++) {
        float Y = base + high, Z = 0.0, v = 0.0, a = 0.0, r = 0.0;
        if (part < 2) {
          if (u_ct < 0.03) continue;
          float side = part == 0 ? 1.0 : -1.0, r0 = radius + side * half_;
          r = r0;
          for (int k = 0; k < 3; k++) { Z = side * sqrt(max(0.0, r * r - X * X)); a = turnOf(Z, X); v = waveOf(a, salt); r = r0 * wideOf(v, l); }
          if (abs(X) >= r) continue;
          Z = side * sqrt(r * r - X * X); Y = (Z * u_st - V) / u_ct;
          if (Y < base || Y > base + riseOf(v, high)) continue;
        } else {
          for (int k = 0; k < 4; k++) { Z = (V + Y * u_ct) / u_st; a = turnOf(Z, X); v = waveOf(a, salt); Y = base + riseOf(v, high); }
          r = length(vec2(X, Z));
          if (abs(r / wideOf(v, l) - radius) > half_) continue;
        }
        float deep = Z * u_ct + Y * u_st;
        if (deep <= best) continue;
        best = deep;
        float out_ = part == 0 ? 1.0 : part == 1 ? -1.0 : 0.0, up = (Y - base) / high, n = max(r, 1e-5);
        float diff = part == 2 ? 0.72 : max(0.0, (X / n * -0.5 + Z / n * 0.48) * out_ + 0.12), layers = part == 2 ? 0.86 + 0.14 * sin((r - radius) / half_ * 7.0) : (0.8 + 0.2 * sin(up * 24.0 + v * 5.0)) * (0.6 + 0.4 * up);
        float stone = 0.72 + 0.56 * noise(vec2(cos(a) * r * 60.0 + Y * 45.0, sin(a) * r * 60.0) + 90.0, u_seed + 80.0), lit = (0.24 + 0.95 * diff) * layers * stone;
        c = clamp(vec3(u_c0, u_c1, u_c2) * lit + T[i] * u_glow * vec3(0.9, 0.62, 0.3), 0.0, 1.0);
      }
    }
    float k = best < -8.0 ? 0.0 : best < 0.0 ? 1.0 - front : 1.0;
    sum += c * k / 4.0; seen += k / 4.0;
  }
  return vec4(seen <= 0.0 ? own : mix(own, sum + own * (1.0 - seen), u_amount), 1.0);`,
};

export const LAB_UNIFORMS = Object.fromEntries(LAB_EFFECT_TYPES.map((type) => [type, Object.keys(
  labGpuUniforms(type, Object.fromEntries(LAB_EFFECT_SPECS[type].params.map((param) => [param.key, param.default]))),
)])) as unknown as Record<LabEffectType, readonly string[]>;

export const LAB_GLSL = Object.fromEntries(LAB_EFFECT_TYPES.map((type) => [type, `${PRELUDE}
${HYPER_HELPERS}
${LAB_UNIFORMS[type].map((name) => `uniform float u_${name};`).join("\n")}
${LOOK}${OWN[type] ?? ""}
vec4 shade(vec2 p, vec3 own, float w, float h) {${BODY[type]}
}
void main() {
  vec2 p = pxPos();
  vec4 own = fetchPx(p), c = shade(p, own.rgb, u_resolution.x, u_resolution.y);
  fragColor = emit(c.rgb, own.a${LAB_EFFECTS_WRITING_ALPHA.includes(type) ? " * c.a" : ""});
}
`])) as Record<LabEffectType, string>;
