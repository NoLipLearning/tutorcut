/** Heat colors over the whole picture, and the light of a broken signal: fine lines, sliding bars, soft blocks and a glowing line that draws itself. */
import { advanced, choice, clamp, colorOf, fract, GOLDEN, hash, luma, mix, n, noise, num, onlyWhen, point, rate, rgb, seeded, seedOf, smooth, softLuma, stepOf, strength, TAU, timeOf, toggle, type HyperParts, type HyperUniforms, type Pixel } from "./hyper-parts";

/** Sizes are thought out on a picture 540 lines tall. */
const LINES = 540;

// ---- Heat Map
export const HEAT_PALETTES = ["fire", "ice", "toxic", "violet", "gold", "steel"] as const;
const STOPS = [0, 0.12, 0.3, 0.45, 0.6, 0.74, 0.88, 1.22];
const RAMPS: readonly (readonly (readonly [number, number, number])[])[] = [
  [[14, 0, 2], [60, 6, 2], [175, 30, 0], [214, 72, 2], [244, 150, 8], [252, 214, 84], [255, 252, 205], [255, 255, 252]],
  [[0, 3, 16], [2, 14, 62], [4, 46, 150], [10, 96, 206], [44, 160, 240], [130, 214, 252], [214, 244, 255], [252, 255, 255]],
  [[1, 10, 3], [4, 42, 10], [12, 106, 16], [48, 160, 14], [126, 210, 20], [200, 240, 80], [240, 255, 190], [254, 255, 250]],
  [[10, 0, 20], [44, 4, 78], [110, 12, 150], [170, 26, 180], [226, 70, 176], [252, 146, 196], [255, 216, 232], [255, 252, 255]],
  [[12, 6, 2], [50, 28, 8], [112, 68, 18], [166, 110, 32], [212, 160, 60], [240, 206, 118], [254, 240, 196], [255, 254, 248]],
  [[4, 5, 8], [20, 24, 32], [56, 64, 80], [96, 108, 126], [142, 154, 170], [190, 200, 210], [230, 236, 242], [255, 255, 255]],
];
const heatColor = (v: number, palette: number): Pixel => {
  const ramp = RAMPS[palette];
  let out: Pixel = [ramp[0][0], ramp[0][1], ramp[0][2]];
  for (let i = 1; i < 8; i++) { const t = clamp((v - STOPS[i - 1]) / (STOPS[i] - STOPS[i - 1]), 0, 1); out = [mix(out[0], ramp[i][0], t), mix(out[1], ramp[i][1], t), mix(out[2], ramp[i][2], t)]; }
  return [out[0] / 255, out[1] / 255, out[2] / 255];
};
const heatOf = (l: number, u: HyperUniforms) => clamp((l - u.low) / Math.max(0.02, u.high - u.low), 0, 1) ** u.gamma * u.top;
const f = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);

export const LOOK_HEAT: HyperParts = {
  label: "Heat Map",
  description: "Dark to bright becomes one run of glowing colors: black, red, orange, yellow, white",
  params: [
    strength(), choice("palette", "Colors", [["fire", "Fire"], ["ice", "Ice"], ["toxic", "Toxic"], ["violet", "Violet"], ["gold", "Gold"], ["steel", "Steel"]]), num("heat", "Heat", 0, 100, 1, 50, "%"), num("glow", "Glow", 0, 100, 1, 40, "%"), num("detail", "Fine detail", 0, 100, 1, 25, "%"), num("grain", "Grain in the bright parts", 0, 100, 1, 10, "%"),
    ...advanced(num("low", "Black point", 0, 90, 1, 0, "%"), num("high", "White point", 10, 100, 1, 100, "%"), ...seeded),
  ],
  // At 50 the light of the picture is taken as it is; hotter lifts the dark parts and lets the bright ones burn out.
  uniforms: (p, amount) => ({ amount, palette: Math.max(0, HEAT_PALETTES.indexOf(String(p.palette) as "fire")), gamma: 2 ** ((50 - n(p, "heat")) / 40), top: 0.8 + n(p, "heat") * 0.0056, glow: n(p, "glow") / 100, detail: n(p, "detail") / 100, grain: n(p, "grain") / 100, low: n(p, "low") / 100, high: n(p, "high") / 100, frame: Math.floor(timeOf(p) * 24 + 1e-4) % 4096, seed: seedOf(p) }),
  shade: (x, y, own, fetch, _w, h, u) => {
    const s = h / LINES;
    let l = luma(own);
    if (u.detail > 0) l += (l - softLuma(fetch, x, y, 2.2 * s)) * u.detail * 4;
    let v = heatOf(l, u);
    if (u.grain > 0) v += (hash(x, y, u.seed + u.frame) - 0.5) * u.grain * 0.5 * smooth(0.25, 0.8, v);
    const c = heatColor(v, u.palette);
    if (u.glow > 0) {
      let near = 0, far = 0;
      for (let i = 0; i < 28; i++) {
        const at = Math.sqrt((i + 0.5) / 28), t = i * GOLDEN, k = Math.exp(-2 * at * at), cx = Math.cos(t) * at, cy = Math.sin(t) * at;
        near += Math.max(0, heatOf(luma(fetch(x + cx * 14 * s, y + cy * 14 * s)), u) - 0.6) * k; far += Math.max(0, heatOf(luma(fetch(x + cx * 62 * s, y + cy * 62 * s)), u) - 0.6) * k;
      }
      const g = (near * 1.1 + far * 1.7) / 12.2 * u.glow;
      for (let k = 0; k < 3; k++) c[k] = 1 - (1 - c[k]) * Math.exp(-g * RAMPS[u.palette][4][k] / 140);
    }
    return [mix(own[0], clamp(c[0], 0, 1), u.amount), mix(own[1], clamp(c[1], 0, 1), u.amount), mix(own[2], clamp(c[2], 0, 1), u.amount)];
  },
  functions: `
const float HEAT_AT[8] = float[8](${STOPS.map(f).join(", ")});
const vec3 HEAT[${RAMPS.length * 8}] = vec3[${RAMPS.length * 8}](${RAMPS.flat().map((c) => `vec3(${c.map(f).join(", ")})`).join(", ")});
vec3 heatColor(float v, int palette) {
  vec3 o = HEAT[palette * 8];
  for (int i = 1; i < 8; i++) o = mix(o, HEAT[palette * 8 + i], clamp((v - HEAT_AT[i - 1]) / (HEAT_AT[i] - HEAT_AT[i - 1]), 0.0, 1.0));
  return o / 255.0;
}
float heatOf(float l) { return pow(clamp((l - u_low) / max(0.02, u_high - u_low), 0.0, 1.0), u_gamma) * u_top; }`,
  body: `
  float s = h / 540.0, l = lum(own); int palette = int(u_palette);
  if (u_detail > 0.0) l += (l - softLum(p, 2.2 * s)) * u_detail * 4.0;
  float v = heatOf(l);
  if (u_grain > 0.0) v += (hashF(p.x, p.y, int(u_seed + u_frame)) - 0.5) * u_grain * 0.5 * smoothT(0.25, 0.8, v);
  vec3 c = heatColor(v, palette);
  if (u_glow > 0.0) {
    float near = 0.0, far = 0.0;
    for (int i = 0; i < 28; i++) {
      float at = sqrt((float(i) + 0.5) / 28.0), t = float(i) * 2.399963229728653, k = exp(-2.0 * at * at); vec2 o = vec2(cos(t), sin(t)) * at * s;
      near += max(0.0, heatOf(lumAt(p + o * 14.0)) - 0.6) * k; far += max(0.0, heatOf(lumAt(p + o * 62.0)) - 0.6) * k;
    }
    c = 1.0 - (1.0 - c) * exp(-(near * 1.1 + far * 1.7) / 12.2 * u_glow * HEAT[palette * 8 + 4] / 140.0);
  }
  return mix(own, clamp(c, 0.0, 1.0), u_amount);`,
};

// ---- Interference Lines
export const SIGNAL_SIDES = ["all", "left", "right", "top", "bottom", "patches"] as const;
const SIDES = choice("where", "Where", [["all", "Everywhere"], ["left", "Left"], ["right", "Right"], ["top", "Top"], ["bottom", "Bottom"], ["patches", "In patches"]]);
const sideOf = (p: Parameters<HyperParts["uniforms"]>[0]) => Math.max(0, SIGNAL_SIDES.indexOf(String(p.where) as "all"));
const region = (side: number, a: number, b: number, patch: number, reach: number): number =>
  side === 0 ? 1 : side === 5 ? smooth(0.62 - reach * 0.5, 0.78 - reach * 0.5, patch) : 1 - smooth(reach * 0.75, reach * 1.25 + 0.02, side === 1 ? a : side === 2 ? 1 - a : side === 3 ? b : 1 - b);
const REGION = `
float region(int side, vec2 at, float patchy, float reach) {
  if (side == 0) return 1.0;
  if (side == 5) return smoothT(0.62 - reach * 0.5, 0.78 - reach * 0.5, patchy);
  return 1.0 - smoothT(reach * 0.75, reach * 1.25 + 0.02, side == 1 ? at.x : side == 2 ? 1.0 - at.x : side == 3 ? at.y : 1.0 - at.y);
}`;
const hue = (v: number, k: number) => 0.15 + 0.85 * clamp(Math.abs(fract(v + (k === 0 ? 0 : k === 1 ? 2 / 3 : 1 / 3)) * 6 - 3) - 1, 0, 1);

export const LOOK_LINES: HyperParts = {
  label: "Interference Lines",
  description: "Fine bent lines in shimmering colors, as when a signal breaks up. Best for a frame or a few",
  params: [
    strength(), SIDES, num("reach", "How far in", 5, 100, 1, 45, "%"), num("space", "Space between lines", 25, 400, 1, 100, "%"), num("bend", "Bend", 0, 300, 1, 100, "%"), num("dashes", "Broken into dashes", 0, 100, 1, 60, "%"), num("hue", "Color", 0, 360, 1, 130, "°"), num("spread", "Many colors", 0, 100, 1, 35, "%"), num("wash", "Flat color behind", 0, 100, 1, 0, "%"),
    num("often", "How often", 0, 100, 1, 100, "%"), rate(24), toggle("darks", "Only in the dark parts", true),
    ...advanced(...rgb("one", "Behind, color 1", [51, 217, 242]), ...rgb("two", "Behind, color 2", [242, 184, 255]), num("turn", "Turn", -90, 90, 1, 0, "°"), ...seeded),
  ],
  uniforms: (p, amount) => {
    const step = stepOf(p), turn = n(p, "turn") / 360 * TAU;
    return { amount: hash(seedOf(p), step, 71) < n(p, "often") / 100 ? amount : 0, side: sideOf(p), reach: n(p, "reach") / 100, space: 9 * n(p, "space") / 100, bend: n(p, "bend") / 100, dashes: n(p, "dashes") / 100, hue: n(p, "hue") / 360, spread: n(p, "spread") / 100, wash: n(p, "wash") / 100, darks: p.darks === false ? 0 : 1, step: step % 4096, turnX: Math.cos(turn), turnY: Math.sin(turn), ...colorOf(p, "one", "a"), ...colorOf(p, "two", "b"), seed: seedOf(p) };
  },
  shade: (x, y, own, fetch, w, h, u) => {
    if (u.amount <= 0) return [own[0], own[1], own[2]];
    const s = LINES / h, qx = (x + 0.5) * s, qy = (y + 0.5) * s, X = qx * u.turnX + qy * u.turnY + 2000, Y = qy * u.turnX - qx * u.turnY + 2000;
    const slow = noise(X / 480, Y / 270, u.seed + 1), side = noise(X / 320, Y / 180, u.seed + 2), tint = noise(X / 190, Y / 160, u.seed + 3), wide = noise(X / 330, Y / 280, u.seed + 4);
    const ph = (X + (62 * Math.sin(Y / 95 + 3 * slow) + 68 * (side - 0.5)) * u.bend + u.step * 3) / u.space, line = clamp(Math.cos(TAU * fract(ph)) * 1.6 - 0.45, 0, 1);
    const cut = smooth(0.3, 0.55, fract(noise(X / 24, Y / 21, u.seed + 11 + u.step) * 0.7 + noise(X / 12, Y / 10, u.seed + 12 + u.step) * 0.3 + 0.2 * tint)), on = line * mix(1, cut, u.dashes);
    const dark = u.darks > 0 ? 1 - smooth(0.3, 0.68, softLuma(fetch, x, y, 5 / s)) * 0.95 : 1, m = region(u.side, (x + 0.5) / w, (y + 0.5) / h, noise(X / 240, Y / 180, u.seed + 21 + u.step) * 0.75 + noise(X / 110, Y / 90, u.seed + 22 + u.step) * 0.25, u.reach) * dark * u.amount;
    const color = u.hue + (tint - 0.5) * u.spread * 1.2 + (wide - 0.5) * u.spread * 0.5, behind = 0.3 * (line - 0.35), a = [u.a0, u.a1, u.a2], b = [u.b0, u.b1, u.b2], pale = [1, 0.9, 0.8];
    return [0, 1, 2].map((k) => clamp(mix(own[k], clamp(mix(a[k], b[k], slow) + behind * pale[k], 0, 1), m * u.wash) + m * on * hue(color, k) * (1 - 0.45 * u.wash), 0, 1)) as Pixel;
  },
  functions: `${REGION}
vec3 hueOf(float v) { return 0.15 + 0.85 * clamp(abs(fract(vec3(v, v + 0.6666667, v + 0.3333333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }`,
  body: `
  if (u_amount <= 0.0) return own;
  float s = 540.0 / h; vec2 q = (p + 0.5) * s; float X = q.x * u_turnX + q.y * u_turnY + 2000.0, Y = q.y * u_turnX - q.x * u_turnY + 2000.0;
  float slow = noise(vec2(X / 480.0, Y / 270.0), u_seed + 1.0), side = noise(vec2(X / 320.0, Y / 180.0), u_seed + 2.0), tint = noise(vec2(X / 190.0, Y / 160.0), u_seed + 3.0), wide = noise(vec2(X / 330.0, Y / 280.0), u_seed + 4.0);
  float ph = (X + (62.0 * sin(Y / 95.0 + 3.0 * slow) + 68.0 * (side - 0.5)) * u_bend + u_step * 3.0) / u_space, line = clamp(cos(TAU * fract(ph)) * 1.6 - 0.45, 0.0, 1.0);
  float cut = smoothT(0.3, 0.55, fract(noise(vec2(X / 24.0, Y / 21.0), u_seed + 11.0 + u_step) * 0.7 + noise(vec2(X / 12.0, Y / 10.0), u_seed + 12.0 + u_step) * 0.3 + 0.2 * tint)), on = line * mix(1.0, cut, u_dashes);
  float dark = u_darks > 0.0 ? 1.0 - smoothT(0.3, 0.68, softLum(p, 5.0 / s)) * 0.95 : 1.0;
  float m = region(int(u_side), (p + 0.5) / vec2(w, h), noise(vec2(X / 240.0, Y / 180.0), u_seed + 21.0 + u_step) * 0.75 + noise(vec2(X / 110.0, Y / 90.0), u_seed + 22.0 + u_step) * 0.25, u_reach) * dark * u_amount;
  vec3 back = clamp(mix(vec3(u_a0, u_a1, u_a2), vec3(u_b0, u_b1, u_b2), slow) + 0.3 * (line - 0.35) * vec3(1.0, 0.9, 0.8), 0.0, 1.0);
  return clamp(mix(own, back, m * u_wash) + m * on * hueOf(u_hue + (tint - 0.5) * u_spread * 1.2 + (wide - 0.5) * u_spread * 0.5) * (1.0 - 0.45 * u_wash), 0.0, 1.0);`,
};

// ---- Light Bars
export const LOOK_BARS: HyperParts = {
  label: "Light Bars",
  description: "Wide blurred bars of light slide over the shot, a little tilted",
  params: [
    strength(), num("many", "Bars", 1, 8, 1, 3), num("size", "Thickness", 1, 60, 0.5, 13, "%"), num("soft", "Softness", 1, 100, 1, 30, "%"), num("tilt", "Tilt", -90, 90, 0.5, 3, "°"), num("speed", "Slide", -5, 5, 0.05, 0.6), toggle("turns", "One color at a time", false), rate(12, "Color changes per second"),
    ...rgb("one", "Color 1", [41, 128, 160]), ...rgb("two", "Color 2", [86, 20, 168]),
    ...advanced(num("length", "Length", 10, 100, 1, 100, "%"), ...seeded),
  ],
  uniforms: (p, amount) => ({ amount, many: Math.round(n(p, "many")), size: n(p, "size") / 100, soft: n(p, "soft") / 100, tx: Math.cos(n(p, "tilt") / 360 * TAU), ty: Math.sin(n(p, "tilt") / 360 * TAU), move: (timeOf(p) * n(p, "speed")) % 4096, only: p.turns === true ? (stepOf(p) % 2) : -1, long: n(p, "length") / 100, ...colorOf(p, "one", "a"), ...colorOf(p, "two", "b"), seed: seedOf(p) }),
  shade: (x, y, own, _fetch, w, h, u) => {
    const ax = (x + 0.5 - w / 2) / h, ay = (y + 0.5 - h / 2) / h, along = ax * u.tx - ay * u.ty, across = ay * u.tx + ax * u.ty, reach = (w / h * Math.abs(u.ty) + Math.abs(u.tx)) / 2;
    const sum: Pixel = [0, 0, 0];
    for (let i = 0; i < u.many; i++) {
      if (u.only >= 0 && i % 2 !== u.only) continue;
      const roll = hash(i, 3, u.seed), half = u.size * (0.6 + 0.8 * hash(i, 4, u.seed)) / 2, edge = Math.max(0.004, half * u.soft * 2 + 0.05 * u.soft), room = reach + half + edge, at = (fract((i + roll) / u.many + u.move * (0.75 + 0.5 * hash(i, 5, u.seed))) * 2 - 1) * room;
      let on = smooth(-edge, edge, half - Math.abs(across - at));
      if (u.long < 1) { const wide = w / h, len = wide * u.long / 2, mid = (hash(i, 6, u.seed) - 0.5) * wide * (1 - u.long); on *= smooth(-edge, edge, len - Math.abs(along - mid)); }
      const k = on * (0.75 + 0.35 * hash(i, 7, u.seed)) * u.amount;
      if (i % 2 === 0) { sum[0] += u.a0 * k; sum[1] += u.a1 * k; sum[2] += u.a2 * k; } else { sum[0] += u.b0 * k; sum[1] += u.b1 * k; sum[2] += u.b2 * k; }
    }
    return [0, 1, 2].map((k) => 1 - (1 - clamp(own[k], 0, 1)) * (1 - clamp(sum[k], 0, 1))) as Pixel;
  },
  body: `
  vec2 at0 = (p + 0.5 - vec2(w, h) * 0.5) / h; float along = at0.x * u_tx - at0.y * u_ty, across = at0.y * u_tx + at0.x * u_ty, reach = (w / h * abs(u_ty) + abs(u_tx)) * 0.5;
  vec3 sum = vec3(0.0); int seed = int(u_seed);
  for (int i = 0; i < 8; i++) {
    if (i >= int(u_many)) break;
    if (u_only >= 0.0 && i % 2 != int(u_only)) continue;
    float roll = hashU(i, 3, seed), thick = u_size * (0.6 + 0.8 * hashU(i, 4, seed)) * 0.5, edge = max(0.004, thick * u_soft * 2.0 + 0.05 * u_soft), room = reach + thick + edge, at = (fract((float(i) + roll) / u_many + u_move * (0.75 + 0.5 * hashU(i, 5, seed))) * 2.0 - 1.0) * room;
    float on = smoothT(-edge, edge, thick - abs(across - at));
    if (u_long < 1.0) { float wide = w / h, len = wide * u_long * 0.5, mid = (hashU(i, 6, seed) - 0.5) * wide * (1.0 - u_long); on *= smoothT(-edge, edge, len - abs(along - mid)); }
    sum += (i % 2 == 0 ? vec3(u_a0, u_a1, u_a2) : vec3(u_b0, u_b1, u_b2)) * on * (0.75 + 0.35 * hashU(i, 7, seed)) * u_amount;
  }
  return 1.0 - (1.0 - clamp(own, 0.0, 1.0)) * (1.0 - clamp(sum, 0.0, 1.0));`,
};

// ---- Soft Color Blocks
const BLOCK_COLORS = [[0, 0.55, 0.12], [0.85, 0.03, 0.09], [0.06, 0.17, 0.9], [0, 0.5, 0.24], [0.55, 0.62, 0], [0, 0.55, 0.58]] as const;
export const LOOK_BLOCKS: HyperParts = {
  label: "Soft Color Blocks",
  description: "Blurred red, green and blue blocks, as from a broken screen, new ones every few frames",
  params: [
    strength(), num("many", "Blocks", 1, 24, 1, 12), SIDES, num("reach", "How far in", 5, 100, 1, 35, "%"), num("size", "Size", 10, 400, 1, 100, "%"), num("soft", "Softness", 0, 200, 1, 60, "%"), rate(12, "New blocks per second"),
    ...advanced(num("often", "How often", 0, 100, 1, 100, "%"), ...seeded),
  ],
  uniforms: (p, amount) => { const step = stepOf(p); return { amount: hash(seedOf(p), step, 72) < n(p, "often") / 100 ? amount : 0, many: Math.round(n(p, "many")), side: sideOf(p), reach: n(p, "reach") / 100, size: n(p, "size") / 100, soft: Math.max(0.002, n(p, "soft") / 100 * 0.055), step: step % 4096, seed: seedOf(p) }; },
  shade: (x, y, own, _fetch, w, h, u) => {
    const ax = (x + 0.5) / h, ay = (y + 0.5) / h, wide = w / h, sum: Pixel = [0, 0, 0];
    if (u.amount > 0) for (let i = 0; i < u.many; i++) {
      const salt = u.seed + u.step * 31, a = hash(i, 1, salt), b = hash(i, 2, salt), hw = (0.043 + 0.114 * hash(i, 3, salt)) * u.size / 2, hh = (0.028 + 0.128 * hash(i, 4, salt)) * u.size / 2;
      const cx = u.side === 1 ? a * u.reach : u.side === 2 ? 1 - a * u.reach : u.side === 5 ? hash(u.step, 9, u.seed) + (a - 0.5) * u.reach : a, cy = u.side === 3 ? b * u.reach : u.side === 4 ? 1 - b * u.reach : u.side === 5 ? hash(u.step, 10, u.seed) + (b - 0.5) * u.reach : b;
      const dx = Math.abs(ax - cx * wide), dy = Math.abs(ay - cy), e = u.soft * 2;
      if (dx > hw + e || dy > hh + e) continue;
      const on = (smooth(-e, e, hw - dx) - smooth(-e, e, -hw - dx)) * (smooth(-e, e, hh - dy) - smooth(-e, e, -hh - dy)) * u.amount, c = BLOCK_COLORS[Math.min(5, Math.floor(hash(i, 5, salt) * 6))];
      sum[0] += c[0] * on; sum[1] += c[1] * on; sum[2] += c[2] * on;
    }
    return [0, 1, 2].map((k) => 1 - (1 - clamp(own[k], 0, 1)) * (1 - clamp(sum[k], 0, 1))) as Pixel;
  },
  functions: `
const vec3 BLOCKS[6] = vec3[6](${BLOCK_COLORS.map((c) => `vec3(${c.map(f).join(", ")})`).join(", ")});`,
  body: `
  vec2 at = (p + 0.5) / h; float wide = w / h, e = u_soft * 2.0; vec3 sum = vec3(0.0); int side = int(u_side), salt = int(u_seed) + int(u_step) * 31;
  if (u_amount > 0.0) for (int i = 0; i < 24; i++) {
    if (i >= int(u_many)) break;
    float a = hashU(i, 1, salt), b = hashU(i, 2, salt), hw = (0.043 + 0.114 * hashU(i, 3, salt)) * u_size * 0.5, hh = (0.028 + 0.128 * hashU(i, 4, salt)) * u_size * 0.5;
    float cx = side == 1 ? a * u_reach : side == 2 ? 1.0 - a * u_reach : side == 5 ? hashU(int(u_step), 9, int(u_seed)) + (a - 0.5) * u_reach : a, cy = side == 3 ? b * u_reach : side == 4 ? 1.0 - b * u_reach : side == 5 ? hashU(int(u_step), 10, int(u_seed)) + (b - 0.5) * u_reach : b;
    float dx = abs(at.x - cx * wide), dy = abs(at.y - cy);
    if (dx > hw + e || dy > hh + e) continue;
    sum += BLOCKS[int(min(5.0, floor(hashU(i, 5, salt) * 6.0)))] * (smoothT(-e, e, hw - dx) - smoothT(-e, e, -hw - dx)) * (smoothT(-e, e, hh - dy) - smoothT(-e, e, -hh - dy)) * u_amount;
  }
  return 1.0 - (1.0 - clamp(own, 0.0, 1.0)) * (1.0 - clamp(sum, 0.0, 1.0));`,
};

// ---- Glow Line
export const GLOW_LINE_SHAPES = ["loops", "scribble", "arch", "beam", "own"] as const;
const POINTS = 8, SPANS = POINTS - 2, PIECES = 6, PARTS = SPANS * PIECES;
/** Eight points of its own, as shares of the frame: a soft S from corner to corner until someone moves them. */
const OWN_POINTS = [[8, 70], [20, 40], [32, 22], [44, 38], [54, 64], [66, 80], [80, 60], [92, 25]] as const;
const OWN_PARAMS = OWN_POINTS.flatMap(([x, y], i) => [num(`p${i}x`, `Point ${i + 1} across`, -50, 150, 0.1, x, "%"), num(`p${i}y`, `Point ${i + 1} down`, -50, 150, 0.1, y, "%")]);
/** The points one line is bent around, in heights of the picture from its middle. */
function guide(i: number, k: number, u: HyperUniforms, wide: number): [number, number] {
  const s = u.seed + i * 17, a = hash(k, 1, s), b = hash(k, 2, s), t = k / (POINTS - 1);
  let x: number, y: number;
  if (u.shape === 0) {
    const turn = hash(9, 3, s) * TAU + (hash(9, 4, s) < 0.5 ? -1 : 1) * k * (0.95 + 0.5 * a), r = 0.16 + 0.2 * b;
    x = Math.cos(turn) * r + (hash(9, 5, s) - 0.5) * 0.5 + (t - 0.5) * 0.35; y = Math.sin(turn) * r + (hash(9, 6, s) - 0.5) * 0.3;
  } else if (u.shape === 1) { x = (a - 0.5) * 1.1; y = (b - 0.5) * 0.85; }
  else if (u.shape === 2) { x = (t - 0.5) * (0.75 + 0.25 * hash(9, 3, s)) + (a - 0.5) * 0.1; y = 0.5 - Math.sin(t * Math.PI) * (0.8 + 0.2 * hash(9, 4, s)) + (b - 0.5) * 0.1; }
  else if (u.shape === 4) { x = u[`p${k}x`] * wide + (a - 0.5) * 0.12 * Math.min(i, 1); y = u[`p${k}y`] + (b - 0.5) * 0.12 * Math.min(i, 1); }
  else { const turn = ((i + 0.5) / u.many - 0.5) * 0.9, far = t * 1.9; x = Math.cos(turn) * far; y = Math.sin(turn) * far + (b - 0.5) * 0.05 * t; }
  x += (hash(k, 7 + i, u.seed + u.step) - 0.5) * u.wobble; y += (hash(k, 27 + i, u.seed + u.step) - 0.5) * u.wobble;
  return [(x * u.tx - y * u.ty) * u.size + u.cx, (y * u.tx + x * u.ty) * u.size + u.cy];
}
/** All lines as short straight parts: x, y, x, y, thickness at either end. The same for every point of a frame. */
const drawnLines = new WeakMap<HyperUniforms, Float64Array[]>();
function partsOf(u: HyperUniforms, wide: number): Float64Array[] {
  const kept = drawnLines.get(u);
  if (kept) return kept;
  const out: Float64Array[] = [];
  for (let i = 0; i < u.many; i++) {
    const done = clamp(u.drawn * (1 + (u.many - 1) * 0.6) - i * 0.6, 0, 1) * PARTS, parts: number[] = [], g = Array.from({ length: POINTS }, (_, k) => guide(i, k, u, wide));
    for (let j = 0; j < PARTS && j < done; j++) {
      const k = Math.floor(j / PIECES), at = (t: number) => { const a0 = (g[k][0] + g[k + 1][0]) / 2, a1 = (g[k][1] + g[k + 1][1]) / 2, b0 = (g[k + 1][0] + g[k + 2][0]) / 2, b1 = (g[k + 1][1] + g[k + 2][1]) / 2, m = 1 - t; return [a0 * m * m + g[k + 1][0] * 2 * m * t + b0 * t * t, a1 * m * m + g[k + 1][1] * 2 * m * t + b1 * t * t]; };
      const t0 = (j % PIECES) / PIECES, last = Math.min(1, done - j), a = at(t0), b = at(t0 + last / PIECES);
      parts.push(a[0], a[1], b[0], b[1], u.thick * mix(1, u.widen, j / PARTS), u.thick * mix(1, u.widen, (j + last) / PARTS));
    }
    out.push(Float64Array.from(parts));
  }
  drawnLines.set(u, out);
  return out;
}
const halo = (d: number, thick: number, s: number) => thick / Math.sqrt(thick * thick + 6.28 * s * s) * Math.exp(-0.5 * (d / s) ** 2);

export const LOOK_GLOW_LINE: HyperParts = {
  label: "Glow Line",
  description: "A bright line draws itself over the shot in loops, with a wide glow around it",
  params: [
    strength(), choice("shape", "Shape", [["loops", "Loops"], ["scribble", "Scribble"], ["arch", "Arch"], ["beam", "Beams"], ["own", "Own points"]]), num("many", "Lines", 1, 6, 1, 2), num("drawn", "Drawn", 0, 100, 1, 100, "%"), num("over", "Draws itself in", 0, 10, 0.05, 0.6, "s"), num("size", "Size", 10, 300, 1, 100, "%"), num("thick", "Thickness", 10, 1000, 1, 100, "%"), num("glow", "Glow", 0, 400, 1, 110, "%"),
    ...rgb("tint", "Glow color", [64, 115, 255]), ...rgb("far", "Outer glow color", [64, 90, 255]), ...point(50, 50), ...onlyWhen("shape", ["own"], ...OWN_PARAMS),
    ...advanced(num("widen", "Thickness at the end", 0, 1000, 1, 100, "%"), num("angle", "Turn", -180, 180, 1, 0, "°"), num("wobble", "Trembles", 0, 100, 1, 0, "%"), rate(12), ...seeded),
  ],
  uniforms: (p, amount) => ({ amount, shape: Math.max(0, GLOW_LINE_SHAPES.indexOf(String(p.shape) as "loops")), many: Math.round(n(p, "many")), drawn: n(p, "drawn") / 100 * (n(p, "over") > 0 ? Math.min(1, timeOf(p) / n(p, "over") + 0.02) : 1), size: n(p, "size") / 100, thick: 3.5 / LINES * n(p, "thick") / 100, widen: n(p, "widen") / 100, glow: n(p, "glow") / 100, wobble: n(p, "wobble") / 100 * 0.25, step: n(p, "wobble") > 0 ? stepOf(p) % 4096 : 0,
    tx: Math.cos(n(p, "angle") / 360 * TAU), ty: Math.sin(n(p, "angle") / 360 * TAU), cx: n(p, "centerX") / 100, cy: n(p, "centerY") / 100 - 0.5, ...colorOf(p, "tint", "a"), ...colorOf(p, "far", "b"), seed: seedOf(p), ...Object.fromEntries(OWN_PARAMS.map((spec) => [spec.key, n(p, spec.key) / 100 - 0.5])) }),
  shade: (x, y, own, _fetch, w, h, u) => {
    // The middle is a share of the width, so it is taken off here and the lines stay the same in every shape of picture.
    const ax = (x + 0.5 - u.cx * w) / h + u.cx, ay = (y + 0.5) / h - 0.5;
    let core = 0, near = 0, far = 0;
    for (const parts of partsOf(u, w / h)) {
      let best = 1e9, thick = 0;
      for (let j = 0; j < parts.length; j += 6) {
        const ex = parts[j + 2] - parts[j], ey = parts[j + 3] - parts[j + 1], px = ax - parts[j], py = ay - parts[j + 1], t = clamp((px * ex + py * ey) / Math.max(1e-9, ex * ex + ey * ey), 0, 1), half = mix(parts[j + 4], parts[j + 5], t) / 2, d = Math.hypot(px - ex * t, py - ey * t) - half;
        if (d < best) { best = d; thick = half * 2; }
      }
      if (best > 1) continue;
      const d = Math.max(0, best);
      core = Math.max(core, 1 - smooth(-0.8 / h, 0.8 / h, best)); near += 0.9 * halo(d, thick, 4 / LINES) + 1.3 * halo(d, thick, 14 / LINES); far += 2.2 * halo(d, thick, 50 / LINES);
    }
    const a = [u.a0, u.a1, u.a2], b = [u.b0, u.b1, u.b2];
    return [0, 1, 2].map((k) => 1 - (1 - clamp(own[k], 0, 1)) * Math.exp(-(near * a[k] + far * b[k]) * u.glow * 1.15 * u.amount) * (1 - core * (0.8 + 0.2 * a[k]) * u.amount)) as Pixel;
  },
  functions: `
vec2 guide(int i, int k, float wide) {
  int s = int(u_seed) + i * 17, shape = int(u_shape); float a = hashU(k, 1, s), b = hashU(k, 2, s), t = float(k) / 7.0; vec2 q;
  if (shape == 0) {
    float turn = hashU(9, 3, s) * TAU + (hashU(9, 4, s) < 0.5 ? -1.0 : 1.0) * float(k) * (0.95 + 0.5 * a), r = 0.16 + 0.2 * b;
    q = vec2(cos(turn) * r + (hashU(9, 5, s) - 0.5) * 0.5 + (t - 0.5) * 0.35, sin(turn) * r + (hashU(9, 6, s) - 0.5) * 0.3);
  } else if (shape == 1) q = vec2((a - 0.5) * 1.1, (b - 0.5) * 0.85);
  else if (shape == 2) q = vec2((t - 0.5) * (0.75 + 0.25 * hashU(9, 3, s)) + (a - 0.5) * 0.1, 0.5 - sin(t * 3.141592653589793) * (0.8 + 0.2 * hashU(9, 4, s)) + (b - 0.5) * 0.1);
  else if (shape == 4) { vec2 own[8] = vec2[8](${OWN_POINTS.map((_, i) => `vec2(u_p${i}x, u_p${i}y)`).join(", ")}); q = own[k] * vec2(wide, 1.0) + (vec2(a, b) - 0.5) * 0.12 * min(float(i), 1.0); }
  else { float turn = ((float(i) + 0.5) / u_many - 0.5) * 0.9, reach = t * 1.9; q = vec2(cos(turn) * reach, sin(turn) * reach + (b - 0.5) * 0.05 * t); }
  q += (vec2(hashU(k, 7 + i, int(u_seed) + int(u_step)), hashU(k, 27 + i, int(u_seed) + int(u_step))) - 0.5) * u_wobble;
  return vec2(q.x * u_tx - q.y * u_ty, q.y * u_tx + q.x * u_ty) * u_size + vec2(u_cx, u_cy);
}
float halo(float d, float thick, float s) { return thick / sqrt(thick * thick + 6.28 * s * s) * exp(-0.5 * (d / s) * (d / s)); }`,
  body: `
  vec2 at = vec2((p.x + 0.5 - u_cx * w) / h + u_cx, (p.y + 0.5) / h - 0.5); float core = 0.0, near = 0.0, far = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= int(u_many)) break;
    float done = clamp(u_drawn * (1.0 + (u_many - 1.0) * 0.6) - float(i) * 0.6, 0.0, 1.0) * ${f(PARTS)}, best = 1e9, thick = 0.0;
    if (done <= 0.0) continue;
    vec2 g0 = guide(i, 0, w / h), g1 = guide(i, 1, w / h);
    for (int k = 0; k < ${SPANS}; k++) {
      vec2 g2 = guide(i, k + 2, w / h), m0 = (g0 + g1) * 0.5, m1 = (g1 + g2) * 0.5, a = m0;
      for (int j = 0; j < ${PIECES}; j++) {
        float part = float(k * ${PIECES} + j); if (part >= done) break;
        float last = min(1.0, done - part), t = (float(j) + last) / ${f(PIECES)}, m = 1.0 - t; vec2 b = m0 * m * m + g1 * 2.0 * m * t + m1 * t * t, e = b - a, q = at - a;
        float on = clamp(dot(q, e) / max(1e-9, dot(e, e)), 0.0, 1.0), thin = u_thick * mix(1.0, u_widen, (part + last * on) / ${f(PARTS)}), d = length(q - e * on) - thin * 0.5;
        if (d < best) { best = d; thick = thin; }
        a = b;
      }
      g0 = g1; g1 = g2;
    }
    if (best > 1.0) continue;
    float d = max(0.0, best);
    core = max(core, 1.0 - smoothT(-0.8 / h, 0.8 / h, best)); near += 0.9 * halo(d, thick, ${4 / LINES}) + 1.3 * halo(d, thick, ${14 / LINES}); far += 2.2 * halo(d, thick, ${50 / LINES});
  }
  vec3 a = vec3(u_a0, u_a1, u_a2);
  return 1.0 - (1.0 - clamp(own, 0.0, 1.0)) * exp(-(near * a + far * vec3(u_b0, u_b1, u_b2)) * u_glow * 1.15 * u_amount) * (1.0 - core * (0.8 + 0.2 * a) * u_amount);`,
};
