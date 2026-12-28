/** Light looks: hits, stars on highlights, soft specks, a deep glow and film leaks. Each is written twice, for the processor and the graphics card. */
import { advanced, choice, clamp, colorOf, GOLDEN, hash, luma, mix, n, noise, num, rgb, seeded, seedOf, smooth, softPx, strength, TAU, timeOf, type HyperParts, type Pixel } from "./hyper-parts";
import type { ProEffectParamSpec, ResolvedProParams } from "./pro-effects";

export const every: ProEffectParamSpec = num("every", "Again every", 0, 20, 0.05, 0, "s", false);
/** Seconds since the last hit. */
export const since = (p: ResolvedProParams) => (n(p, "every") > 0 ? timeOf(p) % n(p, "every") : timeOf(p));
const screen = (own: readonly number[], light: readonly number[]): Pixel => [0, 1, 2].map((k) => 1 - (1 - clamp(own[k], 0, 1)) * (1 - clamp(light[k], 0, 1))) as Pixel;
/** How bright a light looks, also a colored one: neon red counts as much as white. */
const shine = (c: readonly number[]) => mix(luma(c), Math.max(c[0], c[1], c[2]), 0.6);
/** Every point measures at slightly different places, so few measurements do not show as steps. */
const JITTER = `float jitter = hashF(p.x, p.y, 77);`;
const SCREEN = `
float shineOf(vec3 c) { return mix(lum(c), max(c.r, max(c.g, c.b)), 0.6); }
vec3 screenOn(vec3 own, vec3 light) { return 1.0 - (1.0 - clamp(own, 0.0, 1.0)) * (1.0 - clamp(light, 0.0, 1.0)); }`;

export const LOOK_FLASH: HyperParts = {
  label: "Flash Hit",
  description: "A burst of light that fades away, once or again and again",
  params: [strength(), num("long", "How long", 0.05, 5, 0.05, 0.5, "s"), every, ...rgb("tint", "Color", [255, 244, 224]), seeded[0]],
  uniforms: (p, amount) => ({ power: amount * Math.exp((-4 * since(p)) / Math.max(0.01, n(p, "long"))), ...colorOf(p, "tint", "c") }),
  shade: (_x, _y, own, _f, _w, _h, u) => [u.c0, u.c1, u.c2].map((c, k) => own[k] * (1 + u.power * 2.4) * mix(1, c, u.power * 0.5) + c * u.power * u.power * 0.85) as Pixel,
  body: `
  vec3 c = vec3(u_c0, u_c1, u_c2);
  return own * (1.0 + u_power * 2.4) * mix(vec3(1.0), c, u_power * 0.5) + c * u_power * u_power * 0.85;`,
};

const STEPS = 24;
export const LOOK_GLINTS: HyperParts = {
  label: "Star Glints",
  description: "Bright spots sparkle with star rays",
  params: [
    strength(), num("points", "Points", 2, 8, 2, 4), num("long", "Ray length", 5, 600, 1, 140, "px"), num("level", "Starts at brightness", 0, 98, 1, 78, "%"), num("power", "Brightness", 0, 400, 5, 130, "%"),
    ...advanced(num("angle", "Angle", 0, 180, 1, 45, "°"), num("twinkle", "Twinkle", 0, 100, 1, 50, "%"), num("rainbow", "Rainbow", 0, 100, 1, 25, "%"), ...rgb("tint", "Color", [255, 255, 255]), ...seeded),
  ],
  uniforms: (p, amount) => ({ amount, arms: clamp(Math.round(n(p, "points") / 2), 1, 4), long: n(p, "long"), level: n(p, "level") / 100, power: n(p, "power") / 100, turn: (n(p, "angle") * TAU) / 360, twinkle: n(p, "twinkle") / 100, rainbow: n(p, "rainbow") / 100,
    ...colorOf(p, "tint", "c"), beat: (timeOf(p) * 2.3) % 1024, seed: seedOf(p) }),
  shade: (x, y, own, fetch, _w, h, u) => {
    const sum: Pixel = [0, 0, 0], jitter = hash(x, y, 77);
    for (let i = 0; i < u.arms; i++) {
      const a = u.turn + (i * Math.PI) / u.arms, cx = Math.cos(a), cy = Math.sin(a);
      for (let j = 1; j <= STEPS; j++) {
        const at = ((j - jitter) / STEPS) ** 1.4, d = u.long * at, fall = (1 - at) ** 2 + 0.02 * (1 - at), soft = (u.long / STEPS) * (0.3 + at * 0.7);
        for (let side = -1; side <= 1; side += 2) {
          const c = softPx(fetch, x + cx * d * side, y + cy * d * side, soft), lit = smooth(u.level, u.level + 0.22, shine(c)) * fall;
          for (let k = 0; k < 3; k++) sum[k] += c[k] * lit * mix(1, 1 + Math.cos(TAU * (at * 1.6 + k / 3)), u.rainbow);
        }
      }
    }
    const power = (u.power * u.amount * mix(1, 0.25 + 1.5 * noise((x / h) * 7, (y / h) * 7 + u.beat, u.seed), u.twinkle)) / 6.4;
    return screen(own, [sum[0] * power * u.c0, sum[1] * power * u.c1, sum[2] * power * u.c2]);
  },
  functions: SCREEN,
  body: `
  vec3 sum = vec3(0.0); ${JITTER}
  for (int i = 0; i < 4; i++) {
    if (float(i) >= u_arms) break;
    float a = u_turn + float(i) * 3.141592653589793 / u_arms; vec2 way = vec2(cos(a), sin(a));
    for (int j = 1; j <= ${STEPS}; j++) {
      float at = pow((float(j) - jitter) / ${STEPS}.0, 1.4), fall = (1.0 - at) * (1.0 - at) + 0.02 * (1.0 - at), soft_ = u_long / ${STEPS}.0 * (0.3 + at * 0.7);
      vec3 hue = mix(vec3(1.0), 1.0 + cos(TAU * (at * 1.6 + vec3(0.0, 1.0, 2.0) / 3.0)), u_rainbow);
      vec3 c = softPx(p + way * u_long * at, soft_), d = softPx(p - way * u_long * at, soft_);
      sum += (c * smoothT(u_level, u_level + 0.22, shineOf(c)) + d * smoothT(u_level, u_level + 0.22, shineOf(d))) * fall * hue;
    }
  }
  float shine = u_power * u_amount * mix(1.0, 0.25 + 1.5 * noise(vec2(p.x / h * 7.0, p.y / h * 7.0 + u_beat), u_seed), u_twinkle) / 6.4;
  return screenOn(own, sum * shine * vec3(u_c0, u_c1, u_c2));`,
};

export const LOOK_SPECKS: HyperParts = {
  label: "Light Specks",
  description: "Soft round lights drift in front of the shot, as if far out of focus",
  params: [
    strength(80), num("size", "Size", 4, 400, 1, 90, "px"), num("many", "How many", 0, 100, 1, 45, "%"), num("speed", "Speed", 0, 5, 0.05, 0.6), ...rgb("tint", "Color", [255, 196, 110]), ...rgb("other", "Second color", [120, 190, 255]),
    ...advanced(num("edge", "Bright edge", 0, 100, 1, 55, "%"), num("twinkle", "Twinkle", 0, 100, 1, 50, "%"), ...seeded),
  ],
  uniforms: (p, amount) => ({ amount, cell: Math.max(2, n(p, "size")) * 2.5, many: n(p, "many") / 100, t: (timeOf(p) * n(p, "speed")) % 4096, ...colorOf(p, "tint", "c"), ...colorOf(p, "other", "d"), edge: n(p, "edge") / 100, twinkle: n(p, "twinkle") / 100, seed: seedOf(p) }),
  shade: (x, y, own, _f, _w, _h, u) => {
    const light: Pixel = [0, 0, 0];
    for (let layer = 0; layer < 3; layer++) {
      const cell = u.cell * (1 - layer * 0.28), salt = u.seed + layer * 11, qx = x / cell + layer * 17.3 + u.t * 0.06 * (1 + layer * 0.4), qy = y / cell + layer * 9.1 - u.t * 0.09 * (1 + layer * 0.3), ix = Math.floor(qx), iy = Math.floor(qy);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const a = ix + i, b = iy + j;
        if (hash(a, b, salt) >= u.many) continue;
        const roll = hash(a, b, salt + 1), turn = roll * TAU + u.t * 0.7, dx = qx - a - 0.5 - (hash(a, b, salt + 2) - 0.5) * 0.6 - Math.sin(turn) * 0.12, dy = qy - b - 0.5 - (hash(a, b, salt + 3) - 0.5) * 0.6 - Math.cos(turn * 0.8) * 0.12;
        const r = 0.2 * (0.45 + 0.55 * roll), d = Math.hypot(dx, dy) / r, on = (1 - smooth(0.86, 1, d)) * mix(1, 0.35 + 0.65 * smooth(0.4, 0.95, d), u.edge) * mix(1, 0.5 + 0.5 * Math.sin(turn * 2.3), u.twinkle) * (0.3 + 0.35 * roll), hue = hash(a, b, salt + 4);
        light[0] += mix(u.c0, u.d0, hue) * on; light[1] += mix(u.c1, u.d1, hue) * on; light[2] += mix(u.c2, u.d2, hue) * on;
      }
    }
    return screen(own, [light[0] * u.amount, light[1] * u.amount, light[2] * u.amount]);
  },
  functions: SCREEN,
  body: `
  vec3 light = vec3(0.0);
  for (int layer = 0; layer < 3; layer++) {
    float l = float(layer), cell = u_cell * (1.0 - l * 0.28); int salt = int(u_seed) + layer * 11;
    vec2 q = vec2(p.x / cell + l * 17.3 + u_t * 0.06 * (1.0 + l * 0.4), p.y / cell + l * 9.1 - u_t * 0.09 * (1.0 + l * 0.3)), id = floor(q);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 c = id + vec2(float(i), float(j));
      if (hashF(c.x, c.y, salt) >= u_many) continue;
      float roll = hashF(c.x, c.y, salt + 1), turn = roll * TAU + u_t * 0.7;
      vec2 e = q - c - 0.5 - (vec2(hashF(c.x, c.y, salt + 2), hashF(c.x, c.y, salt + 3)) - 0.5) * 0.6 - vec2(sin(turn), cos(turn * 0.8)) * 0.12;
      float d = length(e) / (0.2 * (0.45 + 0.55 * roll));
      float on = (1.0 - smoothT(0.86, 1.0, d)) * mix(1.0, 0.35 + 0.65 * smoothT(0.4, 0.95, d), u_edge) * mix(1.0, 0.5 + 0.5 * sin(turn * 2.3), u_twinkle) * (0.3 + 0.35 * roll);
      light += mix(vec3(u_c0, u_c1, u_c2), vec3(u_d0, u_d1, u_d2), hashF(c.x, c.y, salt + 4)) * on;
    }
  }
  return screenOn(own, light * u_amount);`,
};

const GLOW = 96;
export const LOOK_GLOW: HyperParts = {
  label: "Deep Glow",
  description: "Light spills softly out of the bright parts, close by strong and far out weak",
  params: [
    strength(), num("size", "Glow size", 5, 800, 1, 220, "px"), num("power", "Brightness", 0, 400, 5, 110, "%"), num("level", "Starts at brightness", 0, 95, 1, 55, "%"), ...rgb("tint", "Color", [255, 255, 255]),
  ],
  uniforms: (p, amount) => ({ amount, size: n(p, "size"), power: n(p, "power") / 100, level: n(p, "level") / 100, ...colorOf(p, "tint", "c") }),
  shade: (x, y, own, fetch, _w, _h, u) => {
    const sum: Pixel = [0, 0, 0], jitter = hash(x, y, 77); let all = 0;
    for (let i = 0; i < GLOW; i++) {
      const at = ((i + jitter) / GLOW) ** 1.6, t = i * GOLDEN + jitter * TAU, k = (at + 0.02) / (0.03 + at * at * 3), c = softPx(fetch, x + Math.cos(t) * at * u.size, y + Math.sin(t) * at * u.size, u.size * at * 0.16), lit = smooth(u.level, u.level + 0.35, shine(c)) * k;
      for (let m = 0; m < 3; m++) sum[m] += c[m] * lit;
      all += k;
    }
    const k = (u.power * u.amount * 2.2) / all;
    return screen(own, [sum[0] * k * u.c0, sum[1] * k * u.c1, sum[2] * k * u.c2]);
  },
  functions: SCREEN,
  body: `
  vec3 sum = vec3(0.0); float all = 0.0; ${JITTER}
  for (int i = 0; i < ${GLOW}; i++) {
    float at = pow((float(i) + jitter) / ${GLOW}.0, 1.6), t = float(i) * 2.399963229728653 + jitter * TAU, k = (at + 0.02) / (0.03 + at * at * 3.0);
    vec3 c = softPx(p + vec2(cos(t), sin(t)) * at * u_size, u_size * at * 0.16);
    sum += c * smoothT(u_level, u_level + 0.35, shineOf(c)) * k; all += k;
  }
  return screenOn(own, sum * (u_power * u_amount * 2.2 / all) * vec3(u_c0, u_c1, u_c2));`,
};

export const LOOK_LEAK: HyperParts = {
  label: "Light Leak",
  description: "Warm light creeps in from the edges, as in an old camera",
  params: [
    strength(80), num("size", "Size", 10, 100, 1, 50, "%"), num("speed", "Speed", 0, 5, 0.05, 0.7), choice("side", "Comes from", [["all", "All sides"], ["left", "The left"], ["right", "The right"], ["top", "The top"]]),
    ...rgb("tint", "Color", [255, 90, 30]), ...rgb("heart", "Brightest color", [255, 220, 120]), ...seeded,
  ],
  uniforms: (p, amount) => ({ amount, size: n(p, "size") / 100, t: (timeOf(p) * n(p, "speed")) % 4096, side: Math.max(0, ["all", "left", "right", "top"].indexOf(String(p.side))), ...colorOf(p, "tint", "c"), ...colorOf(p, "heart", "d"), seed: seedOf(p) }),
  shade: (x, y, own, _f, w, h, u) => {
    const a = (x + 0.5) / w, b = (y + 0.5) / h, qx = x / h, qy = y / h, far = u.side === 1 ? a : u.side === 2 ? 1 - a : u.side === 3 ? b : Math.min(a, 1 - a, b, 1 - b) * 2;
    const cloud = noise(qx * 1.3 + u.t * 0.31, qy * 1.1 - u.t * 0.17, u.seed) * 0.65 + noise(qx * 2.9 - u.t * 0.23, qy * 2.3 + u.t * 0.29, u.seed + 1) * 0.35, on = smooth(0.25, 1.15, cloud * 1.1 + (1 - far / Math.max(0.05, u.size)) * 0.6), heart = smooth(0.45, 1, on);
    return screen(own, [u.c0, u.c1, u.c2].map((c, k) => mix(c, [u.d0, u.d1, u.d2][k], heart) * on * u.amount));
  },
  functions: SCREEN,
  body: `
  vec2 a = (p + 0.5) / vec2(w, h), q = p / h;
  float far = u_side > 2.5 ? a.y : u_side > 1.5 ? 1.0 - a.x : u_side > 0.5 ? a.x : min(min(a.x, 1.0 - a.x), min(a.y, 1.0 - a.y)) * 2.0;
  float cloud = noise(vec2(q.x * 1.3 + u_t * 0.31, q.y * 1.1 - u_t * 0.17), u_seed) * 0.65 + noise(vec2(q.x * 2.9 - u_t * 0.23, q.y * 2.3 + u_t * 0.29), u_seed + 1.0) * 0.35;
  float on = smoothT(0.25, 1.15, cloud * 1.1 + (1.0 - far / max(0.05, u_size)) * 0.6), heart = smoothT(0.45, 1.0, on);
  return screenOn(own, mix(vec3(u_c0, u_c1, u_c2), vec3(u_d0, u_d1, u_d2), heart) * on * u_amount);`,
};
