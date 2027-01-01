/** Two for hard-hitting edits: flying down a tunnel made of the picture, and lightning. */
import { advanced, clamp, colorOf, hash, mix, n, num, point, rate, rgb, seeded, seedOf, smooth, stepOf, strength, TAU, timeOf, type HyperParts, type HyperUniforms, type Pixel } from "./hyper-parts";

const lay = (a: readonly number[], b: readonly number[], t: number): Pixel => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

const BIT_LANES = 26;
/** Small lights between the viewer and the walls: they start tiny in the middle and get longer and bigger as they pass. */
const bitsAt = (qx: number, qy: number, r: number, u: HyperUniforms): number => {
  const lane = (Math.atan2(qy, qx) / TAU + 0.5) * BIT_LANES, far = Math.log(r * 2) * 2 - u.bitGo; let light = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const a = Math.floor(lane) + i, id = ((a % BIT_LANES) + BIT_LANES) % BIT_LANES, b = Math.floor(far) + j;
    if (hash(id, b, u.seed + 31) >= u.bits * 0.8) continue;
    const at = ((a + 0.15 + 0.7 * hash(id, b, u.seed + 32)) / BIT_LANES - 0.5) * TAU, pr = Math.exp((b + 0.15 + 0.7 * hash(id, b, u.seed + 33) + u.bitGo) / 2) / 2, dx = Math.cos(at), dy = Math.sin(at), along = qx * dx + qy * dy - pr, side = qy * dx - qx * dy;
    const size = u.bitSize * (0.15 + pr) * (0.4 + 0.9 * hash(id, b, u.seed + 34));
    light = Math.max(light, (1 - smooth(0.35, 1, Math.hypot(along / 3.5, side) / size)) * smooth(0.02, 0.12, pr) * (0.6 + 0.4 * hash(id, b, u.seed + 35)));
  }
  return light;
};

export const LOOK_TUNNEL: HyperParts = {
  label: "Fly Through",
  description: "The picture is stretched out from a point and rushes past, as if flying down a tunnel of it. Its colors stay",
  params: [
    strength(), ...point(50, 50), num("speed", "Speed", -8, 8, 0.05, 1.6), num("stretch", "Stretch", 0, 100, 1, 70, "%"), num("twist", "Twist", -360, 360, 1, 25, "°"), num("dark", "Dark in the middle", 0, 100, 1, 45, "%"), num("bits", "Bits flying past", 0, 100, 1, 0, "%"),
    ...advanced(num("bitSize", "Size of the bits", 10, 400, 1, 100, "%"), num("bitSpeed", "Speed of the bits", 0, 500, 1, 180, "%"), ...rgb("bit", "Bits", [255, 226, 180]), num("blur", "Motion blur", 0, 100, 1, 50, "%"), num("from", "Taken from", 5, 100, 1, 55, "%"), ...seeded),
  ],
  // The way there and back through the picture is one turn of two, so the ride never jumps.
  uniforms: (p, amount) => ({ amount, cx: n(p, "centerX") / 100, cy: n(p, "centerY") / 100, go: (timeOf(p) * n(p, "speed")) % 2, less: 1 - 0.92 * (n(p, "stretch") / 100), twist: (n(p, "twist") * Math.PI) / 180, dark: n(p, "dark") / 100, blur: (n(p, "blur") / 100) * 0.05 * Math.min(3, 0.6 + Math.abs(n(p, "speed"))), wide: n(p, "from") / 100, bits: n(p, "bits") / 100, bitSize: 0.02 * n(p, "bitSize") / 100, bitGo: (timeOf(p) * n(p, "speed") * n(p, "bitSpeed") / 100 * 2) % 4096, ...colorOf(p, "bit", "b"), seed: seedOf(p) }),
  shade: (x, y, own, fetch, w, h, u) => {
    const cx = u.cx * (w - 1), cy = u.cy * (h - 1), qx = (x - cx) / h, qy = (y - cy) / h, r = Math.max(1e-4, Math.hypot(qx, qy)), deep = Math.log(r * 2), a = Math.atan2(qy, qx) + deep * u.twist, dx = Math.cos(a), dy = Math.sin(a), c: Pixel = [0, 0, 0];
    for (let i = 0; i < 15; i++) {
      // Outward on the screen is backward through the picture: that is what makes it rush at the viewer.
      const v = deep * u.less - u.go + ((i - 7) / 7) * u.blur, turn = v - Math.floor(v / 2) * 2, at = (0.03 + 0.97 * smooth(0, 1, 1 - Math.abs(turn - 1))) * u.wide * h * 0.9;
      const got = fetch(clamp(cx + dx * at, 0, w - 1), clamp(cy + dy * at, 0, h - 1));
      c[0] += got[0] / 15; c[1] += got[1] / 15; c[2] += got[2] / 15;
    }
    const deepness = 1 - smooth(0, 0.02 + u.dark * 0.5, r), k = u.solid ? 1 : 1 - deepness * Math.min(1, u.dark * 1.6);
    const light = u.bits > 0 ? bitsAt(qx, qy, r, u) : 0;
    return lay(own, [u.b0, u.b1, u.b2].map((b, j) => 1 - (1 - clamp(c[j] * k, 0, 1)) * (1 - clamp(b * light, 0, 1))), u.amount);
  },
  functions: `
float bitsAt(vec2 q, float r) {
  float lane = (atan(q.y, q.x) / TAU + 0.5) * ${BIT_LANES}.0, far = log(r * 2.0) * 2.0 - u_bitGo, light = 0.0; int seed = int(u_seed);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    int a = int(floor(lane)) + i, id = ((a % ${BIT_LANES}) + ${BIT_LANES}) % ${BIT_LANES}, b = int(floor(far)) + j;
    if (hashU(id, b, seed + 31) >= u_bits * 0.8) continue;
    float at = ((float(a) + 0.15 + 0.7 * hashU(id, b, seed + 32)) / ${BIT_LANES}.0 - 0.5) * TAU, pr = exp((float(b) + 0.15 + 0.7 * hashU(id, b, seed + 33) + u_bitGo) / 2.0) / 2.0; vec2 d = vec2(cos(at), sin(at));
    float size = u_bitSize * (0.15 + pr) * (0.4 + 0.9 * hashU(id, b, seed + 34));
    light = max(light, (1.0 - smoothT(0.35, 1.0, length(vec2((dot(q, d) - pr) / 3.5, q.y * d.x - q.x * d.y)) / size)) * smoothT(0.02, 0.12, pr) * (0.6 + 0.4 * hashU(id, b, seed + 35)));
  }
  return light;
}`,
  body: `
  vec2 c = vec2(u_cx, u_cy) * (vec2(w, h) - 1.0), q = (p - c) / h; float r = max(1e-4, length(q)), deep = log(r * 2.0), a = atan(q.y, q.x) + deep * u_twist; vec2 way = vec2(cos(a), sin(a)); vec3 sum = vec3(0.0);
  for (int i = 0; i < 15; i++) {
    float v = deep * u_less - u_go + (float(i) - 7.0) / 7.0 * u_blur, turn = v - floor(v / 2.0) * 2.0, at = (0.03 + 0.97 * smoothT(0.0, 1.0, 1.0 - abs(turn - 1.0))) * u_wide * h * 0.9;
    sum += px(clamp(c + way * at, vec2(0.0), vec2(w, h) - 1.0)) / 15.0;
  }
  if (!solid) sum *= 1.0 - (1.0 - smoothT(0.0, 0.02 + u_dark * 0.5, r)) * min(1.0, u_dark * 1.6);
  if (u_bits > 0.0) sum = 1.0 - (1.0 - clamp(sum, 0.0, 1.0)) * (1.0 - clamp(vec3(u_b0, u_b1, u_b2) * bitsAt(q, r), 0.0, 1.0));
  return mix(own, sum, u_amount);`,
};

/** A line of straight pieces of five sizes: how far it is off its way at `t`. */
const jag = (t: number, salt: number, seed: number) => {
  let sum = 0, size = 0.5, often = 4;
  for (let o = 0; o < 5; o++) { const at = t * often + o * 17, i = Math.floor(at); sum += (mix(hash(i, salt + o, seed), hash(i + 1, salt + o, seed), at - i) - 0.5) * size; size *= 0.52; often *= 2.3; }
  return sum;
};
const offAt = (s: number, long: number, loose: boolean, salt: number, u: HyperUniforms) => {
  const soft = u.curl > 0 ? (Math.sin(s * 8 + hash(salt, 91, u.seed) * TAU) * 0.6 + Math.sin(s * 17 + hash(salt, 92, u.seed) * TAU) * 0.4) * u.curl : 0;
  return (jag(s, salt, u.seed) * u.rough + soft) * long * Math.min(1, (loose ? s : Math.min(s, 1 - s)) * 7);
};
/** How far a point is from a bolt, in picture heights, and how far along it that is. `loose` bolts are only held at their start. */
const near = (qx: number, qy: number, ax: number, ay: number, bx: number, by: number, u: HyperUniforms, loose: boolean, salt: number): [number, number] => {
  const lx = bx - ax, ly = by - ay, long = Math.max(1e-4, Math.hypot(lx, ly)), dx = lx / long, dy = ly / long, t = ((qx - ax) * dx + (qy - ay) * dy) / long, side = (qy - ay) * dx - (qx - ax) * dy, on = clamp(t, 0, 1);
  const off = (s: number) => offAt(s, long, loose, salt, u);
  const here = off(on), slope = (off(Math.min(1, on + 0.004)) - here) / (0.004 * long);
  return [Math.hypot((side - here) / Math.sqrt(1 + slope * slope), (t - on) * long), on];
};
export const LOOK_LIGHTNING: HyperParts = {
  label: "Lightning",
  description: "Lightning between two points, with branches and a new shape every few frames",
  params: [
    strength(), num("fromX", "From X", -20, 120, 0.5, 30, "%"), num("fromY", "From Y", -20, 120, 0.5, 0, "%"), num("toX", "To X", -20, 120, 0.5, 62, "%"), num("toY", "To Y", -20, 120, 0.5, 92, "%"), num("bolts", "Bolts", 1, 4, 1, 1), num("branches", "Branches", 0, 6, 1, 4),
    num("thick", "Thickness", 0.05, 4, 0.05, 0.45, "%"), num("glow", "Glow", 0, 100, 1, 55, "%"), ...rgb("tint", "Color", [110, 150, 255]), rate(12, "New shapes per second"),
    ...advanced(num("rough", "Jagged", 0, 100, 1, 50, "%"), num("curl", "Soft curves", 0, 100, 1, 0, "%"), num("outer", "Second color in the outer glow", 0, 100, 1, 0, "%"), ...rgb("far", "Second color", [150, 40, 255]), num("light", "Lights up the picture", 0, 100, 1, 25, "%"), ...seeded),
  ],
  uniforms: (p, amount) => {
    const step = stepOf(p) % 65536, seed = seedOf(p);
    return { amount: amount * (0.7 + 0.3 * hash(step, 5, seed)), ax: n(p, "fromX") / 100, ay: n(p, "fromY") / 100, bx: n(p, "toX") / 100, by: n(p, "toY") / 100, bolts: Math.round(n(p, "bolts")), branches: Math.round(n(p, "branches")), thick: n(p, "thick") / 200, glow: n(p, "glow") / 100, ...colorOf(p, "tint", "c"), rough: (n(p, "rough") / 100) * 0.5, curl: (n(p, "curl") / 100) * 0.22, outer: n(p, "outer") / 100, ...colorOf(p, "far", "f"), light: n(p, "light") / 100, seed: (seed * 31 + step * 7919) % 65536 };
  },
  shade: (x, y, own, _fetch, w, h, u) => {
    const wide = w / h, qx = (x + 0.5) / h, qy = (y + 0.5) / h; let core = 0, glow = 0, wideGlow = 0;
    const add = (d: number, thick: number, k: number) => {
      core = Math.max(core, (1 - smooth(thick * 0.6, thick * 1.25 + 0.6 / h, d)) * k);
      glow = Math.max(glow, u.glow * k * (Math.exp(-d / (0.006 + thick * 1.5)) * 0.75 + Math.exp(-d / (0.03 + u.glow * 0.06)) * 0.4)); wideGlow = Math.max(wideGlow, u.glow * k * Math.exp(-d / (0.03 + u.glow * 0.06)) * 0.4);
    };
    for (let b = 0; b < 4; b++) {
      if (b >= u.bolts) break;
      const salt = b * 100, ax = u.ax * wide + (b > 0 ? (hash(b, 1, u.seed) - 0.5) * 0.12 : 0), ay = u.ay, bx = u.bx * wide + (b > 0 ? (hash(b, 2, u.seed) - 0.5) * 0.3 : 0), by = u.by + (b > 0 ? (hash(b, 3, u.seed) - 0.5) * 0.2 : 0), power = b > 0 ? 0.75 : 1;
      const lx = bx - ax, ly = by - ay, long = Math.max(1e-4, Math.hypot(lx, ly));
      const [d] = near(qx, qy, ax, ay, bx, by, u, false, salt); add(d, u.thick * power, power);
      for (let i = 0; i < 6; i++) {
        if (i >= u.branches) break;
        const id = salt + 20 + i * 10, t = 0.08 + 0.75 * hash(id, 1, u.seed), off = offAt(t, long, false, salt, u), sx = ax + lx * t - (ly / long) * off, sy = ay + ly * t + (lx / long) * off;
        const turn = (hash(id, 2, u.seed) < 0.5 ? -1 : 1) * (0.3 + 0.6 * hash(id, 3, u.seed)), size = 0.16 + 0.3 * hash(id, 4, u.seed), c = Math.cos(turn) * size, s = Math.sin(turn) * size;
        const [e, on] = near(qx, qy, sx, sy, sx + lx * c - ly * s, sy + lx * s + ly * c, u, true, id), left = 1 - on * 0.85; add(e, u.thick * 0.6 * power * left, power * 0.8 * left);
      }
    }
    const lit = 1 + u.light * 0.6 * u.amount, second = [u.f0, u.f1, u.f2], share = u.outer * wideGlow / Math.max(1e-5, glow);
    return [u.c0, u.c1, u.c2].map((tint, k) => { const v = clamp(own[k] * lit + tint * u.light * 0.08 * u.amount * own[k], 0, 1), all = clamp((mix(tint, second[k], share) * glow + mix(tint, 1, 0.85) * core) * u.amount, 0, 1); return 1 - (1 - v) * (1 - all); }) as Pixel;
  },
  functions: `
float jag(float t, int salt, int seed) {
  float sum = 0.0, size = 0.5, often = 4.0;
  for (int o = 0; o < 5; o++) { float at = t * often + float(o) * 17.0; int i = int(floor(at)); sum += (mix(hashU(i, salt + o, seed), hashU(i + 1, salt + o, seed), at - floor(at)) - 0.5) * size; size *= 0.52; often *= 2.3; }
  return sum;
}
float offAt(float s, float long_, bool loose, int salt, int seed) {
  float soft = u_curl > 0.0 ? (sin(s * 8.0 + hashU(salt, 91, seed) * TAU) * 0.6 + sin(s * 17.0 + hashU(salt, 92, seed) * TAU) * 0.4) * u_curl : 0.0;
  return (jag(s, salt, seed) * u_rough + soft) * long_ * min(1.0, (loose ? s : min(s, 1.0 - s)) * 7.0); }
vec2 boltAt(vec2 q, vec2 a, vec2 b, bool loose, int salt, int seed) {
  float long_ = max(1e-4, length(b - a)); vec2 d = (b - a) / long_, e = q - a; float t = dot(e, d) / long_, side = e.y * d.x - e.x * d.y, on = clamp(t, 0.0, 1.0);
  float here = offAt(on, long_, loose, salt, seed), slope = (offAt(min(1.0, on + 0.004), long_, loose, salt, seed) - here) / (0.004 * long_);
  return vec2(length(vec2((side - here) / sqrt(1.0 + slope * slope), (t - on) * long_)), on);
}
vec3 boltLight(vec3 sofar, float d, float thick, float k, float h) {
  float far = u_glow * k * exp(-d / (0.03 + u_glow * 0.06)) * 0.4;
  return max(sofar, vec3((1.0 - smoothT(thick * 0.6, thick * 1.25 + 0.6 / h, d)) * k, u_glow * k * (exp(-d / (0.006 + thick * 1.5)) * 0.75) + far, far));
}`,
  body: `
  float wide = w / h; vec2 q = (p + 0.5) / h; vec3 all = vec3(0.0); int seed = int(u_seed);
  for (int b = 0; b < 4; b++) {
    if (float(b) >= u_bolts) break;
    int salt = b * 100; float power = b > 0 ? 0.75 : 1.0; vec2 from = vec2(u_ax * wide, u_ay), to = vec2(u_bx * wide, u_by);
    if (b > 0) { from.x += (hashU(b, 1, seed) - 0.5) * 0.12; to += vec2((hashU(b, 2, seed) - 0.5) * 0.3, (hashU(b, 3, seed) - 0.5) * 0.2); }
    vec2 l = to - from; float long_ = max(1e-4, length(l));
    all = boltLight(all, boltAt(q, from, to, false, salt, seed).x, u_thick * power, power, h);
    for (int i = 0; i < 6; i++) {
      if (float(i) >= u_branches) break;
      int id = salt + 20 + i * 10; float t = 0.08 + 0.75 * hashU(id, 1, seed); vec2 s = from + l * t + vec2(-l.y, l.x) / long_ * offAt(t, long_, false, salt, seed);
      float turn = (hashU(id, 2, seed) < 0.5 ? -1.0 : 1.0) * (0.3 + 0.6 * hashU(id, 3, seed)), size = 0.16 + 0.3 * hashU(id, 4, seed); vec2 e = vec2(cos(turn), sin(turn)) * size;
      vec2 got = boltAt(q, s, s + vec2(l.x * e.x - l.y * e.y, l.x * e.y + l.y * e.x), true, id, seed); float left = 1.0 - got.y * 0.85;
      all = boltLight(all, got.x, u_thick * 0.6 * power * left, power * 0.8 * left, h);
    }
  }
  vec3 tint = vec3(u_c0, u_c1, u_c2), v = clamp(own * (1.0 + u_light * 0.6 * u_amount) + tint * u_light * 0.08 * u_amount * own, 0.0, 1.0);
  return 1.0 - (1.0 - v) * (1.0 - clamp((mix(tint, vec3(u_f0, u_f1, u_f2), u_outer * all.z / max(1e-5, all.y)) * all.y + mix(tint, vec3(1.0), 0.85) * all.x) * u_amount, 0.0, 1.0));`,
};
