/**
 * Prism Gem: a cut stone that floats in front of the shot. Every ray is followed through the stone's flat faces, bends on
 * its way in, bounces inside when it meets a face too slantwise to leave, and comes out somewhere else in the picture.
 * The processor's version and the graphics card's stand side by side because they must stay the same.
 */
import { advanced, clamp, colorOf, mix, n, num, point, rgb, seeded, smooth, strength, timeOf, type HyperParts, type HyperUniforms, type Pixel } from "./hyper-parts";

type Vec = readonly [number, number, number];
const RAD = Math.PI / 180;
/** The rings of faces around the stone, from the front to the point at the back. `half`: turned by half a face. */
const RINGS = 5;
/** How far away the eye is and how far behind the stone the picture is, in widths of half the stone. */
const EYE = 4.2, REACH = 0.95;

function rings(sides: number, depth: number): HyperUniforms {
  const corner = 1 / Math.cos(Math.PI / sides), table = 0.525, crown = 34 * RAD, star = 20 * RAD, back = 41 * RAD, low = 44 * RAD;
  // Each: how much the face looks outward, how much to the front, and how far it is from the middle.
  const all: [number, number, number, number][] = [
    [Math.sin(crown), Math.cos(crown), Math.sin(crown) + Math.cos(crown) * 0.04, 0],
    [Math.sin(star), Math.cos(star), Math.sin(star) * table * mix(1, corner, 0.45) + Math.cos(star) * 0.36, 0.5],
    [1, 0, 0.97, 0],
    [Math.sin(back), -Math.cos(back), Math.sin(back) + Math.cos(back) * 0.02, 0],
    [Math.sin(low), -Math.cos(low), Math.sin(low) * mix(1, corner, 0.5) + Math.cos(low) * 0.02, 0.5],
  ];
  const out: HyperUniforms = { table: 0.36 * depth };
  all.forEach(([s, c, d, half], i) => { const long = Math.hypot(s, c / depth); out[`rs${i}`] = s / long; out[`rc${i}`] = c / depth / long; out[`rd${i}`] = d / long; out[`rh${i}`] = half; });
  return out;
}

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec): Vec => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const along = (o: Vec, d: Vec, t: number): Vec => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
const reflect = (d: Vec, m: Vec): Vec => along(d, m, -2 * dot(d, m));
/** Like GLSL's: null when the light cannot get out. */
const refract = (d: Vec, m: Vec, k: number): Vec | null => {
  const c = dot(d, m), left = 1 - k * k * (1 - c * c);
  return left < 0 ? null : [k * d[0] - (k * c + Math.sqrt(left)) * m[0], k * d[1] - (k * c + Math.sqrt(left)) * m[1], k * d[2] - (k * c + Math.sqrt(left)) * m[2]];
};
/** Where a line enters and leaves the stone, and the faces it goes through. */
function through(o: Vec, d: Vec, u: HyperUniforms): { into: number; out: number; front: Vec; rear: Vec } {
  let into = -99, out = 99, front: Vec = [0, 0, 1], rear: Vec = [0, 0, 1];
  const face = (m: Vec, far: number) => {
    const way = dot(m, d), left = far - dot(m, o);
    if (Math.abs(way) < 1e-5) { if (left < 0) out = -99; return; }
    const t = left / way;
    if (way < 0) { if (t > into) { into = t; front = m; } } else if (t < out) { out = t; rear = m; }
  };
  face([0, 0, 1], u.table);
  for (let i = 0; i < u.sides; i++) for (let k = 0; k < RINGS; k++) {
    const a = ((i + u[`rh${k}`]) / u.sides) * 6.283185307179586;
    face([Math.cos(a) * u[`rs${k}`], Math.sin(a) * u[`rs${k}`], u[`rc${k}`]], u[`rd${k}`]);
  }
  return { into, out, front, rear };
}
const LAMPS: readonly (readonly [Vec, Vec, number, number])[] = [
  [unit([-0.5, -0.6, 0.62]), [3.2, 3.2, 3.2], 0.95, 0.985], [unit([0.75, -0.3, 0.6]), [2.2, 2, 1.6], 0.93, 0.98], [unit([0.15, 0.85, 0.5]), [0.8, 0.9, 1.1], 0.94, 0.99],
];
const lamps = (d: Vec, k: number) => LAMPS.reduce((sum, [at, color, from, to]) => sum + color[k] * smooth(from, to, dot(d, at)), 0);

export const HYPER_GEM: HyperParts = {
  label: "Prism Gem",
  description: "A cut gem floats in front of the shot; every face shows another piece of it",
  params: [
    strength(), num("size", "Size", 1, 400, 1, 60, "%"), num("bend", "Refraction", 1, 2.5, 0.01, 1.52), num("facets", "Facets", 3, 32, 1, 8, undefined, false), ...point(50, 50),
    ...advanced(num("turn", "Turn", -360, 360, 1, 0, "°"), num("tilt", "Tilt", -90, 90, 1, 12, "°"), num("spin", "Spin speed", -360, 360, 1, 20), num("sway", "Sway", 0, 45, 1, 10, "°"), num("depth", "Thickness", 30, 200, 1, 100, "%"),
      num("fire", "Color split", 0, 100, 1, 40, "%"), num("hops", "Inner reflections", 0, 4, 1, 2, undefined, false), num("reflect", "Surface reflection", 0, 100, 1, 55, "%"), num("glints", "Highlights", 0, 100, 1, 45, "%"), num("edge", "Edge glow", 0, 100, 1, 25, "%"),
      ...rgb("tint", "Color", [120, 210, 255]), num("tintMix", "Color amount", 0, 100, 1, 0, "%"), num("shadow", "Shadow", 0, 100, 1, 35, "%"), ...seeded),
  ],
  uniforms: (p, amount) => {
    const t = timeOf(p), y = (n(p, "turn") + n(p, "sway") * Math.sin(t * 0.9)) * RAD, x = (n(p, "tilt") + n(p, "sway") * 0.6 * Math.sin(t * 0.67 + 1)) * RAD, z = n(p, "spin") * t * RAD, sides = clamp(Math.round(n(p, "facets")), 3, 32), c = colorOf(p, "tint", "c");
    const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
    // The stone's own directions, seen from the picture: first its spin, then the turn to the side, then the tilt.
    return {
      amount, size: Math.max(0.005, n(p, "size") / 200), bend: Math.max(1.001, n(p, "bend")), sides, cx: n(p, "centerX") / 100, cy: n(p, "centerY") / 100,
      m0: cy * cz, m1: sx * sy * cz + cx * sz, m2: -cx * sy * cz + sx * sz, m3: -cy * sz, m4: -sx * sy * sz + cx * cz, m5: cx * sy * sz + sx * cz, m6: sy, m7: -sx * cy, m8: cx * cy,
      fire: (n(p, "fire") / 100) * 0.05, hops: Math.round(clamp(n(p, "hops"), 0, 4)), reflect: n(p, "reflect") / 100, glints: n(p, "glints") / 100, edge: n(p, "edge") / 100, c0: c.c0, c1: c.c1, c2: c.c2, tintMix: n(p, "tintMix") / 100, shadow: n(p, "shadow") / 100,
      ...rings(sides, Math.max(0.1, n(p, "depth") / 100)),
    };
  },
  shade: (x, y, own, fetch, w, h, u) => {
    const r = Math.min(w, h) * u.size, fold = (v: number, size: number) => { const at = (((v / size) % 2) + 2) % 2; return (at > 1 ? 2 - at : at) * (size - 1); };
    const seen = (px: number, py: number, d: Vec) => { const k = (REACH * r) / Math.max(0.35, Math.abs(d[2])); return fetch(fold(px + d[0] * k, w), fold(py + d[1] * k, h)); };
    const toStone = (v: Vec): Vec => [v[0] * u.m0 + v[1] * u.m1 + v[2] * u.m2, v[0] * u.m3 + v[1] * u.m4 + v[2] * u.m5, v[0] * u.m6 + v[1] * u.m7 + v[2] * u.m8];
    const toPicture = (v: Vec): Vec => [v[0] * u.m0 + v[1] * u.m3 + v[2] * u.m6, v[0] * u.m1 + v[1] * u.m4 + v[2] * u.m7, v[0] * u.m2 + v[1] * u.m5 + v[2] * u.m8];
    const mx = (x + 0.5 - u.cx * w) / r, my = (y + 0.5 - u.cy * h) / r, dark = 1 - u.shadow * (1 - smooth(0.7, 1.45, Math.hypot(mx - 0.08, my - 0.16)));
    const sum: Pixel = [0, 0, 0];
    // Two rays a point, so the edges between the faces are smooth.
    for (let ray = 0; ray < 2; ray++) {
      const px = x + (ray - 0.5) * 0.5, py = y + (0.5 - ray) * 0.5, eye = unit([(px + 0.5 - u.cx * w) / r, (py + 0.5 - u.cy * h) / r, -EYE]), o = toStone([0, 0, EYE]), d = toStone(eye), first = through(o, d, u);
      if (first.into >= first.out) { for (let k = 0; k < 3; k++) sum[k] += own[k] * dark * 0.5; continue; }
      const m = first.front, back = reflect(d, m), rim = 1 - Math.min(1, Math.abs(dot(d, m)));
      let at = along(o, d, first.into), go = refract(d, m, 1 / u.bend) ?? d, way = 0, face: Vec = m, leaves: Vec | null = null;
      for (let hop = 0; hop <= 4; hop++) {
        const next = through(at, go, u);
        way += next.out; at = along(at, go, next.out); face = next.rear;
        const out = refract(go, [-face[0], -face[1], -face[2]], u.bend);
        if (out || hop >= u.hops) { leaves = out; break; }
        go = reflect(go, face);
      }
      for (let k = 0; k < 3; k++) {
        const split = refract(go, [-face[0], -face[1], -face[2]], u.bend + (k - 1) * u.fire) ?? leaves ?? go, e = toPicture(unit(split)), off = toPicture(back);
        let v = seen(px, py, e)[k] * mix(1, Math.pow(Math.max(0.02, u[`c${k}`]), 0.4 + way * 0.4), u.tintMix) + lamps(e, k) * u.glints * 0.35;
        v = mix(v, seen(px, py, off)[k] * 0.8 + lamps(off, k) * u.glints, Math.min(1, (0.04 + 0.7 * Math.pow(rim, 4)) * u.reflect * 1.4));
        sum[k] += (v + u.edge * Math.pow(rim, 3) * 0.7) * 0.5;
      }
    }
    return [mix(own[0], clamp(sum[0], 0, 1), u.amount), mix(own[1], clamp(sum[1], 0, 1), u.amount), mix(own[2], clamp(sum[2], 0, 1), u.amount)];
  },
  functions: `
vec3 through(vec3 o, vec3 d, out vec3 front, out vec3 rear) {
  float into = -99.0, leave = 99.0; front = vec3(0.0, 0.0, 1.0); rear = front;
  vec4 ring[5] = vec4[5](${Array.from({ length: RINGS }, (_, i) => `vec4(u_rs${i}, u_rc${i}, u_rd${i}, u_rh${i})`).join(", ")});
  int all = int(u_sides) * 5;
  for (int i = -1; i < all; i++) {
    vec3 m = front; float far = u_table;
    if (i < 0) m = vec3(0.0, 0.0, 1.0);
    else { vec4 k = ring[i % 5]; float a = (float(i / 5) + k.w) / u_sides * 6.283185307179586; m = vec3(cos(a) * k.x, sin(a) * k.x, k.y); far = k.z; }
    float way = dot(m, d), left = far - dot(m, o);
    if (abs(way) < 1e-5) { if (left < 0.0) leave = -99.0; continue; }
    float t = left / way;
    if (way < 0.0) { if (t > into) { into = t; front = m; } } else if (t < leave) { leave = t; rear = m; }
  }
  return vec3(into, leave, 0.0);
}
vec3 lamps(vec3 d) { return ${LAMPS.map(([at, color, from, to]) => `vec3(${color.map((v) => v.toFixed(3)).join(", ")}) * smoothT(${from}, ${to}, dot(d, vec3(${at.map((v) => v.toFixed(7)).join(", ")})))`).join(" + ")}; }
float foldT(float v, float size) { float at = mod(v / size, 2.0); return (at > 1.0 ? 2.0 - at : at) * (size - 1.0); }
vec3 seen(vec2 p, vec3 d, float r, float w, float h) { vec2 q = p + d.xy * ${REACH} * r / max(0.35, abs(d.z)); return px(vec2(foldT(q.x, w), foldT(q.y, h))); }`,
  body: `
  float r = min(w, h) * u_size; mat3 turn = mat3(u_m0, u_m1, u_m2, u_m3, u_m4, u_m5, u_m6, u_m7, u_m8);
  vec2 mid = vec2(u_cx * w, u_cy * h), m0 = (p + 0.5 - mid) / r;
  float dark = 1.0 - u_shadow * (1.0 - smoothT(0.7, 1.45, length(m0 - vec2(0.08, 0.16))));
  vec3 sum = vec3(0.0), o = vec3(0.0, 0.0, ${EYE}) * turn;
  for (int ray = 0; ray < 2; ray++) {
    vec2 q = p + vec2(float(ray) - 0.5, 0.5 - float(ray)) * 0.5;
    vec3 d = normalize(vec3((q + 0.5 - mid) / r, -${EYE})) * turn, m, rear, spare; vec3 span = through(o, d, m, rear);
    if (span.x >= span.y) { sum += own * dark * 0.5; continue; }
    vec3 back = turn * reflect(d, m), at = o + d * span.x, go = refract(d, m, 1.0 / u_bend), face = m, leaves = vec3(0.0);
    float rim = 1.0 - min(1.0, abs(dot(d, m))), way = 0.0;
    for (int hop = 0; hop <= 4; hop++) {
      float t = through(at, go, spare, face).y;
      way += t; at += go * t; leaves = refract(go, -face, u_bend);
      if (dot(leaves, leaves) > 0.0 || hop >= int(u_hops)) break;
      go = reflect(go, face);
    }
    vec3 off = seen(q, back, r, w, h) * 0.8 + lamps(back) * u_glints, v = vec3(0.0);
    for (int k = 0; k < 3; k++) {
      vec3 e = refract(go, -face, u_bend + float(k - 1) * u_fire);
      if (dot(e, e) == 0.0) e = dot(leaves, leaves) > 0.0 ? leaves : go;
      e = turn * normalize(e); v[k] = seen(q, e, r, w, h)[k] * mix(1.0, pow(max(0.02, vec3(u_c0, u_c1, u_c2)[k]), 0.4 + way * 0.4), u_tintMix) + lamps(e)[k] * u_glints * 0.35;
    }
    v = mix(v, off, min(1.0, (0.04 + 0.7 * pow(rim, 4.0)) * u_reflect * 1.4));
    sum += (v + u_edge * pow(rim, 3.0) * 0.7) * 0.5;
  }
  return mix(own, clamp(sum, 0.0, 1.0), u_amount);`,
};
