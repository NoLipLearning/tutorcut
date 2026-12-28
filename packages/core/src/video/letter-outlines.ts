/** Turns drawn letters into outlines, so that any font the text can use can also be cut out of a block. */
export interface OutlinePoint { readonly x: number; readonly y: number }
export interface LetterShape { readonly outer: readonly OutlinePoint[]; readonly holes: readonly (readonly OutlinePoint[])[] }

const area = (loop: readonly OutlinePoint[]): number => {
  let sum = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) sum += loop[j].x * loop[i].y - loop[i].x * loop[j].y;
  return sum / 2;
};

const inside = (p: OutlinePoint, loop: readonly OutlinePoint[]): boolean => {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
};

/** Drops points that lie within `off` of the line between their neighbours (Douglas-Peucker on an open run). */
function thin(run: readonly OutlinePoint[], off: number): OutlinePoint[] {
  const keep = new Uint8Array(run.length), todo: [number, number][] = [[0, run.length - 1]];
  keep[0] = keep[run.length - 1] = 1;
  while (todo.length) {
    const [from, to] = todo.pop()!, a = run[from], b = run[to], dx = b.x - a.x, dy = b.y - a.y, long = Math.hypot(dx, dy);
    let far = off, at = -1;
    for (let i = from + 1; i < to; i++) {
      const d = long > 1e-9 ? Math.abs((run[i].x - a.x) * dy - (run[i].y - a.y) * dx) / long : Math.hypot(run[i].x - a.x, run[i].y - a.y);
      if (d > far) { far = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; todo.push([from, at], [at, to]); }
  }
  return run.filter((_, i) => keep[i]);
}

function thinLoop(loop: readonly OutlinePoint[], off: number): OutlinePoint[] {
  // Cut the ring at two points that are far apart, so that neither half starts out as a single point.
  let far = 0, best = -1;
  loop.forEach((p, i) => { const d = Math.hypot(p.x - loop[0].x, p.y - loop[0].y); if (d > best) { best = d; far = i; } });
  return [...thin(loop.slice(0, far + 1), off).slice(0, -1), ...thin([...loop.slice(far), loop[0]], off).slice(0, -1)];
}

/** Reading a rim point by point cuts off every corner a little. A very short side between two longer ones becomes the corner it was. */
function sharpen(loop: readonly OutlinePoint[], short: number): OutlinePoint[] {
  const points = [...loop];
  for (let i = 0; i < points.length && points.length > 4; i++) {
    const n = points.length, a = points[(i + n - 1) % n], b = points[i], c = points[(i + 1) % n], d = points[(i + 2) % n];
    if (Math.hypot(c.x - b.x, c.y - b.y) >= short) continue;
    const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y, cross = ux * vy - uy * vx, mid = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
    const share = Math.abs(cross) > 1e-9 ? ((c.x - a.x) * vy - (c.y - a.y) * vx) / cross : 0, corner = { x: a.x + ux * share, y: a.y + uy * share };
    points[i] = Math.abs(cross) > 1e-9 && Math.hypot(corner.x - mid.x, corner.y - mid.y) < short * 1.5 ? corner : mid;
    points.splice((i + 1) % n, 1);
    i -= i + 1 === n ? 2 : 1;
  }
  return points;
}

/** `cover` says how much of each point is letter, 0 to 255, row by row. The result is in the same points, y down. */
export function traceLetters(cover: ArrayLike<number>, width: number, height: number, off = 0.3): LetterShape[] {
  const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= width || y >= height ? 0 : cover[y * width + x]);
  const HALF = 127.5, wide = width + 3, next = new Map<number, number>(), points = new Map<number, OutlinePoint>();
  /** The point where the edge from (x, y) to the right (or down) crosses the letter's rim. */
  const edge = (x: number, y: number, down: boolean): number => {
    const id = ((y + 1) * wide + x + 1) * 2 + (down ? 1 : 0);
    if (!points.has(id)) { const a = at(x, y), b = down ? at(x, y + 1) : at(x + 1, y), share = (HALF - a) / (b - a); points.set(id, down ? { x, y: y + share } : { x: x + share, y }); }
    return id;
  };
  for (let y = -1; y < height; y++) for (let x = -1; x < width; x++) {
    const a = at(x, y) > HALF ? 1 : 0, b = at(x + 1, y) > HALF ? 2 : 0, c = at(x + 1, y + 1) > HALF ? 4 : 0, d = at(x, y + 1) > HALF ? 8 : 0, kind = a | b | c | d;
    if (kind === 0 || kind === 15) continue;
    const top = () => edge(x, y, false), right = () => edge(x + 1, y, true), bottom = () => edge(x, y + 1, false), left = () => edge(x, y, true);
    // The letter is always on the right-hand side while walking along its rim.
    switch (kind) {
      case 1: next.set(top(), left()); break;
      case 2: next.set(right(), top()); break;
      case 3: next.set(right(), left()); break;
      case 4: next.set(bottom(), right()); break;
      case 5: next.set(top(), left()); next.set(bottom(), right()); break;
      case 6: next.set(bottom(), top()); break;
      case 7: next.set(bottom(), left()); break;
      case 8: next.set(left(), bottom()); break;
      case 9: next.set(top(), bottom()); break;
      case 10: next.set(right(), top()); next.set(left(), bottom()); break;
      case 11: next.set(right(), bottom()); break;
      case 12: next.set(left(), right()); break;
      case 13: next.set(top(), right()); break;
      case 14: next.set(left(), top()); break;
    }
  }
  const loops: OutlinePoint[][] = [];
  while (next.size) {
    const start = next.keys().next().value!, loop: OutlinePoint[] = [];
    for (let id: number | undefined = start; id !== undefined && next.has(id); ) { loop.push(points.get(id)!); const to: number = next.get(id)!; next.delete(id); id = to; }
    if (loop.length < 4 || Math.abs(area(loop)) < 3) continue;
    const few = sharpen(thinLoop(loop, off), off * 7);
    if (few.length >= 3) loops.push(few);
  }
  if (!loops.length) return [];
  // A ring inside an odd number of others is a hole; it belongs to the smallest ring around it.
  const sized = loops.map((loop) => ({ loop, size: Math.abs(area(loop)) })).sort((p, q) => q.size - p.size);
  const around = sized.map(({ loop }, i) => sized.slice(0, i).flatMap((other, j) => (inside(loop[0], other.loop) ? [j] : [])));
  const shapes = new Map<number, { outer: OutlinePoint[]; holes: OutlinePoint[][] }>();
  sized.forEach(({ loop }, i) => { if (around[i].length % 2 === 0) shapes.set(i, { outer: loop, holes: [] }); });
  sized.forEach(({ loop }, i) => { if (around[i].length % 2 === 1) shapes.get(around[i][around[i].length - 1])?.holes.push(loop); });
  return [...shapes.values()];
}
