/** Fire, smoke and weather drawn in front of the shot. */
import { advanced, choice, clamp, colorOf, hash, mix, n, noise, num, rgb, seeded, seedOf, smooth, strength, TAU, timeOf, type HyperParts, type Pixel } from "./hyper-parts";

export const WEATHER_KINDS = ["fire", "embers", "smoke", "fog", "snow", "rain"] as const;
/** Four sizes of cloud on top of each other, each turned a little so that no grid shows. */
const cloud = (x: number, y: number, seed: number) => {
  let sum = 0, a = 0.5;
  for (let i = 0; i < 4; i++) { sum += noise(x, y, seed + i) * a; const nx = (x * 0.8 - y * 0.6) * 2.03 + 7.1, ny = (x * 0.6 + y * 0.8) * 2.03 + 3.7; x = nx; y = ny; a *= 0.5; }
  return sum / 0.9375;
};
const CLOUD = `
float cloud(vec2 q, float seed) {
  float sum = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { sum += noise(q, seed + float(i)) * a; q = vec2(q.x * 0.8 - q.y * 0.6, q.x * 0.6 + q.y * 0.8) * 2.03 + vec2(7.1, 3.7); a *= 0.5; }
  return sum / 0.9375;
}`;

export const LOOK_WEATHER: HyperParts = {
  label: "Fire, Smoke and Weather",
  description: "Flames, embers, smoke, fog, snow or rain in front of the shot",
  params: [
    strength(), choice("kind", "Kind", [["fire", "Fire"], ["embers", "Embers"], ["smoke", "Smoke"], ["fog", "Fog"], ["snow", "Snow"], ["rain", "Rain"]]), num("many", "How much", 0, 100, 1, 50, "%"), num("size", "Size", 20, 400, 1, 100, "%"), num("speed", "Speed", 0, 5, 0.05, 1), num("wind", "Wind", -100, 100, 1, 15, "%"),
    ...advanced(...rgb("tint", "Color of smoke, snow and rain", [235, 238, 242]), ...seeded),
  ],
  // Every movement starts again after hours, before the numbers get too large for a graphics card.
  uniforms: (p, amount) => ({ amount, kind: Math.max(0, WEATHER_KINDS.indexOf(String(p.kind) as "fire")), many: n(p, "many") / 100, size: Math.max(0.05, n(p, "size") / 100), t: (timeOf(p) * n(p, "speed")) % 4096, wind: n(p, "wind") / 100, ...colorOf(p, "tint", "c"), seed: seedOf(p) }),
  shade: (x, y, own, _fetch, w, h, u) => {
    const ax = (x + 0.5 - w / 2) / h, up = 1 - (y + 0.5) / h, sx = ax / u.size, sy = up / u.size;
    if (u.kind === 0) {
      // Tongues of fire: clouds stretched upward that rise fast and thin out with height.
      const lean = sx - up * u.wind * 0.7, bend = cloud(lean * 2.2, sy * 1.5 - u.t * 0.9, u.seed) - 0.5, f = cloud(lean * 4 + bend * 1.5, sy * 1.9 - u.t * 1.7 + bend, u.seed + 9), heat = clamp((f * 1.5 + 0.1 - up / (0.08 + u.many * 1.1)) * 1.5, 0, 1.2) * u.amount;
      return [own[0] + (1 - own[0]) * clamp(heat * 2.6, 0, 1), own[1] + (1 - own[1]) * clamp(heat * 2.2 - 0.62, 0, 1), own[2] + (1 - own[2]) * clamp(heat * 2 - 1.35, 0, 1)];
    }
    if (u.kind === 2) {
      const lean = sx - up * u.wind * 0.8, bend = cloud(lean * 1.3, sy * 1.2 - u.t * 0.16, u.seed) - 0.5, f = cloud(lean * 1.9 + bend * 1.8, sy * 1.6 - u.t * 0.3 + bend * 1.2, u.seed + 9), thick = smooth(0.62 - u.many * 0.45, 0.88 - u.many * 0.45, f + 0.16 - up * 0.26) * 0.95 * u.amount, light = 0.45 + 0.6 * f + bend * 0.5;
      return [mix(own[0], clamp(u.c0 * light, 0, 1), thick), mix(own[1], clamp(u.c1 * light, 0, 1), thick), mix(own[2], clamp(u.c2 * light, 0, 1), thick)];
    }
    if (u.kind === 3) {
      const f = cloud(sx * 0.9 - u.t * (0.05 + u.wind * 0.35), sy * 2.6 + u.t * 0.03, u.seed), g = cloud(sx * 1.7 - u.t * (0.03 + u.wind * 0.6) + 5, sy * 4 - u.t * 0.05, u.seed + 9), thick = clamp((0.25 + f * 0.7 + g * 0.45 - 0.2) * mix(1.15, 0.45, up) * u.many * 1.7, 0, 0.96) * u.amount;
      return [mix(own[0], u.c0, thick), mix(own[1], u.c1, thick), mix(own[2], u.c2, thick)];
    }
    const sum: Pixel = [0, 0, 0]; let cover = 0;
    for (let layer = 0; layer < 5; layer++) {
      const near = 1 - layer * 0.17, salt = u.seed + layer * 13, fall = u.kind === 1 ? -0.28 : u.kind === 4 ? 0.2 : 2.6;
      const cell = (u.kind === 1 ? 0.13 : u.kind === 4 ? 0.12 : 0.09) * u.size * near, tall = u.kind === 5 ? 7 : 1, drift = u.wind * (u.kind === 5 ? 0.35 * (1 - up) : u.t * 0.25 * near);
      const qx = (ax - drift) / cell + layer * 17.3, ix = Math.floor(qx), qy = ((1 - up) - u.t * fall * near) / (cell * tall) + layer * 9.1 + (u.kind === 5 ? hash(ix, layer, u.seed + 77) * 9 : 0), iy = Math.floor(qy);
      if (hash(ix, iy, salt) >= 0.06 + u.many * 0.94) continue;
      const roll = hash(ix, iy, salt + 1), turn = roll * TAU + u.t * (1.2 + roll * 1.6), dx = qx - ix - 0.5 - (hash(ix, iy, salt + 2) - 0.5) * 0.4 - (u.kind === 5 ? 0 : Math.sin(turn) * 0.13), dy = qy - iy - 0.5 - (hash(ix, iy, salt + 3) - 0.5) * 0.4 - (u.kind === 5 ? 0 : Math.cos(turn * 0.7) * 0.06);
      if (u.kind === 1) {
        const r = 0.035 + 0.05 * roll, d = Math.hypot(dx, dy), on = (1 - smooth(r * 0.5, r, d)) * 1.2 + Math.max(0, 1 - d / 0.3) ** 3 * 0.45, life = (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(turn * 3.1))) * (1.15 - up * 0.85) * near;
        sum[0] += on * life; sum[1] += on * life * (0.32 + 0.3 * roll); sum[2] += on * life * 0.08;
      } else if (u.kind === 4) {
        const r = 0.08 + 0.13 * roll; cover = 1 - (1 - cover) * (1 - (1 - smooth(r * 0.25, r, Math.hypot(dx, dy))) * (0.55 + 0.45 * near));
      } else {
        const len = 0.22 + 0.2 * roll; cover = 1 - (1 - cover) * (1 - (1 - smooth(0.012, 0.045, Math.abs(dx))) * smooth(-len, len * 0.6, dy) * (1 - smooth(len * 0.6, len, dy)) * 0.5 * near);
      }
    }
    if (u.kind === 1) return [0, 1, 2].map((k) => 1 - (1 - own[k]) * (1 - clamp(sum[k] * u.amount, 0, 1))) as Pixel;
    cover *= u.amount;
    return [mix(own[0], u.c0, cover), mix(own[1], u.c1, cover), mix(own[2], u.c2, cover)];
  },
  functions: CLOUD,
  body: `
  float ax = (p.x + 0.5 - w * 0.5) / h, up = 1.0 - (p.y + 0.5) / h, sx = ax / u_size, sy = up / u_size; int kind = int(u_kind);
  vec3 tint = vec3(u_c0, u_c1, u_c2);
  if (kind == 0) {
    float lean = sx - up * u_wind * 0.7, bend = cloud(vec2(lean * 2.2, sy * 1.5 - u_t * 0.9), u_seed) - 0.5, f = cloud(vec2(lean * 4.0 + bend * 1.5, sy * 1.9 - u_t * 1.7 + bend), u_seed + 9.0);
    float heat = clamp((f * 1.5 + 0.1 - up / (0.08 + u_many * 1.1)) * 1.5, 0.0, 1.2) * u_amount;
    return own + (1.0 - own) * clamp(vec3(heat * 2.6, heat * 2.2 - 0.62, heat * 2.0 - 1.35), 0.0, 1.0);
  }
  if (kind == 2) {
    float lean = sx - up * u_wind * 0.8, bend = cloud(vec2(lean * 1.3, sy * 1.2 - u_t * 0.16), u_seed) - 0.5, f = cloud(vec2(lean * 1.9 + bend * 1.8, sy * 1.6 - u_t * 0.3 + bend * 1.2), u_seed + 9.0);
    return mix(own, clamp(tint * (0.45 + 0.6 * f + bend * 0.5), 0.0, 1.0), smoothT(0.62 - u_many * 0.45, 0.88 - u_many * 0.45, f + 0.16 - up * 0.26) * 0.95 * u_amount);
  }
  if (kind == 3) {
    float f = cloud(vec2(sx * 0.9 - u_t * (0.05 + u_wind * 0.35), sy * 2.6 + u_t * 0.03), u_seed), g = cloud(vec2(sx * 1.7 - u_t * (0.03 + u_wind * 0.6) + 5.0, sy * 4.0 - u_t * 0.05), u_seed + 9.0);
    return mix(own, tint, clamp((0.25 + f * 0.7 + g * 0.45 - 0.2) * mix(1.15, 0.45, up) * u_many * 1.7, 0.0, 0.96) * u_amount);
  }
  vec3 sum = vec3(0.0); float cover = 0.0;
  for (int layer = 0; layer < 5; layer++) {
    float l = float(layer), near = 1.0 - l * 0.17, fall = kind == 1 ? -0.28 : kind == 4 ? 0.2 : 2.6; int salt = int(u_seed) + layer * 13;
    float cell = (kind == 1 ? 0.13 : kind == 4 ? 0.12 : 0.09) * u_size * near, tall = kind == 5 ? 7.0 : 1.0, drift = u_wind * (kind == 5 ? 0.35 * (1.0 - up) : u_t * 0.25 * near);
    float qx = (ax - drift) / cell + l * 17.3, ix = floor(qx), qy = ((1.0 - up) - u_t * fall * near) / (cell * tall) + l * 9.1 + (kind == 5 ? hashF(ix, l, int(u_seed) + 77) * 9.0 : 0.0), iy = floor(qy);
    if (hashF(ix, iy, salt) >= 0.06 + u_many * 0.94) continue;
    float roll = hashF(ix, iy, salt + 1), turn = roll * TAU + u_t * (1.2 + roll * 1.6);
    float dx = qx - ix - 0.5 - (hashF(ix, iy, salt + 2) - 0.5) * 0.4 - (kind == 5 ? 0.0 : sin(turn) * 0.13), dy = qy - iy - 0.5 - (hashF(ix, iy, salt + 3) - 0.5) * 0.4 - (kind == 5 ? 0.0 : cos(turn * 0.7) * 0.06);
    if (kind == 1) {
      float r = 0.035 + 0.05 * roll, d = length(vec2(dx, dy)), glow = max(0.0, 1.0 - d / 0.3), on = (1.0 - smoothT(r * 0.5, r, d)) * 1.2 + glow * glow * glow * 0.45;
      sum += vec3(1.0, 0.32 + 0.3 * roll, 0.08) * on * (0.35 + 0.65 * (0.5 + 0.5 * sin(turn * 3.1))) * (1.15 - up * 0.85) * near;
    } else if (kind == 4) {
      float r = 0.08 + 0.13 * roll;
      cover = 1.0 - (1.0 - cover) * (1.0 - (1.0 - smoothT(r * 0.25, r, length(vec2(dx, dy)))) * (0.55 + 0.45 * near));
    } else {
      float len = 0.22 + 0.2 * roll;
      cover = 1.0 - (1.0 - cover) * (1.0 - (1.0 - smoothT(0.012, 0.045, abs(dx))) * smoothT(-len, len * 0.6, dy) * (1.0 - smoothT(len * 0.6, len, dy)) * 0.5 * near);
    }
  }
  if (kind == 1) return 1.0 - (1.0 - own) * (1.0 - clamp(sum * u_amount, 0.0, 1.0));
  return mix(own, tint, cover * u_amount);`,
};
