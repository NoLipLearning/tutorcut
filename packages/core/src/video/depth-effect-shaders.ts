/**
 * The graphics card version of the depth effects: the same sums as SHADE in depth-effects.ts, in the same order.
 * Every uniform comes from depthEffectUniforms.
 */
import { DEPTH_EFFECT_SPECS, DEPTH_EFFECT_TYPES, depthEffectUniforms, type DepthEffectType } from "./depth-effects";
import { HYPER_HELPERS } from "./hyper-effect-shaders";
import { PRELUDE } from "./pro-effect-prelude";

const SETTLE = `
vec4 settle(vec3 own, vec3 c, float solid, float amount) {
  float a = mix(1.0, solid, amount);
  return vec4(mix(own, c * solid, amount) / max(a, 1e-4), a);
}`;

const WORLDS = `
vec3 corridor(vec2 q, float flow, float seed) {
  float turn = sin(flow * 0.3) * 0.5, ct = cos(turn), st = sin(turn), x = q.x * ct - q.y * st, y = q.x * st + q.y * ct;
  bool wide = abs(x) > abs(y);
  float m = max(max(abs(x), abs(y)), 0.004), far = 0.5 / m, z = far * 1.4 + flow * 2.0, side = wide ? (x > 0.0 ? 0.0 : 1.0) : y > 0.0 ? 2.0 : 3.0;
  float s = (wide ? y : x) / m, cell = floor(s * 2.0 + 2.0), zi = floor(z), fz = z - zi, fs = fract(s * 2.0 + 2.0);
  float lit = hashF(zi, cell + side * 7.0, int(seed)), fade = exp(-far * 0.22), ring = exp(-min(fz, 1.0 - fz) * 14.0), rail = exp(-min(fs, 1.0 - fs) * 12.0);
  float tone = 0.5 + 0.5 * sin(z * 0.35 + side * 1.3), panel = smoothT(0.62, 0.9, lit) * 0.7, end = 0.028 / (m + 0.02), line = ring * 0.9 + rail * 0.55;
  return (mix(vec3(0.05, 0.75, 1.0), vec3(1.0, 0.1, 0.75), tone) * (line + panel) + vec3(0.03, 0.02, 0.07)) * fade + end * vec3(1.0, 0.75, 0.95);
}
vec3 sea(vec2 q, float flow, float seed) {
  float line = 0.03 + 0.012 * sin(flow * 0.8), y = q.y - line, sun = length(vec2(q.x, q.y + 0.1));
  if (y < 0.0) {
    float up = min(1.0, -y * 2.0), cloud = noise(vec2(q.x * 3.0 + flow * 0.08, y * 11.0), seed) * 0.6 + noise(vec2(q.x * 7.0 - flow * 0.05, y * 26.0), seed + 1.0) * 0.4;
    vec3 c = mix(mix(vec3(1.0, 0.52, 0.22), vec3(0.2, 0.13, 0.42), up), vec3(1.0, 0.72, 0.62), smoothT(0.5, 0.85, cloud) * 0.6);
    float disc_ = 1.0 - smoothT(0.085, 0.09, sun), halo = exp(-sun * 7.0) * 0.7;
    return mix(c, vec3(1.0, 0.93, 0.7), disc_) + halo * vec3(1.0, 0.6, 0.25);
  }
  float far = 0.22 / max(y, 0.004), x = q.x * far * 4.0, z = far * 2.0 + flow * 1.6, calm = exp(-far * 0.05);
  float wave = noise(vec2(x * 1.2, z * 2.4), seed + 2.0) * 0.6 + noise(vec2(x * 2.9 + flow * 0.5, z * 5.1), seed + 3.0) * 0.4, tip = smoothT(0.42, 0.8, wave) * calm;
  float path = exp(-abs(q.x) * (9.0 - min(7.0, y * 14.0))) * smoothT(0.45, 0.62, wave), near = smoothT(0.0, 0.5, y);
  return mix(mix(vec3(0.95, 0.42, 0.25), vec3(0.05, 0.16, 0.34), sqrt(near)), vec3(0.55, 0.45, 0.62), tip * 0.7) + path * vec3(0.95, 0.62, 0.3);
}
vec3 space(vec2 q, float flow, float seed) {
  float cloud = noise(vec2(q.x * 2.2 + flow * 0.05, q.y * 2.2), seed) * 0.6 + noise(vec2(q.x * 5.0 - flow * 0.08, q.y * 5.0), seed + 1.0) * 0.4, dust = smoothT(0.4, 0.85, cloud);
  vec3 c = vec3(0.01 + dust * 0.42, 0.012 + dust * 0.1, 0.05 + dust * 0.55);
  for (int i = 0; i < 5; i++) {
    float z = fract(float(i) / 5.0 + flow * 0.09); int salt = int(seed) + i * 3;
    vec2 at = q * mix(16.0, 1.2, z) + vec2(float(i) * 31.0, float(i) * 17.0), id = floor(at);
    float d = length(at - id - 0.2 - 0.6 * vec2(hashF(id.x, id.y, salt), hashF(id.x, id.y, salt + 1))), size = 0.03 + 0.09 * hashF(id.x, id.y, salt + 2);
    c += (1.0 - smoothT(size * 0.2, size, d)) * sin(z * 3.141592653589793) * 1.3 * vec3(1.0, 0.95, 1.0);
  }
  vec2 p = vec2(q.x - 0.24 + 0.05 * sin(flow * 0.2), q.y + 0.14); float r = 0.17, d = length(p) / r;
  if (d < 1.0) {
    float z = sqrt(1.0 - d * d), sun = clamp((p.x / r) * -0.75 + (p.y / r) * -0.45 + z * 0.48, 0.0, 1.0), band = noise(vec2(p.x * 9.0 + flow * 0.4, p.y * 34.0), seed + 40.0);
    return mix(c, mix(vec3(0.95, 0.52, 0.3), vec3(0.5, 0.22, 0.4), band) * (sun * 1.15 + 0.02), 1.0 - smoothT(0.97, 1.0, d));
  }
  return c + exp(-(d - 1.0) * 9.0) * 0.3 * vec3(1.0, 0.5, 0.6);
}`;

const RISEN = `
float risen(vec2 p, float h) {
  float edge = 1.0, l;
  if (u_kind > 0.5) {
    float s = u_size * h; vec2 c = (floor(p / s) + 0.5) * s, off = abs(p - c);
    if ((u_kind > 1.5 ? length(off) : max(off.x, off.y)) > s * 0.45) edge = 0.0;
    l = softLum(c, s * 0.25);
  } else l = softLum(p, u_soft * h);
  return edge * clamp((l - u_level) / (1.0 - u_level), 0.0, 1.0);
}`;

const EXTRA: Partial<Record<DepthEffectType, string>> = { "depth-portal": WORLDS, "depth-sculptor": RISEN, "depth-zipper": "float box(vec2 p, float a, float b) { return max(abs(p.x) - a, abs(p.y) - b); }" };

const BODY: Record<DepthEffectType, string> = {
  "depth-portal": `
  if (u_world > 2.5) return settle(own, own, 0.0, u_amount);
  vec2 q = (p + 0.5 - vec2(u_cx * w, u_cy * h)) / h;
  vec3 c = u_world < 0.5 ? corridor(q, u_flow, u_seed) : u_world < 1.5 ? sea(q, u_flow, u_seed) : space(q, u_flow, u_seed);
  float i = (c.r + c.g + c.b) / 3.0 * (1.0 - u_hc), k = 0.57735 * u_hs, body = mix(1.0, 0.25 + 1.3 * lum(own), u_keep);
  return settle(own, clamp((c * u_hc + (c.brg - c.gbr) * k + i) * body, 0.0, 1.0), 1.0, u_amount);`,
  "depth-marble": `
  float r = h * 0.006, l = softLum(p, r), gx = softLum(p + vec2(r, 0.0), r) - softLum(p - vec2(r, 0.0), r), gy = softLum(p + vec2(0.0, r), r) - softLum(p - vec2(0.0, r), r);
  float nx = -gx * u_relief * 5.0, ny = -gy * u_relief * 5.0, face = (nx * u_lx * 0.7 + ny * u_ly * 0.7 + 0.714) / sqrt(nx * nx + ny * ny + 1.0);
  vec2 q = p / h; float wx = noise(q * 5.0, u_seed), wy = noise(q * 5.0, u_seed + 1.0);
  float cloud = noise(q * 4.0 + vec2(wx, wy) * 1.6, u_seed + 2.0) * 0.65 + noise(q * 9.0 + vec2(wy, wx), u_seed + 3.0) * 0.35, vein = (1.0 - smoothT(0.0, 0.05, abs(cloud - 0.5))) * 0.8 + (1.0 - smoothT(0.0, 0.2, abs(cloud - 0.42))) * 0.25;
  float lit = (0.3 + 0.7 * pow(max(l, 1e-6), 0.7)) * (0.25 + 1.05 * max(0.0, face)), shine = smoothT(0.93, 1.0, face) * 0.3;
  vec3 stone = mix(vec3(u_s0, u_s1, u_s2), vec3(u_v0, u_v1, u_v2), clamp(vein * u_veins, 0.0, 1.0)) * lit + shine;
  vec2 at = p / (u_size * h) + (vec2(noise(q * 26.0, u_seed + 5.0), noise(q * 26.0, u_seed + 6.0)) - 0.5) * 0.35, id0 = floor(at), t = vec2(0.0);
  float one = 9.0, two = 9.0, id = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = id0 + vec2(float(i), float(j)), d2 = g + 0.1 + 0.8 * vec2(hashF(g.x, g.y, int(u_seed) + 7), hashF(g.x, g.y, int(u_seed) + 8)) - at; float d = length(d2);
    if (d < one) { two = one; one = d; id = hashF(g.x, g.y, int(u_seed) + 9); t = -d2; } else if (d < two) two = d;
  }
  float gap = (two - one) * 0.5, c = u_crack * 1.7 - id * 0.7, line = min(1.0, max(0.0, c) / 0.4) * 0.05, gone = smoothT(0.4, 1.0, c) * 1.3, hole = max(line, gone);
  if (c <= 0.0) return settle(own, stone, 1.0, u_amount);
  float open = 1.0 - smoothT(hole * 0.75, hole + 0.004, gap), rim = (1.0 - smoothT(hole, hole + 0.09, gap)) * (dot(t, vec2(u_lx, u_ly)) / max(1e-3, length(t))) * 0.5;
  vec3 under = mix(vec3(0.03, 0.025, 0.03), own, smoothT(0.15, 0.6, c)) * mix(0.35, 1.0, smoothT(0.0, 0.16, hole - gap));
  return settle(own, mix(clamp(stone * (1.0 + rim), 0.0, 1.0), under, open), 1.0, u_amount);`,
  "depth-zipper": `
  vec2 A = vec2(u_x0 * w, u_y0 * h), B = vec2(u_x1 * w, u_y1 * h) - A; float L = max(1.0, length(B)); vec2 e = B / L, d = p + 0.5 - A;
  float a = dot(d, e) / L, on = clamp(a, 0.0, 1.0), off = L * (u_bend * 0.5 * sin(3.141592653589793 * on) + u_wave * 0.05 * sin(TAU * 2.0 * on)), s = -d.x * e.y + d.y * e.x - off, side = s < 0.0 ? -1.0 : 1.0;
  float head = u_k * 1.3, since = head - a, far = smoothT(0.72, 1.0, u_k), T = u_teeth * h;
  float G = max(0.0, u_wide * h * 0.5 * smoothT(0.0, 0.7, since)) + far * far * max(w, h) * 1.6, R = u_curl * h * smoothT(0.0, 0.08 * h, G), out_ = abs(s) - G, step_ = (a * L) / max(0.5, T * 0.9), pitch = fract(step_ + (side < 0.0 ? 0.5 : 0.0));
  vec3 c = own, metal = vec3(u_m0, u_m1, u_m2); float solid = 1.0;
  if (out_ < 0.0) {
    c = vec3(0.0); solid = 0.6 * exp(out_ / max(1.0, R + T * 2.0)) * min(1.0, G / max(1.0, T));
  } else if (out_ < 2.0 * R) {
    float t = out_ / R - 1.0, up = sqrt(max(0.0, 1.0 - t * t)), back = max(0.0, G + R - R * (3.141592653589793 - asin(clamp(t, -1.0, 1.0)))), m = side * back - s;
    c = mix(vec3(u_l0, u_l1, u_l2), px(p + vec2(-e.y, e.x) * m), 0.3) * (0.25 + 0.75 * up + 0.35 * smoothT(0.93, 1.0, up));
  } else c = own * (1.0 - 0.55 * exp(-(out_ - 2.0 * R) / max(1.0, R * 0.7 + T)) * min(1.0, G / max(1.0, T) + 0.5));
  bool shut = G < T * 0.5;
  if ((shut ? abs(s) < T : out_ < 0.0 && out_ > -T && pitch < 0.55) && a > -0.01 && a < 1.01) {
    float at = shut ? fract(step_) : pitch / 0.55;
    c = metal * (0.35 + 0.8 * sin(3.141592653589793 * at) * (0.7 + 0.3 * (shut ? 1.0 - abs(s) / T : 1.0 + out_ / T))); solid = 1.0;
  }
  vec2 q = vec2(s, (a - head) * L);
  float near = min(box(q, T * 2.0, T * 2.3), max(box(q - vec2(0.0, T * 6.0), T * 1.1, T * 3.6), -box(q - vec2(0.0, T * 7.5), T * 0.55, T * 1.2)));
  if (head < 1.06 && near < 0.0) { c = metal * (0.55 + 0.5 * smoothT(0.0, T * 0.5, -near) + 0.25 * sin((s / T) * 1.4 + 0.8)); solid = 1.0; }
  return settle(own, clamp(c, 0.0, 1.0), solid, u_amount);`,
  "depth-sculptor": `
  vec2 mid = vec2(w, h) / 2.0, lean = vec2(u_vx, u_vy) * u_rise; float zoom = u_rise / (h * 2.4), high = 1.02, low = 0.0;
  for (int i = 0; i < 44; i++) {
    float z = 1.0 - float(i) / 44.0;
    if (risen(mid + (p - mid) * (1.0 - z * zoom) - lean * z, h) >= z) { low = z; break; }
    high = z;
  }
  if (low > 0.0) for (int i = 0; i < 5; i++) { float z = (low + high) / 2.0; if (risen(mid + (p - mid) * (1.0 - z * zoom) - lean * z, h) >= z) low = z; else high = z; }
  vec2 b = mid + (p - mid) * (1.0 - low * zoom) - lean * low; float top = risen(b, h); vec3 c = px(b);
  float k = mix(1.0, mix(1.0 - u_dark, 1.12, smoothT(0.0, 0.6, low)), u_amount);
  if (u_kind > 0.5) k *= top > low + 0.03 ? 0.42 : 1.0;
  else {
    float e = h * 0.006, gx = risen(b + vec2(e, 0.0), h) - risen(b - vec2(e, 0.0), h), gy = risen(b + vec2(0.0, e), h) - risen(b - vec2(0.0, e), h);
    k *= clamp(1.0 + ((gx + gy) * u_rise * 0.5) / (e * 2.0), 0.4, 1.45);
  }
  for (int i = 1; i <= 8; i++) { float z = low + float(i) * 0.05; if (z < 1.0 && risen(b - float(i) * u_rise * 0.035, h) > z + 0.02) { k *= 0.62; break; } }
  return settle(own, clamp(c * k, 0.0, 1.0), 1.0, smoothT(0.0, 0.15, u_amount));`,
  "depth-eclipse": `
  vec2 dir = vec2(u_dx, u_dy), n = vec2(-u_dy, u_dx);
  float reach = (abs(dir.x) * w + abs(dir.y) * h) / 2.0, across = (abs(n.x) * w + abs(n.y) * h) / 2.0, R = u_reveal > 0.5 ? max(u_size * h, across * 1.08) : u_size * h;
  float way = mix(-1.0, 1.0, u_k) * (reach + R * 1.02), bow = u_reveal > 0.5 ? 0.0 : -u_bend * h * cos(3.141592653589793 * (u_k - 0.5)); vec2 s = dir * way + n * bow;
  vec2 q = p + 0.5 - vec2(w, h) / 2.0 - s; float far = max(1e-3, length(q)), r = far / R, off = length(s), total = 1.0 - smoothT(0.0, R * 0.9 + 1.0, off); vec2 u = q / far;
  float facing = off > 0.5 ? -dot(u, s) / off : 1.0, rim = mix(smoothT(-0.35, 1.0, facing), 1.0, total), g = (0.75 + 0.5 * noise(vec2(u.x * 5.0 + 9.0, u.y * 5.0 + 9.0 + u_k * 3.0), u_seed)) * rim * u_glow;
  float thrown = 1.0 - smoothT(0.55, 1.45, length(q - s * 0.3) / R), dim = 1.0 - u_shadow * max(total * 0.75, thrown * 0.8);
  float halo = g * (0.55 * exp(-max(0.0, r - 1.0) * 7.0) + 0.5 * exp(-max(0.0, r - 1.0) * 45.0)), solid = 1.0; vec3 light = vec3(u_c0, u_c1, u_c2), c = own * dim + light * halo;
  if (u_reveal > 0.5 && dot(q, dir) < 0.0) { solid = 0.6 * u_shadow * thrown; c = vec3(0.0); }
  float inside = 1.0 - smoothT(1.0 - 1.5 / R, 1.0, r);
  if (inside > 0.0) {
    float z = sqrt(max(0.0, 1.0 - r * r)), rock = noise(vec2(u.x * r * 6.0 / (0.4 + z) + 20.0 + u_k * 4.0, u.y * r * 6.0 / (0.4 + z) + 20.0), u_seed + 1.0), edge = pow(min(1.0, r), 26.0) * g, k = 0.012 + 0.03 * rock * (0.3 + 0.7 * rim);
    c = mix(c * solid, vec3(k, k, k * 1.3) + light * edge, inside); solid = mix(solid, 1.0, inside); c /= max(solid, 1e-4);
  }
  return settle(own, clamp(c, 0.0, 1.0), solid, u_amount);`,
};

export const DEPTH_UNIFORMS = Object.fromEntries(DEPTH_EFFECT_TYPES.map((type) => [type, Object.keys(
  depthEffectUniforms(type, Object.fromEntries(DEPTH_EFFECT_SPECS[type].params.map((param) => [param.key, param.default]))),
)])) as unknown as Record<DepthEffectType, readonly string[]>;

export const DEPTH_GLSL = Object.fromEntries(DEPTH_EFFECT_TYPES.map((type) => [type, `${PRELUDE}
${HYPER_HELPERS}
${DEPTH_UNIFORMS[type].map((name) => `uniform float u_${name};`).join("\n")}
${SETTLE}
${EXTRA[type] ?? ""}
vec4 shade(vec2 p, vec3 own, float w, float h) {${BODY[type]}
}
void main() {
  vec2 p = pxPos();
  vec4 own = fetchPx(p), c = shade(p, own.rgb, u_resolution.x, u_resolution.y);
  fragColor = emit(c.rgb, own.a * c.a);
}
`])) as Record<DepthEffectType, string>;
