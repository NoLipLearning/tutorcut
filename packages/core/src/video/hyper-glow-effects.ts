/** Light drawn on top of the shot: glowing threads and grids, and a glow around words and cut-outs. Both reach past the edge of a clip with a see-through background. */
import { advanced, choice, clamp, colorOf, GOLDEN, hash, mix, n, num, rgb, seeded, seedOf, smooth, strength, TAU, timeOf, turnedLuma, type HyperParts, type Pixel } from "./hyper-parts";

/** Two lights together never pass white. */
const added = (own: readonly number[], light: readonly number[]): Pixel => [0, 1, 2].map((k) => 1 - (1 - clamp(own[k], 0, 1)) * Math.exp(-light[k])) as Pixel;

const MOST = 40;
export const HYPER_THREADS: HyperParts = {
  label: "Light Threads",
  description: "Glowing threads that slide over the shot, or a grid of thick and thin beams",
  params: [
    strength(), choice("pattern", "Pattern", [["threads", "Threads"], ["grid", "Grid"]]), num("count", "How many", 1, MOST, 1, 7, undefined, false), num("width", "Width", 0.5, 80, 0.5, 5, "px"), num("glow", "Glow size", 0, 400, 1, 60, "px"), ...rgb("tint", "Color", [255, 28, 22]),
    num("slide", "Slide", -200, 200, 1, 10, "%/s"), ...advanced(num("vary", "Thick and thin", 0, 100, 1, 65, "%"), num("depth", "Near and far", 0, 100, 1, 60, "%"), num("wave", "Wave", 0, 100, 1, 45, "%"), num("sway", "Sway speed", 0, 5, 0.05, 0.6), num("angle", "Direction", 0, 360, 1, 6, "°"),
      num("power", "Glow power", 0, 500, 5, 100, "%"), num("white", "White core", 0, 100, 1, 30, "%"), ...seeded),
  ],
  uniforms: (p, amount) => {
    const angle = (n(p, "angle") * TAU) / 360, pct = (key: string) => n(p, key) / 100;
    return { amount, grid: p.pattern === "grid" ? 1 : 0, count: clamp(Math.round(n(p, "count")), 1, MOST), width: Math.max(0.1, n(p, "width")), glow: n(p, "glow"), ...colorOf(p, "tint", "c"), slide: pct("slide") * timeOf(p), turn: timeOf(p) * n(p, "sway"), vary: pct("vary"), depth: pct("depth"),
      wave: pct("wave"), cos: Math.cos(angle), sin: Math.sin(angle), power: pct("power"), white: pct("white"), seed: seedOf(p) };
  },
  shade: (x, y, own, _fetch, w, h, u) => {
    const mx = x + 0.5 - w / 2, my = y + 0.5 - h / 2, span = Math.hypot(w, h);
    let core = 0, halo = 0;
    for (let i = 0; i < u.count * (1 + u.grid); i++) {
      const cross = i >= u.count, a = cross ? -mx * u.sin + my * u.cos : mx * u.cos + my * u.sin, b = cross ? mx * u.cos + my * u.sin : -mx * u.sin + my * u.cos;
      const near = hash(i, u.seed, 71) ** 1.6, place = (i % u.count + 0.5 + (hash(i, u.seed, 72) - 0.5) * 1.3) / u.count + u.slide * mix(1, 0.35 + near * 1.3, u.depth);
      const bend = (Math.sin((b / h) * (2 + hash(i, u.seed, 73) * 3.5) + hash(i, u.seed, 74) * TAU + u.turn) * 0.65 + Math.sin((b / h) * (6 + hash(i, u.seed, 75) * 4) + hash(i, u.seed, 76) * TAU - u.turn * 0.7) * 0.2) * u.wave * h * 0.16;
      const d = Math.abs(a - ((place - Math.floor(place)) * 1.2 - 0.6) * span - bend), thick = u.width * 0.5 * mix(1, 0.25 + near * 2.6, u.vary), light = mix(1, 0.4 + near * 0.9, u.depth);
      core += (1 - smooth(thick - 0.8, thick + 0.8, d)) * light;
      if (u.glow > 0) halo += Math.exp((-Math.max(0, d - thick) * 3.2) / (u.glow * mix(1, 0.4 + near, u.vary))) * light;
    }
    const lit = core * 2.2 + halo * 0.75 * u.power, heart = core * u.white * 1.6;
    return added(own, [u.c0, u.c1, u.c2].map((c) => (c * lit + heart) * u.amount));
  },
  body: `
  vec2 m = p + 0.5 - vec2(w, h) * 0.5; float span = length(vec2(w, h)), core = 0.0, halo = 0.0;
  int all = int(u_count), s = int(u_seed);
  for (int i = 0; i < ${MOST * 2}; i++) {
    if (float(i) >= u_count * (1.0 + u_grid)) break;
    bool cross_ = i >= all; vec2 across = vec2(u_cos, u_sin), down = vec2(-u_sin, u_cos);
    float a = dot(m, cross_ ? down : across), b = dot(m, cross_ ? across : down);
    float near = pow(hashU(i, s, 71), 1.6), place = (float(i % all) + 0.5 + (hashU(i, s, 72) - 0.5) * 1.3) / u_count + u_slide * mix(1.0, 0.35 + near * 1.3, u_depth);
    float bend = (sin(b / h * (2.0 + hashU(i, s, 73) * 3.5) + hashU(i, s, 74) * TAU + u_turn) * 0.65 + sin(b / h * (6.0 + hashU(i, s, 75) * 4.0) + hashU(i, s, 76) * TAU - u_turn * 0.7) * 0.2) * u_wave * h * 0.16;
    float d = abs(a - (fract(place) * 1.2 - 0.6) * span - bend), thick = u_width * 0.5 * mix(1.0, 0.25 + near * 2.6, u_vary), light = mix(1.0, 0.4 + near * 0.9, u_depth);
    core += (1.0 - smoothT(thick - 0.8, thick + 0.8, d)) * light;
    if (u_glow > 0.0) halo += exp(-max(0.0, d - thick) * 3.2 / (u_glow * mix(1.0, 0.4 + near, u_vary))) * light;
  }
  vec3 lit = (vec3(u_c0, u_c1, u_c2) * (core * 2.2 + halo * 0.75 * u_power) + core * u_white * 1.6) * u_amount;
  return 1.0 - (1.0 - clamp(own, 0.0, 1.0)) * exp(-lit);`,
};

export const HYPER_WORD_GLOW: HyperParts = {
  label: "Word Glow",
  description: "A white glow close to words or a cut-out, a wide colored one around it, and small sparks",
  params: [
    strength(), num("size", "Glow size", 5, 400, 1, 110, "px"), num("power", "Glow power", 0, 500, 5, 130, "%"), ...rgb("tint", "Color", [150, 50, 255]), num("white", "White glow", 0, 100, 1, 65, "%"), num("sparks", "Sparks", 0, 100, 1, 30, "%"),
    ...advanced(num("sparkSize", "Spark size", 1, 30, 0.5, 4, "px"), num("rate", "Sparks change per second", 0, 30, 1, 12), ...seeded),
  ],
  uniforms: (p, amount) => ({
    amount, size: Math.max(1, n(p, "size")), power: n(p, "power") / 100, ...colorOf(p, "tint", "c"), white: n(p, "white") / 100, sparks: n(p, "sparks") / 100, sparkSize: Math.max(0.5, n(p, "sparkSize")),
    step: Math.floor(timeOf(p) * n(p, "rate") + 1e-4), seed: seedOf(p),
  }),
  shade: (x, y, own, fetch, _w, _h, u) => {
    let near = 0, wide = 0, nears = 0, wides = 0;
    for (let i = 0; i < 72; i++) {
      const at = Math.sqrt((i + 0.5) / 72), t = i * GOLDEN, cx = Math.cos(t) * at, cy = Math.sin(t) * at, k = Math.exp(-2.6 * at * at), a = Math.cos(t * 1.7), b = Math.sin(t * 1.7);
      wide += turnedLuma(fetch, x + cx * u.size, y + cy * u.size, a * u.size * 0.13, b * u.size * 0.13) * k; wides += k;
      if (i % 2 === 0) { near += turnedLuma(fetch, x + cx * u.size * 0.24, y + cy * u.size * 0.24, a * u.size * 0.035, b * u.size * 0.035) * k; nears += k; }
    }
    near /= nears; wide /= wides;
    let spark = 0;
    if (u.sparks > 0) {
      const cell = u.sparkSize * 9, cx = Math.floor(x / cell), cy = Math.floor(y / cell), roll = hash(cx + u.step * 57, cy, u.seed + 81);
      if (roll < u.sparks * 0.7 * smooth(0.015, 0.16, near)) {
        // A thin bent wisp of light, thinner toward its ends, never leaving its own square.
        const px = x - (cx + 0.5) * cell, py = y - (cy + 0.5) * cell, turn = hash(cx, cy + u.step * 31, u.seed + 82) * TAU, a = px * Math.cos(turn) + py * Math.sin(turn), b = py * Math.cos(turn) - px * Math.sin(turn), r = u.sparkSize,
        along = Math.abs(a) / (r * (1.6 + 2.2 * hash(cx, cy, u.step + 83))), thin = r * 0.09 * (1 - along);
        spark = along >= 1 ? 0 : (1 - smooth(thin, thin + Math.max(0.9, r * 0.13), Math.abs(b - Math.sin(a / (r * 0.9) + roll * 90) * r * 0.55 * (1 - along * 0.6)))) * (1 - along * along);
      }
    }
    const soft = (1 - Math.exp(-wide * 5)) * u.power, close = near * 1.7 * u.white * u.power + spark * 1.8;
    return added(own, [u.c0, u.c1, u.c2].map((c) => (c * soft * 1.3 + close + soft * soft * 0.12) * u.amount));
  },
  functions: `
float turnedLum(vec2 p, vec2 a) { vec2 b = vec2(-a.y, a.x); return (lumAt(p) * 2.0 + lumAt(p + a) + lumAt(p - a) + lumAt(p + b) + lumAt(p - b)) / 6.0; }`,
  body: `
  float near = 0.0, wide = 0.0, nears = 0.0, wides = 0.0, spark = 0.0;
  for (int i = 0; i < 72; i++) {
    float at = sqrt((float(i) + 0.5) / 72.0), t = float(i) * 2.399963229728653, k = exp(-2.6 * at * at); vec2 c = vec2(cos(t), sin(t)) * at * u_size, a = vec2(cos(t * 1.7), sin(t * 1.7)) * u_size;
    wide += turnedLum(p + c, a * 0.13) * k; wides += k;
    if (i % 2 == 0) { near += turnedLum(p + c * 0.24, a * 0.035) * k; nears += k; }
  }
  near /= nears; wide /= wides;
  if (u_sparks > 0.0) {
    float cell = u_sparkSize * 9.0; vec2 c = floor(p / cell); float roll = hashU(int(c.x) + int(u_step) * 57, int(c.y), int(u_seed) + 81);
    if (roll < u_sparks * 0.7 * smoothT(0.015, 0.16, near)) {
      // A thin bent wisp of light, thinner toward its ends, never leaving its own square.
      vec2 q = p - (c + 0.5) * cell; float turn = hashU(int(c.x), int(c.y) + int(u_step) * 31, int(u_seed) + 82) * TAU, a = q.x * cos(turn) + q.y * sin(turn), b = q.y * cos(turn) - q.x * sin(turn), r = u_sparkSize, along = abs(a) / (r * (1.6 + 2.2 * hashU(int(c.x), int(c.y), int(u_step) + 83))), thin = r * 0.09 * (1.0 - along);
      spark = along >= 1.0 ? 0.0 : (1.0 - smoothT(thin, thin + max(0.9, r * 0.13), abs(b - sin(a / (r * 0.9) + roll * 90.0) * r * 0.55 * (1.0 - along * 0.6)))) * (1.0 - along * along);
    }
  }
  float soft = (1.0 - exp(-wide * 5.0)) * u_power, close = near * 1.7 * u_white * u_power + spark * 1.8;
  return 1.0 - (1.0 - clamp(own, 0.0, 1.0)) * exp(-(vec3(u_c0, u_c1, u_c2) * soft * 1.3 + close + soft * soft * 0.12) * u_amount);`,
};
