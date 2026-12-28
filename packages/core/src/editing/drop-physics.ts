/**
 * Things that fall, bounce and knock each other over, worked out once and then kept as ordinary keys. Boxes and balls in
 * the picture (pixels, y down, angles in radians); a small version of the well-known "sequential impulses" method. The
 * same start always gives the same movement.
 */
export interface DropBody {
  readonly id: string;
  /** Middle of the box when it enters. */
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly width: number;
  readonly height: number;
  /** Rolls like a ball, as wide as the average of both sides. */
  readonly round?: boolean;
  /** When it enters and until when it is needed, in seconds. */
  readonly from: number;
  readonly to: number;
  readonly vx?: number;
  readonly vy?: number;
  readonly spin?: number;
}
export interface DropWorld {
  readonly width: number;
  readonly height: number;
  /** Pixels per second, every second. */
  readonly gravity: number;
  /** 0 lands dead, 1 bounces for ever. */
  readonly bounce: number;
  readonly friction?: number;
  /** Without a lid, things can come in from above. */
  readonly lid?: boolean;
}
export interface DropPose { readonly time: number; readonly x: number; readonly y: number; readonly angle: number }

const RATE = 240, ROUNDS = 12;

interface Body { spec: DropBody; x: number; y: number; a: number; vx: number; vy: number; w: number; hw: number; hh: number; r: number; im: number; ii: number }
/** `b` null is a wall. The normal points from a to b. */
interface Contact { a: Body; b: Body | null; nx: number; ny: number; x: number; y: number; deep: number; back: number; pn: number; pt: number }

const corners = (b: Body): [number, number][] => {
  const c = Math.cos(b.a), s = Math.sin(b.a);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => [b.x + i * b.hw * c - j * b.hh * s, b.y + i * b.hw * s + j * b.hh * c]);
};
const touch = (a: Body, b: Body | null, nx: number, ny: number, x: number, y: number, deep: number): Contact => ({ a, b, nx, ny, x, y, deep, back: 0, pn: 0, pt: 0 });

/** The side of `one` that is furthest from `two`: how far, and which. */
function widestGap(one: [number, number][], two: [number, number][]): { gap: number; side: number; nx: number; ny: number } {
  let best = { gap: -Infinity, side: 0, nx: 0, ny: 0 };
  for (let i = 0; i < 4; i++) {
    const [px, py] = one[i], [qx, qy] = one[(i + 1) % 4], length = Math.hypot(qx - px, qy - py), nx = (qy - py) / length, ny = (px - qx) / length;
    const gap = Math.min(...two.map(([x, y]) => (x - px) * nx + (y - py) * ny));
    if (gap > best.gap) best = { gap, side: i, nx, ny };
  }
  return best;
}
function boxBox(a: Body, b: Body, out: Contact[]): void {
  const pa = corners(a), pb = corners(b), ga = widestGap(pa, pb), gb = widestGap(pb, pa);
  if (ga.gap > 0 || gb.gap > 0) return;
  // The same side stays the reference unless the other is clearly better, so a resting box does not tremble.
  const flip = gb.gap > ga.gap * 0.98 + 0.05, ref = flip ? pb : pa, other = flip ? pa : pb, { side, nx, ny } = flip ? gb : ga;
  let turn = 0, least = Infinity;
  for (let i = 0; i < 4; i++) {
    const [px, py] = other[i], [qx, qy] = other[(i + 1) % 4], length = Math.hypot(qx - px, qy - py), along = ((qy - py) * nx + (px - qx) * ny) / length;
    if (along < least) { least = along; turn = i; }
  }
  const [px, py] = ref[side], [qx, qy] = ref[(side + 1) % 4], length = Math.hypot(qx - px, qy - py), tx = (qx - px) / length, ty = (qy - py) / length;
  let line: [number, number][] = [other[turn], other[(turn + 1) % 4]];
  for (const [sign, edge] of [[1, 0], [-1, length]] as const) {
    const away = line.map(([x, y]) => (((x - px) * tx + (y - py) * ty) - edge) * sign);
    if (away[0] < 0 && away[1] < 0) return;
    if (away[0] * away[1] < 0) {
      const t = away[0] / (away[0] - away[1]), cut: [number, number] = [line[0][0] + (line[1][0] - line[0][0]) * t, line[0][1] + (line[1][1] - line[0][1]) * t];
      line = away[0] < 0 ? [cut, line[1]] : [line[0], cut];
    }
  }
  for (const [x, y] of line) {
    const deep = -((x - px) * nx + (y - py) * ny);
    if (deep >= 0) out.push(touch(a, b, flip ? -nx : nx, flip ? -ny : ny, x + nx * deep * 0.5, y + ny * deep * 0.5, deep));
  }
}
function ballBox(ball: Body, box: Body, out: Contact[]): void {
  const c = Math.cos(box.a), s = Math.sin(box.a), dx = ball.x - box.x, dy = ball.y - box.y, lx = dx * c + dy * s, ly = dy * c - dx * s;
  let nx = lx - Math.max(-box.hw, Math.min(box.hw, lx)), ny = ly - Math.max(-box.hh, Math.min(box.hh, ly)), far = Math.hypot(nx, ny);
  if (far > ball.r) return;
  if (far > 1e-6) { nx /= far; ny /= far; }
  else {
    // The middle is already inside: out by the nearest side.
    const side = box.hw - Math.abs(lx), up = box.hh - Math.abs(ly);
    [nx, ny, far] = side < up ? [Math.sign(lx) || 1, 0, -side] : [0, Math.sign(ly) || 1, -up];
  }
  const wx = nx * c - ny * s, wy = nx * s + ny * c;
  out.push(touch(box, ball, wx, wy, ball.x - wx * ball.r, ball.y - wy * ball.r, ball.r - far));
}
function meet(a: Body, b: Body, out: Contact[]): void {
  const reach = (one: Body) => one.r || Math.hypot(one.hw, one.hh);
  if (Math.hypot(a.x - b.x, a.y - b.y) > reach(a) + reach(b)) return;
  if (a.r && b.r) {
    const far = Math.hypot(b.x - a.x, b.y - a.y) || 1e-6, nx = (b.x - a.x) / far, ny = (b.y - a.y) / far;
    out.push(touch(a, b, nx, ny, a.x + nx * a.r, a.y + ny * a.r, a.r + b.r - far));
  } else if (a.r) ballBox(a, b, out);
  else if (b.r) ballBox(b, a, out);
  else boxBox(a, b, out);
}
function walls(a: Body, world: DropWorld, out: Contact[]): void {
  const points: [number, number][] = a.r ? [] : corners(a);
  // Something as wide as the picture has no room between the sides.
  const sides = (a.r || a.hw) * 2 < world.width * 0.9 ? [[-1, 0, 0], [1, 0, world.width]] : [];
  for (const [nx, ny, edge] of [[0, 1, world.height], ...sides, ...(world.lid && (a.r || a.hh) * 2 < world.height * 0.9 ? [[0, -1, 0]] : [])]) {
    for (const [x, y] of a.r ? ([[a.x + nx * a.r, a.y + ny * a.r]] as [number, number][]) : points) {
      const deep = x * nx + y * ny - edge;
      if (deep >= 0) out.push(touch(a, null, nx, ny, x, y, deep));
    }
  }
}

function push(contact: Contact, px: number, py: number): void {
  const { a, b, x, y } = contact;
  a.vx -= px * a.im; a.vy -= py * a.im; a.w -= ((x - a.x) * py - (y - a.y) * px) * a.ii;
  if (b) { b.vx += px * b.im; b.vy += py * b.im; b.w += ((x - b.x) * py - (y - b.y) * px) * b.ii; }
}
function speedAt({ a, b, x, y }: Contact): [number, number] {
  const ax = a.vx - a.w * (y - a.y), ay = a.vy + a.w * (x - a.x);
  return b ? [b.vx - b.w * (y - b.y) - ax, b.vy + b.w * (x - b.x) - ay] : [-ax, -ay];
}
const heft = ({ a, b, x, y }: Contact, nx: number, ny: number): number => {
  const ra = (x - a.x) * ny - (y - a.y) * nx, rb = b ? (x - b.x) * ny - (y - b.y) * nx : 0;
  return 1 / (a.im + ra * ra * a.ii + (b ? b.im + rb * rb * b.ii : 0));
};

/** Where every body is, `fps` times a second, from the moment it enters until it is no longer needed or all is quiet. */
export function simulateDrop(specs: readonly DropBody[], world: DropWorld, fps: number): Map<string, DropPose[]> {
  const poses = new Map(specs.map((spec) => [spec.id, [] as DropPose[]])), dt = 1 / RATE, friction = world.friction ?? 0.45, scale = world.height / 1080;
  if (!specs.length) return poses;
  const start = Math.min(...specs.map((spec) => spec.from)), end = Math.max(...specs.map((spec) => spec.to)), waiting = [...specs].sort((a, b) => a.from - b.from);
  let bodies: Body[] = [], quiet = 0, frame = Math.ceil(start * fps - 1e-6);
  const enter = (spec: DropBody): Body => {
    const r = spec.round ? (spec.width + spec.height) / 4 : 0, mass = Math.max(1, r ? Math.PI * r * r : spec.width * spec.height), turn = r ? (mass * r * r) / 2 : (mass * (spec.width ** 2 + spec.height ** 2)) / 12;
    return { spec, x: spec.x, y: spec.y, a: spec.angle, vx: spec.vx ?? 0, vy: spec.vy ?? 0, w: spec.spin ?? 0, hw: spec.width / 2, hh: spec.height / 2, r, im: 1 / mass, ii: 1 / turn };
  };
  const keep = (time: number) => { for (const b of bodies) poses.get(b.spec.id)!.push({ time, x: b.x, y: b.y, angle: b.a }); };
  for (let step = 0; ; step++) {
    const time = start + step * dt;
    while (waiting.length && waiting[0].from <= time + 1e-9) { const body = enter(waiting.shift()!); bodies.push(body); poses.get(body.spec.id)!.push({ time: body.spec.from, x: body.x, y: body.y, angle: body.a }); quiet = 0; }
    bodies = bodies.filter((body) => body.spec.to > time + 1e-9);
    if (frame / fps <= time + 1e-9) { keep(frame / fps); frame++; }
    if (time > end || (!waiting.length && (!bodies.length || quiet > RATE * 0.35))) break;

    for (const b of bodies) b.vy += world.gravity * dt;
    const contacts: Contact[] = [];
    bodies.forEach((a, i) => { walls(a, world, contacts); for (let j = i + 1; j < bodies.length; j++) meet(a, bodies[j], contacts); });
    for (const c of contacts) {
      const [vx, vy] = speedAt(c), into = -(vx * c.nx + vy * c.ny);
      // Slow landings do not bounce, so that things come to rest.
      c.back = Math.max(into > world.gravity * dt * 3 + 40 * scale ? into * world.bounce : 0, Math.min(600 * scale, Math.max(0, c.deep - 0.5 * scale) * 0.12 * RATE * 0.5));
    }
    for (let round = 0; round < ROUNDS; round++) for (const c of contacts) {
      let [vx, vy] = speedAt(c);
      const pn = Math.max(0, c.pn + (c.back - (vx * c.nx + vy * c.ny)) * heft(c, c.nx, c.ny)), change = pn - c.pn;
      c.pn = pn;
      push(c, c.nx * change, c.ny * change);
      [vx, vy] = speedAt(c);
      const tx = -c.ny, ty = c.nx, most = friction * c.pn, pt = Math.max(-most, Math.min(most, c.pt - (vx * tx + vy * ty) * heft(c, tx, ty))), slide = pt - c.pt;
      c.pt = pt;
      push(c, tx * slide, ty * slide);
    }
    let still = world.gravity > 0 || bodies.every((b) => !b.vx && !b.vy);
    for (const b of bodies) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.w * dt;
      // A ball on the floor stops rolling at some point.
      if (b.r && world.gravity > 0) b.w *= 1 - 0.35 * dt;
      if (Math.hypot(b.vx, b.vy) > 9 * scale || Math.abs(b.w) > 0.05) still = false;
    }
    quiet = still ? quiet + 1 : 0;
  }
  return poses;
}

/** Leaves out every pose that a straight line between its neighbours already gives. */
export function thinPoses(poses: readonly DropPose[], pixels: number, angle: number): DropPose[] {
  if (poses.length < 3) return [...poses];
  const keep = new Set([0, poses.length - 1]), open: [number, number][] = [[0, poses.length - 1]];
  while (open.length) {
    const [from, to] = open.pop()!, a = poses[from], b = poses[to];
    let worst = 1, at = -1;
    for (let i = from + 1; i < to; i++) {
      const p = poses[i], t = (p.time - a.time) / (b.time - a.time || 1);
      const off = Math.max(Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y) / pixels, Math.abs(a.angle + (b.angle - a.angle) * t - p.angle) / angle);
      if (off > worst) { worst = off; at = i; }
    }
    if (at >= 0) { keep.add(at); open.push([from, at], [at, to]); }
  }
  return [...keep].sort((a, b) => a - b).map((i) => poses[i]);
}
