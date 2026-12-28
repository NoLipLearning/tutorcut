/** Outlines as rows of points, read off a drawing. */
export type Point = readonly [x: number, y: number];
export type Loop = Point[];

export const areaOf = (loop: Loop) => loop.reduce((sum, [x, y], i) => { const [a, b] = loop[(i + 1) % loop.length]; return sum + x * b - a * y; }, 0) / 2;
export const inside = ([x, y]: Point, loop: Loop) => {
  let is = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) if (loop[i][1] > y !== loop[j][1] > y && x < ((loop[j][0] - loop[i][0]) * (y - loop[i][1])) / (loop[j][1] - loop[i][1]) + loop[i][0]) is = !is;
  return is;
};

/** The lines along which a drawing is half see-through, each one closed. */
export function traceOutlines(alpha: ArrayLike<number>, width: number, height: number): Loop[] {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : alpha[y * width + x]), next = new Map<number, [number, Point]>();
  // A name for every crossing: on the line to the right of a dot (even) or below it (odd).
  const name = (x: number, y: number, down: number) => ((y + 1) * (width + 2) + x + 1) * 2 + down;
  const link = (from: readonly [number, Point], to: readonly [number, Point]) => { next.set(from[0], [to[0], to[1]]); };
  for (let y = -1; y < height; y++) for (let x = -1; x < width; x++) {
    const a = at(x, y), b = at(x + 1, y), c = at(x + 1, y + 1), d = at(x, y + 1), kind = (a > 127 ? 8 : 0) | (b > 127 ? 4 : 0) | (c > 127 ? 2 : 0) | (d > 127 ? 1 : 0);
    if (!kind || kind === 15) continue;
    const share = (p: number, q: number) => (127.5 - p) / (q - p);
    const top = () => [name(x, y, 0), [x + share(a, b), y] as Point] as const, right = () => [name(x + 1, y, 1), [x + 1, y + share(b, c)] as Point] as const;
    const low = () => [name(x, y + 1, 0), [x + share(d, c), y + 1] as Point] as const, left = () => [name(x, y, 1), [x, y + share(a, d)] as Point] as const;
    // Always with the letter on the same hand.
    if (kind === 1) link(low(), left()); else if (kind === 2) link(right(), low()); else if (kind === 3) link(right(), left()); else if (kind === 4) link(top(), right());
    else if (kind === 5) { link(top(), left()); link(low(), right()); } else if (kind === 6) link(top(), low()); else if (kind === 7) link(top(), left());
    else if (kind === 8) link(left(), top()); else if (kind === 9) link(low(), top()); else if (kind === 10) { link(left(), low()); link(right(), top()); }
    else if (kind === 11) link(right(), top()); else if (kind === 12) link(left(), right()); else if (kind === 13) link(low(), right()); else link(left(), low());
  }
  const loops: Loop[] = [];
  while (next.size) {
    const first = next.keys().next().value as number, loop: Loop = [];
    for (let key = first; ; ) { const step = next.get(key); if (!step) break; next.delete(key); loop.push(step[1]); key = step[0]; if (key === first) break; }
    if (loop.length > 6 && Math.abs(areaOf(loop)) > 6) loops.push(loop);
  }
  return loops;
}

/** Leaves out the points that a straight line would pass anyway. */
export function simplify(loop: Loop, slack: number): Loop {
  const far = (from: number, to: number): number[] => {
    const [x, y] = loop[from], [a, b] = loop[to % loop.length], dx = a - x, dy = b - y, long = Math.hypot(dx, dy) || 1;
    let most = slack, best = -1;
    for (let i = from + 1; i < to; i++) { const [p, q] = loop[i % loop.length], off = Math.hypot(a - x, b - y) < 1e-6 ? Math.hypot(p - x, q - y) : Math.abs((p - x) * dy - (q - y) * dx) / long; if (off > most) { most = off; best = i; } }
    return best < 0 ? [from] : [...far(from, best), ...far(best, to)];
  };
  let start = 0;
  for (let i = 1; i < loop.length; i++) if (loop[i][0] < loop[start][0]) start = i;
  loop = [...loop.slice(start), ...loop.slice(0, start)];
  let across = 0;
  for (let i = 1; i < loop.length; i++) if (Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]) > Math.hypot(loop[across][0] - loop[0][0], loop[across][1] - loop[0][1])) across = i;
  return [...far(0, across), ...far(across, loop.length)].map((i) => loop[i]);
}
