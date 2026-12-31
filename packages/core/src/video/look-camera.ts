/** Looks of a camera, a film or a screen: shake, mirrors, film, television, special cameras, water and glass. */
import { advanced, choice, clamp, colorOf, fract, GOLDEN, hash, luma, mix, n, noise, num, onlyWhen, rgb, seeded, seedOf, smooth, softPx, strength, TAU, timeOf, toggle, type Fetch, type HyperParts, type Pixel } from "./hyper-parts";
import { every, since } from "./look-light";
import type { ResolvedProParams } from "./pro-effects";

/** Past its edge the picture goes on as its own mirror image, so nothing turns black. */
const mirrored = (v: number, size: number) => { const m = Math.max(1, size - 1), r = v - Math.floor(v / (2 * m)) * 2 * m; return m - Math.abs(r - m); };
const mirrorPx = (fetch: Fetch, x: number, y: number, w: number, h: number) => fetch(mirrored(x, w), mirrored(y, h));
const MIRROR = `
vec3 mirrorPx(vec2 p) { vec2 m = max(vec2(1.0), u_resolution - 1.0), r = p - floor(p / (2.0 * m)) * 2.0 * m; return px(m - abs(r - m)); }`;
const lay = (a: readonly number[], b: readonly number[], t: number): Pixel => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

const pose = (p: ResolvedProParams, back: number, amount: number) => {
  const t = Math.max(0, since(p) - back), long = n(p, "long"), k = amount * (long > 0 ? Math.exp((-3.2 * t) / long) : 1), turns = (timeOf(p) - back + 1) * n(p, "rate"), at = p.steps === true ? Math.floor(turns + 1e-4) * 1.618 : turns, seed = seedOf(p), wave = (salt: number) => (noise(at, salt * 3.7, seed + salt) - 0.5) * 2;
  return [wave(31) * k * (n(p, "move") / 100), wave(32) * k * (n(p, "move") / 100), wave(33) * k * ((n(p, "spin") * Math.PI) / 180), 1 + k * (n(p, "zoom") / 100)] as const;
};
export const LOOK_SHAKE: HyperParts = {
  label: "Shake Hit",
  description: "The camera takes a blow: it shakes, turns and jumps closer, then calms down",
  params: [
    strength(), num("move", "Shake", 0, 50, 0.5, 9, "%"), num("spin", "Turn", 0, 90, 0.5, 5, "°"), num("zoom", "Jump closer", 0, 200, 1, 14, "%"), num("long", "How long (0 = always)", 0, 10, 0.05, 0.6, "s"), every,
    ...advanced(num("rate", "Shakes per second", 1, 30, 1, 14), num("blur", "Motion blur", 0, 100, 1, 60, "%"), toggle("steps", "Jump instead of glide", false), ...seeded),
  ],
  uniforms: (p, amount) => {
    const now = pose(p, 0, amount), last = pose(p, (n(p, "blur") / 100) * 0.03, amount);
    return { x0: now[0], y0: now[1], a0: now[2], z0: now[3], x1: last[0], y1: last[1], a1: last[2], z1: last[3] };
  },
  shade: (x, y, _own, fetch, w, h, u) => {
    const sum: Pixel = [0, 0, 0], qx = x + 0.5 - w / 2, qy = y + 0.5 - h / 2;
    for (let i = 0; i < 9; i++) {
      const t = i / 8, a = mix(u.a0, u.a1, t), z = mix(u.z0, u.z1, t), c = Math.cos(a), s = Math.sin(a), px = (qx * c + qy * s) / z, py = (qy * c - qx * s) / z;
      const got = mirrorPx(fetch, px + w / 2 - 0.5 - mix(u.x0, u.x1, t) * h, py + h / 2 - 0.5 - mix(u.y0, u.y1, t) * h, w, h);
      sum[0] += got[0] / 9; sum[1] += got[1] / 9; sum[2] += got[2] / 9;
    }
    return sum;
  },
  functions: MIRROR,
  body: `
  vec3 sum = vec3(0.0); vec2 q = p + 0.5 - vec2(w, h) * 0.5;
  for (int i = 0; i < 9; i++) {
    float t = float(i) / 8.0, a = mix(u_a0, u_a1, t), z = mix(u_z0, u_z1, t), c = cos(a), s = sin(a);
    sum += mirrorPx(vec2(q.x * c + q.y * s, q.y * c - q.x * s) / z + vec2(w, h) * 0.5 - 0.5 - mix(vec2(u_x0, u_y0), vec2(u_x1, u_y1), t) * h) / 9.0;
  }
  return sum;`,
};

/** Goes a little too far and comes back, as a photo that lands. */
const land = (t: number) => { const p = clamp(t, 0, 1) - 1; return 1 + 2.4 * p * p * p + 1.4 * p * p; };
export const LOOK_PHOTO: HyperParts = {
  label: "Photo",
  description: "With a flash the shot becomes a printed photo that lies on a blurred copy of itself",
  params: [
    strength(), num("size", "Photo size", 20, 100, 1, 72, "%"), num("turn", "Turn", -45, 45, 0.5, -5, "°"), num("border", "Border", 0, 15, 0.1, 3, "%"), num("takes", "How long it takes", 0, 3, 0.05, 0.45, "s"), num("flash", "Flash", 0, 100, 1, 90, "%"),
    ...advanced(num("blur", "Blur behind", 0, 100, 1, 45, "%"), num("dark", "Darker behind", 0, 100, 1, 45, "%"), num("shadow", "Shadow", 0, 100, 1, 60, "%"), ...rgb("tint", "Border color", [250, 248, 242]), seeded[0]),
  ],
  uniforms: (p, amount) => {
    const t = Math.max(0, timeOf(p)), long = n(p, "takes"), e = (long > 0 ? land(t / long) : 1) * amount;
    return { ...colorOf(p, "tint", "c"), on: Math.min(1, Math.max(0, e)), size: mix(1, n(p, "size") / 100, e), turn: ((n(p, "turn") * Math.PI) / 180) * e, border: (n(p, "border") / 100) * Math.min(1, Math.max(0, e)), flash: (n(p, "flash") / 100) * amount * Math.exp(-t * 7), blur: (n(p, "blur") / 100) * 0.12, dark: n(p, "dark") / 100, shadow: n(p, "shadow") / 100 };
  },
  shade: (x, y, _own, fetch, w, h, u) => {
    const qx = x + 0.5 - w / 2, qy = y + 0.5 - h / 2, c = Math.cos(u.turn), s = Math.sin(u.turn), px = (qx * c + qy * s) / u.size, py = (qy * c - qx * s) / u.size;
    // How far outside the picture and its border, in pixels of the frame.
    const out = Math.max(Math.abs(px) - w / 2, Math.abs(py) - h / 2) * u.size, edge = (u.border * h), low = 0.02 * h, sx = Math.max(0, Math.abs(px + (low * s) / u.size) - w / 2) * u.size - edge, sy = Math.max(0, Math.abs(py - (low * c) / u.size) - h / 2) * u.size - edge;
    const shade = 1 - u.shadow * u.on * (1 - smooth(-0.01 * h, 0.05 * h, Math.hypot(Math.max(0, sx), Math.max(0, sy)) + Math.min(0, Math.max(sx, sy))));
    const far = [0, 0, 0], bx = x + (w / 2 - x) * 0.12, by = y + (h / 2 - y) * 0.12, r = u.blur * h + 1;
    for (let i = 0; i < 24; i++) { const at = Math.sqrt((i + 0.5) / 24) * r, a = i * GOLDEN, got = softPx(fetch, bx + Math.cos(a) * at, by + Math.sin(a) * at, r * 0.22); for (let k = 0; k < 3; k++) far[k] += got[k] / 24; }
    const near = fetch(clamp(px + w / 2 - 0.5, 0, w - 1), clamp(py + h / 2 - 0.5, 0, h - 1));
    const inside = 1 - smooth(-0.5, 0.5, out), card = 1 - smooth(-0.5, 0.5, out - edge), tint = [u.c0, u.c1, u.c2];
    return [0, 1, 2].map((k) => { const v = mix(mix(far[k] * (1 - u.dark * u.on) * shade, tint[k], card), near[k], inside); return v + (1 - v) * u.flash; }) as Pixel;
  },
  body: `
  vec2 half_ = vec2(w, h) * 0.5, q = p + 0.5 - half_; float c = cos(u_turn), s = sin(u_turn);
  vec2 l = vec2(q.x * c + q.y * s, q.y * c - q.x * s) / u_size, o = abs(l) - half_;
  float edge = u_border * h, low = 0.02 * h, outside = max(o.x, o.y) * u_size;
  vec2 f = max(vec2(0.0), abs(l + vec2(low * s, -low * c) / u_size) - half_) * u_size - edge;
  float shade = 1.0 - u_shadow * u_on * (1.0 - smoothT(-0.01 * h, 0.05 * h, length(max(vec2(0.0), f)) + min(0.0, max(f.x, f.y))));
  vec2 b = p + (half_ - p) * 0.12; float r = u_blur * h + 1.0; vec3 back = vec3(0.0);
  for (int i = 0; i < 24; i++) back += softPx(b + vec2(cos(float(i) * 2.399963229728653), sin(float(i) * 2.399963229728653)) * sqrt((float(i) + 0.5) / 24.0) * r, r * 0.22) / 24.0;
  back *= (1.0 - u_dark * u_on) * shade;
  vec3 near = px(clamp(l + half_ - 0.5, vec2(0.0), vec2(w - 1.0, h - 1.0)));
  vec3 v = mix(mix(back, vec3(u_c0, u_c1, u_c2), 1.0 - smoothT(-0.5, 0.5, outside - edge)), near, 1.0 - smoothT(-0.5, 0.5, outside));
  return v + (1.0 - v) * u_flash;`,
};

export const LOOK_KALEIDO: HyperParts = {
  label: "Kaleidoscope",
  description: "The shot folds into mirrors, endless tiles or an endless tunnel of itself",
  params: [
    strength(), choice("kind", "Kind", [["star", "Kaleidoscope"], ["tiles", "Mirror tiles"], ["tunnel", "Endless tunnel"]]), num("many", "How many", 2, 24, 1, 6), num("speed", "Speed", -5, 5, 0.05, 0.5), num("angle", "Angle", 0, 360, 1, 0, "°"),
    num("zoom", "Zoom", 20, 400, 1, 100, "%"), num("centerX", "Center X", 0, 100, 0.5, 50, "%"), num("centerY", "Center Y", 0, 100, 0.5, 50, "%"), seeded[0],
  ],
  uniforms: (p, amount) => {
    const kind = Math.max(0, ["star", "tiles", "tunnel"].indexOf(String(p.kind))), move = timeOf(p) * n(p, "speed"), turn = (n(p, "angle") * Math.PI) / 180;
    return { amount, kind, many: Math.max(2, Math.round(n(p, "many"))), move: kind === 2 ? fract(move * 0.4) : kind === 1 ? (move * 0.1) % 2 : 0, turn: kind === 0 ? (turn + move * 0.5) % TAU : turn % TAU, zoom: Math.max(0.05, n(p, "zoom") / 100), cx: n(p, "centerX") / 100, cy: n(p, "centerY") / 100 };
  },
  shade: (x, y, own, fetch, w, h, u) => {
    const mx = u.cx * (w - 1), my = u.cy * (h - 1), qx = (x - mx) / h, qy = (y - my) / h, c = Math.cos(u.turn), s = Math.sin(u.turn);
    let ax: number, ay: number;
    if (u.kind === 0) {
      const r = Math.hypot(qx, qy) / u.zoom, seg = TAU / u.many, a = Math.atan2(qy, qx) - u.turn, f = Math.abs(a - Math.floor(a / seg) * seg - seg / 2) + u.turn * 0.5;
      ax = r * Math.cos(f); ay = r * Math.sin(f);
    } else if (u.kind === 1) {
      const k = (u.many * 0.5) / u.zoom;
      ax = (qx * c + qy * s) * k + (u.move * w) / h; ay = (qy * c - qx * s) * k;
    } else {
      // Every frame holds the next smaller one, and all of them grow.
      const step = 1 + 6 / u.many, rx = (qx * c + qy * s) / u.zoom, ry = (qy * c - qx * s) / u.zoom, m = Math.max(1e-5, Math.max((Math.abs(rx) * h) / w, Math.abs(ry)) * 2), v = Math.log(m) / Math.log(step) - u.move, k = step ** (fract(v) - 1) / m;
      ax = rx * k; ay = ry * k;
    }
    // The tunnel shows the whole frame each time, so it is measured from the middle of the picture.
    return lay(own, u.kind === 2 ? mirrorPx(fetch, (w - 1) / 2 + ax * (h - 1), (h - 1) / 2 + ay * (h - 1), w, h) : mirrorPx(fetch, mx + ax * h, my + ay * h, w, h), u.amount);
  },
  functions: MIRROR,
  body: `
  vec2 m = vec2(u_cx, u_cy) * vec2(w - 1.0, h - 1.0), q = (p - m) / h, a; float c = cos(u_turn), s = sin(u_turn);
  vec2 r = vec2(q.x * c + q.y * s, q.y * c - q.x * s);
  if (u_kind < 0.5) {
    float far = length(q) / u_zoom, seg = TAU / u_many, t = (abs(q.x) + abs(q.y) < 1e-9 ? 0.0 : atan(q.y, q.x)) - u_turn, f = abs(t - floor(t / seg) * seg - seg * 0.5) + u_turn * 0.5;
    a = far * vec2(cos(f), sin(f));
  } else if (u_kind < 1.5) a = r * (u_many * 0.5 / u_zoom) + vec2(u_move * w / h, 0.0);
  else {
    float grow = 1.0 + 6.0 / u_many; r /= u_zoom;
    float edge = max(1e-5, max(abs(r.x) * h / w, abs(r.y)) * 2.0), v = log(edge) / log(grow) - u_move;
    a = r * (pow(grow, fract(v) - 1.0) / edge);
  }
  return mix(own, u_kind > 1.5 ? mirrorPx((vec2(w, h) - 1.0) * 0.5 + a * (h - 1.0)) : mirrorPx(m + a * h), u_amount);`,
};

export const LOOK_FILM: HyperParts = {
  label: "Film",
  description: "One effect for the look of film: grain, soft red around lights, film colors, and dust and scratches for old film",
  params: [
    strength(), choice("tone", "Colors", [["film", "Film"], ["faded", "Faded"], ["sepia", "Sepia"], ["gray", "Black and white"]]), num("grain", "Grain", 0, 100, 1, 35, "%"), num("halo", "Red around lights", 0, 100, 1, 35, "%"), num("dust", "Dust", 0, 100, 1, 0, "%"), num("scratches", "Scratches", 0, 100, 1, 0, "%"),
    ...advanced(num("wobble", "Wobble", 0, 100, 1, 8, "%"), num("flicker", "Flicker", 0, 100, 1, 8, "%"), num("edges", "Dark edges", 0, 100, 1, 25, "%"), num("rate", "Pictures per second", 4, 30, 1, 24), ...seeded),
  ],
  uniforms: (p, amount) => {
    const step = Math.floor(timeOf(p) * n(p, "rate") + 1e-4) % 65536, seed = seedOf(p), roll = (salt: number) => hash(step, salt, seed) - 0.5;
    return { amount, tone: Math.max(0, ["film", "faded", "sepia", "gray"].indexOf(String(p.tone))), grain: n(p, "grain") / 100, halo: n(p, "halo") / 100, dust: n(p, "dust") / 100, scratches: n(p, "scratches") / 100,
      ox: roll(1) * (n(p, "wobble") / 100) * 0.012, oy: roll(2) * (n(p, "wobble") / 100) * 0.02, gain: 1 + roll(3) * (n(p, "flicker") / 100) * 0.5, edges: n(p, "edges") / 100, step, seed };
  },
  shade: (x, y, own, fetch, w, h, u) => {
    const qx = x + u.ox * h * u.amount, qy = y + u.oy * h * u.amount, got = fetch(qx, qy);
    let red = 0;
    if (u.halo > 0) for (let i = 0; i < 16; i++) { const t = i * 2.399963229728653, r = h * 0.03 * Math.sqrt((i + 0.5) / 16); red += smooth(0.62, 0.95, luma(softPx(fetch, qx + Math.cos(t) * r, qy + Math.sin(t) * r, h * 0.003))) / 16; }
    const curve = (v: number) => mix(v, v * v * (3 - 2 * v), 0.35), glow = red * u.halo * (1 - luma(got) * 0.6);
    let c: Pixel = [curve(clamp(got[0], 0, 1)) + glow * 0.55, curve(clamp(got[1], 0, 1)) + glow * 0.16, curve(clamp(got[2], 0, 1)) + glow * 0.05];
    const l = luma(c);
    if (u.tone === 0) c = [c[0] * 1.03 + 0.012, c[1] * 1.0 + 0.012 * (1 - l), c[2] * 0.95 + 0.03 * (1 - l)];
    else if (u.tone === 1) c = [mix(l, c[0], 0.62) * 0.82 + 0.13, mix(l, c[1], 0.62) * 0.8 + 0.1, mix(l, c[2], 0.62) * 0.72 + 0.1];
    else if (u.tone === 2) c = [l * 1.02 + 0.05, l * 0.86 + 0.025, l * 0.64 + 0.01];
    else c = [l, l, l];
    const cell = Math.max(1, h / 620), g = noise(x / cell, y / cell, u.seed + u.step * 7 + 100) + noise(x / cell / 2.1 + 31, y / cell / 2.1, u.seed + u.step * 7 + 101) - 1, rough = g * u.grain * 0.42 * (0.35 + 0.65 * (1 - Math.abs(2 * l - 1)));
    let mark = 0;
    if (u.dust > 0) {
      const size = h * 0.16, ix = Math.floor(x / size), iy = Math.floor(y / size), salt = u.seed + u.step * 13;
      if (hash(ix, iy, salt + 40) < u.dust * 0.45) {
        const px = x / size - ix - 0.25 - 0.5 * hash(ix, iy, salt + 41), py = y / size - iy - 0.25 - 0.5 * hash(ix, iy, salt + 42), kind = hash(ix, iy, salt + 43), a = kind * 40, r = 0.018 + 0.05 * kind * kind;
        const bx = px * Math.cos(a) + py * Math.sin(a), by = (py * Math.cos(a) - px * Math.sin(a) + Math.sin(bx * 22) * 0.012) * (kind > 0.6 ? 5 : 1.3);
        mark = (1 - smooth(r * 0.7, r, Math.hypot(bx, by))) * (kind > 0.35 ? 0.85 : -0.8);
      }
    }
    if (u.scratches > 0) for (let i = 0; i < 4; i++) {
      const beat = Math.floor(u.step / (5 + i * 3)), at = hash(i, beat, u.seed + 60), sway = (noise(y / h * 3, i * 7 + u.step * 0.2, u.seed + 61) - 0.5) * 0.006;
      if (hash(i, beat, u.seed + 62) < u.scratches) mark += (1 - smooth(0.0004, 0.0013, Math.abs((x + 0.5) / w - at - sway))) * (0.25 + 0.45 * noise((y / h) * 9, u.step, u.seed + 63 + i));
    }
    const ex = ((x + 0.5) / w - 0.5) * 2, ey = ((y + 0.5) / h - 0.5) * 2, dark = 1 - u.edges * smooth(0.5, 1.7, ex * ex + ey * ey) * 0.95;
    return lay(own, c.map((v) => (v * u.gain + rough) * dark + mark) as Pixel, u.amount);
  },
  body: `
  vec2 q = p + vec2(u_ox, u_oy) * h * u_amount; vec3 got = px(q); float red = 0.0;
  if (u_halo > 0.0) for (int i = 0; i < 16; i++) { float t = float(i) * 2.399963229728653, r = h * 0.03 * sqrt((float(i) + 0.5) / 16.0); red += smoothT(0.62, 0.95, lum(softPx(q + vec2(cos(t), sin(t)) * r, h * 0.003))) / 16.0; }
  vec3 v = clamp(got, 0.0, 1.0), c = mix(v, v * v * (3.0 - 2.0 * v), 0.35) + red * u_halo * (1.0 - lum(got) * 0.6) * vec3(0.55, 0.16, 0.05); float l = lum(c);
  if (u_tone < 0.5) c = c * vec3(1.03, 1.0, 0.95) + vec3(0.012, 0.012 * (1.0 - l), 0.03 * (1.0 - l));
  else if (u_tone < 1.5) c = mix(vec3(l), c, 0.62) * vec3(0.82, 0.8, 0.72) + vec3(0.13, 0.1, 0.1);
  else if (u_tone < 2.5) c = l * vec3(1.02, 0.86, 0.64) + vec3(0.05, 0.025, 0.01);
  else c = vec3(l);
  float cell = max(1.0, h / 620.0), g = noise(p / cell, u_seed + u_step * 7.0 + 100.0) + noise(p / cell / 2.1 + vec2(31.0, 0.0), u_seed + u_step * 7.0 + 101.0) - 1.0, rough = g * u_grain * 0.42 * (0.35 + 0.65 * (1.0 - abs(2.0 * l - 1.0))), mark = 0.0;
  if (u_dust > 0.0) {
    float size = h * 0.16; vec2 id = floor(p / size); int salt = int(u_seed) + int(u_step) * 13;
    if (hashF(id.x, id.y, salt + 40) < u_dust * 0.45) {
      vec2 e = p / size - id - 0.25 - 0.5 * vec2(hashF(id.x, id.y, salt + 41), hashF(id.x, id.y, salt + 42)); float kind = hashF(id.x, id.y, salt + 43), a = kind * 40.0, r = 0.018 + 0.05 * kind * kind;
      float bx = e.x * cos(a) + e.y * sin(a), by = (e.y * cos(a) - e.x * sin(a) + sin(bx * 22.0) * 0.012) * (kind > 0.6 ? 5.0 : 1.3);
      mark = (1.0 - smoothT(r * 0.7, r, length(vec2(bx, by)))) * (kind > 0.35 ? 0.85 : -0.8);
    }
  }
  if (u_scratches > 0.0) for (int i = 0; i < 4; i++) {
    int beat = int(u_step) / (5 + i * 3), s = int(u_seed); float at = hashU(i, beat, s + 60), sway = (noise(vec2(p.y / h * 3.0, float(i) * 7.0 + u_step * 0.2), u_seed + 61.0) - 0.5) * 0.006;
    if (hashU(i, beat, s + 62) < u_scratches) mark += (1.0 - smoothT(0.0004, 0.0013, abs((p.x + 0.5) / w - at - sway))) * (0.25 + 0.45 * noise(vec2(p.y / h * 9.0, u_step), u_seed + 63.0 + float(i)));
  }
  vec2 e = ((p + 0.5) / vec2(w, h) - 0.5) * 2.0; float dark = 1.0 - u_edges * smoothT(0.5, 1.7, dot(e, e)) * 0.95;
  return mix(own, (c * u_gain + rough) * dark + mark, u_amount);`,
};

// Picture lines too fine for the frame would turn into broad false stripes, so there they fade to an even gray.
export const LOOK_TV: HyperParts = {
  label: "Old TV",
  description: "A television from the fifties, or one that is losing its signal",
  params: [
    strength(), num("bulge", "Curved glass", 0, 100, 1, 55, "%"), num("lines", "Picture lines", 0, 100, 1, 45, "%"), num("snow", "Snow", 0, 100, 1, 18, "%"), num("tear", "Breaking up", 0, 100, 1, 15, "%"), num("roll", "Rolling", 0, 5, 0.05, 0), num("gray", "Black and white", 0, 100, 1, 100, "%"),
    ...advanced(num("ghost", "Double picture", 0, 100, 1, 25, "%"), num("rate", "Pictures per second", 4, 30, 1, 24), ...seeded),
  ],
  uniforms: (p, amount) => ({ amount, bulge: n(p, "bulge") / 100, lines: n(p, "lines") / 100, snow: n(p, "snow") / 100, tear: n(p, "tear") / 100, roll: fract(timeOf(p) * n(p, "roll")), gray: n(p, "gray") / 100, ghost: n(p, "ghost") / 100, step: Math.floor(timeOf(p) * n(p, "rate") + 1e-4) % 65536, seed: seedOf(p) }),
  shade: (x, y, own, fetch, w, h, u) => {
    const nx = ((x + 0.5) / w) * 2 - 1, ny = ((y + 0.5) / h) * 2 - 1, bx = nx * (1 + u.bulge * 0.16 * ny * ny), by = ny * (1 + u.bulge * 0.2 * nx * nx), edge = Math.max(Math.abs(bx), Math.abs(by)), inside = 1 - smooth(0.985, 1.005, edge);
    const v = by * 0.5 + 0.5 + u.roll, line = v - Math.floor(v), torn = smooth(0.55, 0.8, noise(line * 5, u.step * 0.31, u.seed)) * u.tear, slip = (noise(line * 60, u.step, u.seed + 1) - 0.5) * torn * 0.4 + (noise(line * 9, u.step * 0.7, u.seed + 2) - 0.5) * u.tear * 0.03;
    const sx = (bx * 0.5 + 0.5 + slip) * w - 0.5, sy = line * h - 0.5, a = fetch(sx, sy), b = fetch(sx - w * 0.022, sy), l = luma(a);
    const bar = u.roll > 0 ? smooth(0, 0.03, line) * (1 - smooth(0.97, 1, line)) : 1, cell = Math.max(1, h / 420), dots = hash(Math.floor(x / cell / 2), Math.floor(y / cell), u.seed + u.step * 5 + 9) - 0.5, wave = 0.5 + 0.5 * Math.cos((TAU * (y + 0.5) * 220) / h) * smooth(1.8, 3, h / 220);
    const c = [0, 1, 2].map((k) => {
      const plain = mix(mix(a[k], l * [0.96, 1, 1.04][k], u.gray) * bar, luma(b) * [0.96, 1, 1.04][k], u.ghost * 0.4);
      return ((plain * 1.18 + dots * (u.snow + torn * 0.5) * 0.9) * (1 - u.lines * 0.55 * wave) * (1 - 0.45 * smooth(0.35, 1.9, bx * bx + by * by)) + 0.015) * inside;
    });
    return lay(own, c, u.amount);
  },
  body: `
  vec2 m = (p + 0.5) / vec2(w, h) * 2.0 - 1.0, b = m * (1.0 + u_bulge * vec2(0.16, 0.2) * m.yx * m.yx); float inside = 1.0 - smoothT(0.985, 1.005, max(abs(b.x), abs(b.y)));
  float line = fract(b.y * 0.5 + 0.5 + u_roll), torn = smoothT(0.55, 0.8, noise(vec2(line * 5.0, u_step * 0.31), u_seed)) * u_tear, slip = (noise(vec2(line * 60.0, u_step), u_seed + 1.0) - 0.5) * torn * 0.4 + (noise(vec2(line * 9.0, u_step * 0.7), u_seed + 2.0) - 0.5) * u_tear * 0.03;
  vec2 s = vec2((b.x * 0.5 + 0.5 + slip) * w - 0.5, line * h - 0.5); vec3 a = px(s), tint = vec3(0.96, 1.0, 1.04);
  float bar = u_roll > 0.0 ? smoothT(0.0, 0.03, line) * (1.0 - smoothT(0.97, 1.0, line)) : 1.0, cell = max(1.0, h / 420.0), dots = hashF(floor(p.x / cell / 2.0), floor(p.y / cell), int(u_seed) + int(u_step) * 5 + 9) - 0.5, wave = 0.5 + 0.5 * cos(TAU * fract((p.y + 0.5) * 220.0 / h)) * smoothT(1.8, 3.0, h / 220.0);
  vec3 plain = mix(mix(a, lum(a) * tint, u_gray) * bar, lumAt(s - vec2(w * 0.022, 0.0)) * tint, u_ghost * 0.4);
  return mix(own, ((plain * 1.18 + dots * (u_snow + torn * 0.5) * 0.9) * (1.0 - u_lines * 0.55 * wave) * (1.0 - 0.45 * smoothT(0.35, 1.9, dot(b, b))) + 0.015) * inside, u_amount);`,
};

const HEAT = [[0.02, 0, 0.12], [0.25, 0, 0.55], [0.8, 0.05, 0.45], [1, 0.45, 0.05], [1, 0.85, 0.2], [1, 1, 0.92]] as const;
const heat = (v: number): Pixel => { const at = clamp(v, 0, 1) * 4.9999, i = Math.floor(at); return lay(HEAT[i], HEAT[i + 1], at - i); };
/** Lines of a viewfinder or a crosshair at a point, counted in picture heights from the middle: how white, how red. */
const marksAt = (qx: number, qy: number, w: number, h: number, kind: number, blink: number): [number, number] => {
  const box = (x: number, y: number, cx: number, cy: number, hx: number, hy: number) => 1 - smooth(-0.5, 0.5, Math.max(Math.abs(x - cx) - hx, Math.abs(y - cy) - hy) * h);
  const ax = Math.abs(qx), ay = Math.abs(qy), thin = Math.max(0.0016, 0.6 / h), side = (w / h) * 0.5;
  if (kind !== 1)
    return [Math.max(1 - smooth(-0.5, 0.5, (Math.abs(Math.hypot(qx, qy) - 0.17) - thin) * h), box(ax, ay, 0.125, 0, 0.095, thin), box(ax, ay, 0, 0.125, thin, 0.095), box(qx, qy, 0, 0, 0.0025, 0.0025)) * 0.9, 0];
  const cx = side - 0.125, cy = -0.395;
  return [Math.max(
    box(ax, ay, side - 0.105, 0.44, 0.045 + thin, thin), box(ax, ay, side - 0.06, 0.395, thin, 0.045 + thin), box(qx, qy, 0, 0, 0.02, thin), box(qx, qy, 0, 0, thin, 0.02),
    // A battery, nearly full.
    box(qx, qy, cx, cy, 0.032, 0.015) * (1 - box(qx, qy, cx, cy, 0.032 - thin * 2, 0.015 - thin * 2)), box(qx, qy, cx - 0.007, cy, 0.019, 0.009), box(qx, qy, cx + 0.0355, cy, 0.0025, 0.006),
  ) * 0.9, (1 - smooth(-0.5, 0.5, (Math.hypot(qx - 0.1 + side, qy + 0.395) - 0.0125) * h)) * blink];
};

export const LOOK_VIEW: HyperParts = {
  label: "Special Camera",
  description: "The shot as seen by night vision, a heat camera, an X-ray, a security camera or through a viewfinder",
  params: [
    strength(), choice("kind", "Camera", [["night", "Night vision"], ["heat", "Heat camera"], ["xray", "X-ray"], ["security", "Security camera"], ["plain", "Plain camera"]]), choice("marks", "Marks on the picture", [["none", "None"], ["finder", "Viewfinder"], ["aim", "Crosshair"]]), num("gain", "Brightness", 20, 400, 1, 100, "%"), num("noise", "Noise", 0, 100, 1, 35, "%"), num("lines", "Lines", 0, 100, 1, 30, "%"), num("edges", "Dark edges", 0, 100, 1, 50, "%"), ...seeded,
  ],
  uniforms: (p, amount) => ({ amount, kind: Math.max(0, ["night", "heat", "xray", "security", "plain"].indexOf(String(p.kind))), marks: Math.max(0, ["none", "finder", "aim"].indexOf(String(p.marks))), blink: fract(timeOf(p)) < 0.6 ? 1 : 0, gain: n(p, "gain") / 100, noise: n(p, "noise") / 100, lines: n(p, "lines") / 100, edges: n(p, "edges") / 100, step: Math.floor(timeOf(p) * 24 + 1e-4) % 65536, seed: seedOf(p) }),
  shade: (x, y, own, fetch, w, h, u) => {
    const cell = Math.max(1, h / 540), gx = Math.floor(x / cell), gy = Math.floor(y / cell), dots = hash(gx, gy, u.seed + u.step * 3) - 0.5, ex = (x + 0.5 - w / 2) / h, ey = (y + 0.5 - h / 2) / h, far = Math.hypot(ex, ey), wave = 1 - u.lines * 0.45 * (0.5 + 0.5 * Math.cos((TAU * (y + 0.5) * 180) / h) * smooth(1.8, 3, h / 180));
    const wide = softPx(fetch, x, y, h * 0.006), l = luma(wide), soft = luma(softPx(fetch, x, y, h * 0.022)); let c: Pixel;
    if (u.kind === 0) {
      const v = clamp(Math.sqrt(Math.max(0, l)) * 0.95 * u.gain + Math.max(0, soft - 0.55) * 0.9 + dots * u.noise * 0.7, 0, 1.4) * wave * (1 - u.edges * smooth(0.3, 0.62, far));
      c = [v * v * 0.55, v * 0.98, v * 0.3 + v * v * v * 0.25];
    } else if (u.kind === 1) {
      const v = heat((l * 0.55 + soft * 0.45) * u.gain + dots * u.noise * 0.12), k = wave * (1 - u.edges * smooth(0.55, 1.1, far) * 0.6);
      c = [v[0] * k, v[1] * k, v[2] * k];
    } else if (u.kind === 2) {
      const line = clamp((luma(own) - soft) * 2.2, -0.5, 0.5), v = clamp(((1 - l) ** 1.5 + Math.abs(line) * 0.9) * u.gain + dots * u.noise * 0.2, 0, 1.2) * wave * (1 - u.edges * smooth(0.45, 1, far) * 0.8);
      c = [v * 0.72, v * 0.93, v * 1.08];
    } else if (u.kind > 3) {
      const k = wave * (1 - u.edges * smooth(0.55, 1.1, far) * 0.6);
      c = [0, 1, 2].map((m) => (clamp(own[m] * u.gain, 0, 1) + dots * u.noise * 0.2) * k) as Pixel;
    } else {
      // Few, coarse pixels and hardly any color.
      const big = Math.max(1, h / 300), got = fetch((Math.floor(x / big) + 0.5) * big - 0.5, (Math.floor(y / big) + 0.5) * big - 0.5), g = luma(got), k = wave * (1 - u.edges * smooth(0.4, 1.05, far) * 0.75);
      c = [0, 1, 2].map((m) => ((clamp((mix(g, got[m], 0.22) * u.gain - 0.5) * 1.25 + 0.52, 0, 1) + dots * u.noise * 0.45) * [0.93, 1.02, 0.96][m] + 0.02) * k) as Pixel;
    }
    if (u.marks > 0) {
      const [white, red] = marksAt(ex, ey, w, h, u.marks, u.blink);
      c = [mix(mix(c[0], 0.96, white), 0.95, red), mix(mix(c[1], 0.96, white), 0.12, red), mix(mix(c[2], 0.96, white), 0.1, red)];
    }
    return lay(own, c, u.amount);
  },
  functions: `
float boxAt(vec2 q, vec2 at, vec2 half_, float h) { vec2 d = abs(q - at) - half_; return 1.0 - smoothT(-0.5, 0.5, max(d.x, d.y) * h); }
vec2 marksAt(vec2 q, float w, float h, int kind, float blink) {
  vec2 a = abs(q); float thin = max(0.0016, 0.6 / h), side = w / h * 0.5, white = 0.0, red = 0.0;
  if (kind == 1) {
    vec2 corner = vec2(side - 0.06, 0.44);
    white = max(boxAt(a, corner - vec2(0.045, 0.0), vec2(0.045 + thin, thin), h), boxAt(a, corner - vec2(0.0, 0.045), vec2(thin, 0.045 + thin), h));
    white = max(white, max(boxAt(q, vec2(0.0), vec2(0.02, thin), h), boxAt(q, vec2(0.0), vec2(thin, 0.02), h)));
    vec2 cell = vec2(side - 0.125, -0.395);
    white = max(white, max(boxAt(q, cell, vec2(0.032, 0.015), h) * (1.0 - boxAt(q, cell, vec2(0.032, 0.015) - thin * 2.0, h)), max(boxAt(q, cell - vec2(0.007, 0.0), vec2(0.019, 0.009), h), boxAt(q, cell + vec2(0.0355, 0.0), vec2(0.0025, 0.006), h))));
    red = (1.0 - smoothT(-0.5, 0.5, (length(q - vec2(0.1 - side, -0.395)) - 0.0125) * h)) * blink;
  } else {
    float ring = abs(length(q) - 0.17) - thin;
    white = max(1.0 - smoothT(-0.5, 0.5, ring * h), max(boxAt(a, vec2(0.125, 0.0), vec2(0.095, thin), h), boxAt(a, vec2(0.0, 0.125), vec2(thin, 0.095), h)));
    white = max(white, boxAt(q, vec2(0.0), vec2(0.0025), h));
  }
  return vec2(white * 0.9, red);
}
vec3 heatOf(float v) {
  vec3 c[6] = vec3[6](${HEAT.map((c) => `vec3(${c.map((k) => k.toFixed(2)).join(", ")})`).join(", ")});
  float at = clamp(v, 0.0, 1.0) * 4.9999; int i = int(at); return mix(c[i], c[i + 1], at - float(i));
}`,
  body: `
  float cell = max(1.0, h / 540.0), dots = hashF(floor(p.x / cell), floor(p.y / cell), int(u_seed) + int(u_step) * 3) - 0.5, far = length((p + 0.5 - vec2(w, h) * 0.5) / h), wave = 1.0 - u_lines * 0.45 * (0.5 + 0.5 * cos(TAU * fract((p.y + 0.5) * 180.0 / h)) * smoothT(1.8, 3.0, h / 180.0));
  float l = lum(softPx(p, h * 0.006)), soft_ = lum(softPx(p, h * 0.022)); vec3 c;
  if (u_kind < 0.5) {
    float v = clamp(sqrt(max(0.0, l)) * 0.95 * u_gain + max(0.0, soft_ - 0.55) * 0.9 + dots * u_noise * 0.7, 0.0, 1.4) * wave * (1.0 - u_edges * smoothT(0.3, 0.62, far));
    c = vec3(v * v * 0.55, v * 0.98, v * 0.3 + v * v * v * 0.25);
  } else if (u_kind < 1.5) c = heatOf((l * 0.55 + soft_ * 0.45) * u_gain + dots * u_noise * 0.12) * wave * (1.0 - u_edges * smoothT(0.55, 1.1, far) * 0.6);
  else if (u_kind < 2.5) {
    float line = clamp((lum(own) - soft_) * 2.2, -0.5, 0.5), v = clamp((pow(max(0.0, 1.0 - l), 1.5) + abs(line) * 0.9) * u_gain + dots * u_noise * 0.2, 0.0, 1.2) * wave * (1.0 - u_edges * smoothT(0.45, 1.0, far) * 0.8);
    c = v * vec3(0.72, 0.93, 1.08);
  } else if (u_kind > 3.5) c = (clamp(own * u_gain, 0.0, 1.0) + dots * u_noise * 0.2) * wave * (1.0 - u_edges * smoothT(0.55, 1.1, far) * 0.6);
  else {
    float big = max(1.0, h / 300.0); vec3 got = px((floor(p / big) + 0.5) * big - 0.5);
    c = ((clamp((mix(vec3(lum(got)), got, 0.22) * u_gain - 0.5) * 1.25 + 0.52, 0.0, 1.0) + dots * u_noise * 0.45) * vec3(0.93, 1.02, 0.96) + 0.02) * wave * (1.0 - u_edges * smoothT(0.4, 1.05, far) * 0.75);
  }
  if (u_marks > 0.5) { vec2 m = marksAt((p + 0.5 - vec2(w, h) * 0.5) / h, w, h, int(u_marks), u_blink); c = mix(mix(c, vec3(0.96), m.x), vec3(0.95, 0.12, 0.1), m.y); }
  return mix(own, c, u_amount);`,
};

export const LOOK_WATER: HyperParts = {
  label: "Water and Glass",
  description: "Under water, hot air, rain on a window, running water or thick glass blocks",
  params: [
    strength(), choice("kind", "Kind", [["under", "Under water"], ["heat", "Hot air"], ["rain", "Rain on glass"], ["pane", "Running water"], ["blocks", "Glass blocks"]]), num("bend", "Bending", 0, 200, 1, 100, "%"), num("size", "Size", 10, 400, 1, 100, "%"), num("speed", "Speed", 0, 5, 0.05, 1),
    ...onlyWhen("kind", ["under"], ...rgb("tint", "Water color", [40, 150, 170]), num("light", "Moving light", 0, 100, 1, 50, "%")), ...onlyWhen("kind", ["rain"], num("many", "How many drops", 0, 100, 1, 60, "%"), num("fog", "Blur behind", 0, 100, 1, 50, "%")), ...seeded,
  ],
  uniforms: (p, amount) => ({ amount, kind: Math.max(0, ["under", "heat", "rain", "pane", "blocks"].indexOf(String(p.kind))), bend: n(p, "bend") / 100, size: Math.max(0.05, n(p, "size") / 100), t: (timeOf(p) * n(p, "speed")) % 4096, ...colorOf(p, "tint", "c"), light: n(p, "light") / 100, many: n(p, "many") / 100, fog: n(p, "fog") / 100, seed: seedOf(p) }),
  shade: (x, y, _own, fetch, w, h, u) => {
    const qx = x / h / u.size, qy = y / h / u.size, push = u.bend * u.amount * h; let dx = 0, dy = 0, add = 0, dark = 1, fog = 0; const tint: Pixel = [1, 1, 1];
    if (u.kind === 0) {
      dx = (Math.sin(qy * 9 + u.t * 1.3) * 0.5 + (noise(qx * 3, qy * 3 + u.t * 0.5, u.seed) - 0.5) * 1.6) * 0.012 * push; dy = (Math.cos(qx * 8 + u.t * 1.1) * 0.5 + (noise(qx * 3 + 9, qy * 3 - u.t * 0.4, u.seed + 1) - 0.5) * 1.6) * 0.01 * push;
      const net = 1 - Math.abs(noise(qx * 5 + dx / h * 20, qy * 5 + u.t * 0.6, u.seed + 2) * 0.6 + noise(qx * 9 - u.t * 0.5, qy * 9, u.seed + 3) * 0.4 - 0.5) * 5;
      add = Math.max(0, net) ** 3 * u.light * 0.4 * (1 - (y / h) * 0.6);
      [u.c0, u.c1, u.c2].forEach((c, k) => { tint[k] = mix(1, c * 1.35, 0.72); });
    } else if (u.kind === 1) {
      const k = 0.35 + 0.65 * noise(qx * 1.5, qy * 1.5 + u.t * 0.7, u.seed + 4);
      dx = (noise(qx * 16, qy * 9 + u.t * 3.2, u.seed) - 0.5) * 0.018 * k * push; dy = (noise(qx * 13 + 7, qy * 8 + u.t * 2.7, u.seed + 1) - 0.5) * 0.012 * k * push;
    } else if (u.kind === 2) {
      fog = u.fog * u.amount;
      for (let layer = 0; layer < 2; layer++) {
        const cell = layer === 0 ? 0.11 : 0.05, slide = layer === 0 ? u.t * 0.05 : 0, cx = qx / cell, ix = Math.floor(cx), run = slide * (0.4 + hash(ix, layer, u.seed + 5)) + hash(ix, layer, u.seed + 6) * 10, cy = qy / cell / 1.4 - run, iy = Math.floor(cy);
        if (hash(ix, iy, u.seed + 7 + layer) >= u.many) continue;
        const roll = hash(ix, iy, u.seed + 9 + layer), r = 0.18 + 0.22 * roll, ex = cx - ix - 0.5 - (hash(ix, iy, u.seed + 11 + layer) - 0.5) * 0.2, ey = (cy - iy - 0.5) * 1.4 - (hash(ix, iy, u.seed + 13 + layer) - 0.5) * 0.3, d = Math.hypot(ex, ey * (ey < 0 ? 0.75 : 1.1)) / r;
        if (d < 1) { const lens = 1 - d * d, inside = 1 - smooth(0.85, 1, d); dx = -ex * cell * (1.6 + lens) * push * u.size * 1.3; dy = -ey * cell * (1.6 + lens) * push * u.size * 1.3; fog *= 1 - inside; dark = 1 - 0.35 * smooth(0.55, 1, d) * inside; add = (1 - smooth(0.05, 0.22, Math.hypot(ex / r + 0.3, ey / r + 0.35))) * 0.55 * u.amount; }
      }
    } else if (u.kind === 3) {
      const a = noise(qx * 7, qy * 1.6 - u.t * 0.9, u.seed) - 0.5, b = noise(qx * 19, qy * 4 - u.t * 1.7, u.seed + 1) - 0.5;
      dx = (a * 0.09 + b * 0.03) * push; dy = (noise(qx * 5 + 3, qy * 2 - u.t, u.seed + 2) - 0.5) * 0.05 * push; add = Math.max(0, a * 1.4 + b * 0.8 - 0.35) * 0.5 * u.amount;
    } else {
      const cell = 0.16, fx = fract(qx / cell) - 0.5, fy = fract(qy / cell) - 0.5, m = Math.max(Math.abs(fx), Math.abs(fy)), k = 1 + 5 * m * m;
      dx = -fx * cell * k * 0.8 * push * u.size + (noise(qx * 22, qy * 22, u.seed) - 0.5) * 0.006 * push; dy = -fy * cell * k * 0.8 * push * u.size + (noise(qx * 22 + 5, qy * 22, u.seed + 1) - 0.5) * 0.006 * push;
      dark = 1 - 0.65 * smooth(0.44, 0.495, m); add = smooth(0.36, 0.42, m) * (1 - smooth(0.42, 0.46, m)) * (fx + fy < 0 ? 0.22 : 0.05) * u.amount;
    }
    let c = mirrorPx(fetch, x + dx, y + dy, w, h);
    if (fog > 0) { const r = h * 0.012; const all: Pixel = [0, 0, 0]; for (let i = 0; i < 16; i++) { const t = i * 2.399963229728653, k = Math.sqrt((i + 0.5) / 16) * r, got = softPx(fetch, x + Math.cos(t) * k, y + Math.sin(t) * k, r * 0.3); for (let m = 0; m < 3; m++) all[m] += got[m] / 16; } c = lay(c, all, Math.min(1, fog * 1.6)); }
    if (u.solid) return [c[0], c[1], c[2]];
    return [0, 1, 2].map((k) => c[k] * mix(1, tint[k], u.amount) * mix(1, dark, u.amount) + add * (u.kind === 0 ? u.amount : 1)) as Pixel;
  },
  functions: MIRROR,
  body: `
  vec2 q = p / h / u_size, d = vec2(0.0); float push = u_bend * u_amount * h, add = 0.0, dark = 1.0, fog_ = 0.0; vec3 tint = vec3(1.0);
  if (u_kind < 0.5) {
    d = vec2((sin(q.y * 9.0 + u_t * 1.3) * 0.5 + (noise(vec2(q.x * 3.0, q.y * 3.0 + u_t * 0.5), u_seed) - 0.5) * 1.6) * 0.012, (cos(q.x * 8.0 + u_t * 1.1) * 0.5 + (noise(vec2(q.x * 3.0 + 9.0, q.y * 3.0 - u_t * 0.4), u_seed + 1.0) - 0.5) * 1.6) * 0.01) * push;
    float net = 1.0 - abs(noise(vec2(q.x * 5.0 + d.x / h * 20.0, q.y * 5.0 + u_t * 0.6), u_seed + 2.0) * 0.6 + noise(vec2(q.x * 9.0 - u_t * 0.5, q.y * 9.0), u_seed + 3.0) * 0.4 - 0.5) * 5.0; net = max(0.0, net);
    add = net * net * net * u_light * 0.4 * (1.0 - p.y / h * 0.6);
    tint = mix(vec3(1.0), vec3(u_c0, u_c1, u_c2) * 1.35, 0.72);
  } else if (u_kind < 1.5) {
    float k = 0.35 + 0.65 * noise(vec2(q.x * 1.5, q.y * 1.5 + u_t * 0.7), u_seed + 4.0);
    d = vec2((noise(vec2(q.x * 16.0, q.y * 9.0 + u_t * 3.2), u_seed) - 0.5) * 0.018, (noise(vec2(q.x * 13.0 + 7.0, q.y * 8.0 + u_t * 2.7), u_seed + 1.0) - 0.5) * 0.012) * k * push;
  } else if (u_kind < 2.5) {
    fog_ = u_fog * u_amount; int s = int(u_seed);
    for (int layer = 0; layer < 2; layer++) {
      float cell = layer == 0 ? 0.11 : 0.05, slide = layer == 0 ? u_t * 0.05 : 0.0, cx = q.x / cell; int ix = int(floor(cx));
      float run = slide * (0.4 + hashU(ix, layer, s + 5)) + hashU(ix, layer, s + 6) * 10.0, cy = q.y / cell / 1.4 - run; int iy = int(floor(cy));
      if (hashU(ix, iy, s + 7 + layer) >= u_many) continue;
      float roll = hashU(ix, iy, s + 9 + layer), r = 0.18 + 0.22 * roll; vec2 e = vec2(cx - float(ix) - 0.5 - (hashU(ix, iy, s + 11 + layer) - 0.5) * 0.2, (cy - float(iy) - 0.5) * 1.4 - (hashU(ix, iy, s + 13 + layer) - 0.5) * 0.3);
      float far = length(vec2(e.x, e.y * (e.y < 0.0 ? 0.75 : 1.1))) / r;
      if (far < 1.0) { float inside = 1.0 - smoothT(0.85, 1.0, far); d = -e * cell * (2.6 - far * far) * push * u_size * 1.3; fog_ *= 1.0 - inside; dark = 1.0 - 0.35 * smoothT(0.55, 1.0, far) * inside; add = (1.0 - smoothT(0.05, 0.22, length(e / r + vec2(0.3, 0.35)))) * 0.55 * u_amount; }
    }
  } else if (u_kind < 3.5) {
    float a = noise(vec2(q.x * 7.0, q.y * 1.6 - u_t * 0.9), u_seed) - 0.5, b = noise(vec2(q.x * 19.0, q.y * 4.0 - u_t * 1.7), u_seed + 1.0) - 0.5;
    d = vec2(a * 0.09 + b * 0.03, (noise(vec2(q.x * 5.0 + 3.0, q.y * 2.0 - u_t), u_seed + 2.0) - 0.5) * 0.05) * push; add = max(0.0, a * 1.4 + b * 0.8 - 0.35) * 0.5 * u_amount;
  } else {
    vec2 f = fract(q / 0.16) - 0.5; float m = max(abs(f.x), abs(f.y));
    d = -f * 0.16 * (1.0 + 5.0 * m * m) * 0.8 * push * u_size + (vec2(noise(q * 22.0, u_seed), noise(q * 22.0 + vec2(5.0, 0.0), u_seed + 1.0)) - 0.5) * 0.006 * push;
    dark = 1.0 - 0.65 * smoothT(0.44, 0.495, m); add = smoothT(0.36, 0.42, m) * (1.0 - smoothT(0.42, 0.46, m)) * (f.x + f.y < 0.0 ? 0.22 : 0.05) * u_amount;
  }
  vec3 c = mirrorPx(p + d);
  if (fog_ > 0.0) { float r = h * 0.012; vec3 all = vec3(0.0); for (int i = 0; i < 16; i++) { float t = float(i) * 2.399963229728653; all += softPx(p + vec2(cos(t), sin(t)) * sqrt((float(i) + 0.5) / 16.0) * r, r * 0.3) / 16.0; } c = mix(c, all, min(1.0, fog_ * 1.6)); }
  if (solid) return c;
  return c * mix(vec3(1.0), tint, u_amount) * mix(1.0, dark, u_amount) + add * (u_kind < 0.5 ? u_amount : 1.0);`,
};
