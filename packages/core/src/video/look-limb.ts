/** An arm or a leg of a cut-out, sticker or drawing that bends like rubber: the hand goes where it is told and the rest follows in a bow. */
import { advanced, choice, clamp, mix, n, num, seeded, smooth, strength, TAU, timeOf, type HyperParts, type Pixel } from "./hyper-parts";

const spot = (key: string, label: string, x: number, y: number) => [num(`${key}X`, `${label} X`, 0, 100, 0.1, x, "%"), num(`${key}Y`, `${label} Y`, 0, 100, 0.1, y, "%")];

export const LOOK_LIMB: HyperParts = {
  label: "Bendy Limb",
  description: "For a cut-out, sticker or drawing: an arm, leg or tail bends and reaches for a point",
  params: [
    strength(), ...spot("joint", "Shoulder", 50, 50), ...spot("rest", "Hand in the picture", 80, 50), ...spot("hand", "Hand goes to", 74, 28), num("wide", "Width", 1, 60, 0.5, 16, "%"), choice("side", "Bends", [["left", "To one side"], ["right", "To the other side"]]),
    num("wave", "Wave", 0, 90, 1, 0, "°"), num("speed", "Waves per second", 0, 10, 0.1, 1.2), ...advanced(num("soft", "Soft edge", 0, 100, 1, 15, "%"), seeded[0]),
  ],
  uniforms: (p, amount) => ({
    sx: n(p, "jointX") / 100, sy: n(p, "jointY") / 100, rx: n(p, "restX") / 100, ry: n(p, "restY") / 100,
    tx: mix(n(p, "restX"), n(p, "handX"), amount) / 100, ty: mix(n(p, "restY"), n(p, "handY"), amount) / 100, wide: n(p, "wide") / 200, side: p.side === "right" ? -1 : 1,
    swing: ((n(p, "wave") * Math.PI) / 180) * amount * Math.sin(((timeOf(p) * n(p, "speed")) % 1) * TAU), soft: n(p, "soft") / 100,
  }),
  shade: (x, y, own, fetch, w, h, u) => {
    // Everything in heights of the picture.
    const X = (x + 0.5) / h, Y = (y + 0.5) / h, sx = (u.sx * w) / h, sy = u.sy, rx = (u.rx * w) / h - sx, ry = u.ry - sy, long = Math.max(1e-3, Math.hypot(rx, ry)), dx = rx / long, dy = ry / long;
    const gx = (u.tx * w) / h - sx, gy = u.ty - sy, sw = Math.cos(u.swing), cw = Math.sin(u.swing), hx = gx * sw - gy * cw, hy = gx * cw + gy * sw;
    if (Math.hypot(hx - rx, hy - ry) < 1e-4) return [own[0], own[1], own[2]];
    const chord = Math.hypot(hx, hy), ex = chord > 1e-3 ? hx / chord : dx, ey = chord > 1e-3 ? hy / chord : dy, wide = u.wide, edge = wide * u.soft + 1 / h, px = X - sx, py = Y - sy;
    const cover = (a: number, b: number) => 1 - smooth(wide - edge, wide + 1e-5, a < 0 ? Math.hypot(a, b) : a > long ? Math.hypot(a - long, b) : Math.abs(b));
    // Where this point lies along the bent limb, and beside it.
    let a: number, b: number;
    const reach = chord / long;
    if (reach > 0.9995) {
      a = px * ex + py * ey; b = py * ex - px * ey;
      a = a < 0 ? a : a > chord ? a - chord + long : a / reach;
    } else {
      let half = Math.sqrt(6 * (1 - reach));
      for (let i = 0; i < 6; i++) half -= (Math.sin(half) - reach * half) / (Math.cos(half) - reach);
      const r = long / (2 * half), mx = -ey * u.side, my = ex * u.side, qx = px - ex * chord * 0.5 + mx * r * Math.cos(half), qy = py - ey * chord * 0.5 + my * r * Math.cos(half), at = Math.abs(qx) + Math.abs(qy) < 1e-9 ? 0 : Math.atan2(qx * ex + qy * ey, qx * mx + qy * my);
      if (Math.abs(at) <= half) { a = (at + half) * r; b = (Math.hypot(qx, qy) - r) * u.side; }
      else {
        const end = at > 0 ? 1 : -1, c = Math.cos(half), s = Math.sin(half) * end, ux = ex * c - mx * s, uy = ey * c - my * s, ox = end > 0 ? px - hx : px, oy = end > 0 ? py - hy : py, along = ox * ux + oy * uy;
        a = end > 0 ? long + Math.max(0, along) : Math.min(0, along); b = oy * ux - ox * uy;
      }
    }
    const fx = (sx + dx * a - dy * b) * h - 0.5, fy = (sy + dy * a + dx * b) * h - 0.5, inside = fx > -1 && fy > -1 && fx < w && fy < h ? 1 : 0, got = fetch(fx, fy), over = cover(a, b) * inside;
    // The limb is taken out of where it was. The shoulder stays, so that nothing opens there.
    const ra = px * dx + py * dy, rb = py * dx - px * dy, gone = cover(ra, rb) * smooth(0, wide * 0.15, ra), left = (1 - gone) * (1 - clamp(got[3] ?? 1, 0, 1) * over);
    return [0, 1, 2].map((k) => got[k] * over + own[k] * left) as Pixel;
  },
  functions: `
float limbCover(float a, float b, float len, float wide, float edge) { return 1.0 - smoothT(wide - edge, wide + 1e-5, a < 0.0 ? length(vec2(a, b)) : a > len ? length(vec2(a - len, b)) : abs(b)); }`,
  body: `
  vec2 at_ = (p + 0.5) / h, s = vec2(u_sx * w / h, u_sy), rest = vec2(u_rx * w / h, u_ry) - s, g = vec2(u_tx * w / h, u_ty) - s;
  float len = max(1e-3, length(rest)); vec2 d = rest / len, hand = vec2(g.x * cos(u_swing) - g.y * sin(u_swing), g.x * sin(u_swing) + g.y * cos(u_swing));
  if (length(hand - rest) < 1e-4) return own;
  float chord = length(hand); vec2 e = chord > 1e-3 ? hand / chord : d, q = at_ - s;
  float edge = u_wide * u_soft + 1.0 / h, reach = chord / len, a, b;
  if (reach > 0.9995) {
    a = dot(q, e); b = q.y * e.x - q.x * e.y;
    a = a < 0.0 ? a : a > chord ? a - chord + len : a / reach;
  } else {
    float half_ = sqrt(6.0 * (1.0 - reach));
    for (int i = 0; i < 6; i++) half_ -= (sin(half_) - reach * half_) / (cos(half_) - reach);
    float r = len / (2.0 * half_); vec2 m = vec2(-e.y, e.x) * u_side, c = q - e * chord * 0.5 + m * r * cos(half_);
    float turn = abs(c.x) + abs(c.y) < 1e-9 ? 0.0 : atan(dot(c, e), dot(c, m));
    if (abs(turn) <= half_) { a = (turn + half_) * r; b = (length(c) - r) * u_side; }
    else {
      bool tip = turn > 0.0; vec2 t = e * cos(half_) - m * sin(half_) * (tip ? 1.0 : -1.0), o = tip ? q - hand : q; float along = dot(o, t);
      a = tip ? len + max(0.0, along) : min(0.0, along); b = o.y * t.x - o.x * t.y;
    }
  }
  vec2 f = (s + d * a + vec2(-d.y, d.x) * b) * h - 0.5; float over = limbCover(a, b, len, u_wide, edge) * (f.x > -1.0 && f.y > -1.0 && f.x < w && f.y < h ? 1.0 : 0.0);
  float ra = dot(q, d), rb = q.y * d.x - q.x * d.y, gone = limbCover(ra, rb, len, u_wide, edge) * smoothT(0.0, u_wide * 0.15, ra);
  return px(f) * over + own * (1.0 - gone) * (1.0 - clamp(fetchCont(f).a, 0.0, 1.0) * over);`,
};
