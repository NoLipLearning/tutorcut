/**
 * What stands out in a picture without a person: a cup on a table, a car on a street, a logo. Effects that belong on
 * the person go there, in a clip where nobody was found. It looks for what differs in color from the picture's own
 * edges, and takes the biggest such piece near the middle. Null when nothing stands out.
 */
export function standoutMask(data: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray | null {
  const all = width * height, rim = Math.max(1, Math.round(Math.min(width, height) * 0.08));
  // Every side has its own background color: a table below, a wall above.
  const sides = [[0, 0, width, rim], [0, height - rim, width, height], [0, 0, rim, height], [width - rim, 0, width, height]].map(([x0, y0, x1, y1]) => {
    const sum = [0, 0, 0];
    let count = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { for (let k = 0; k < 3; k++) sum[k] += data[(y * width + x) * 4 + k]; count++; }
    return sum.map((v) => v / count);
  });
  const far = new Float32Array(all), steps = new Uint32Array(64);
  let most = 0;
  for (let i = 0; i < all; i++) {
    far[i] = Math.min(...sides.map((side) => Math.hypot(data[i * 4] - side[0], data[i * 4 + 1] - side[1], data[i * 4 + 2] - side[2])));
    most = Math.max(most, far[i]);
  }
  if (most < 24) return null;
  for (const v of far) steps[Math.min(63, Math.floor((v / most) * 64))]++;
  // The level that parts the two groups best (Otsu).
  let whole = 0, below = 0, sum = 0, best = 0, level = 32;
  for (let i = 0; i < 64; i++) whole += i * steps[i];
  for (let i = 0; i < 63; i++) {
    below += steps[i]; sum += i * steps[i];
    const above = all - below;
    if (!below || !above) continue;
    const apart = below * above * (sum / below - (whole - sum) / above) ** 2;
    if (apart > best) { best = apart; level = i + 1; }
  }
  const over = (level / 64) * most, piece = new Int32Array(all).fill(-1), found: { id: number; worth: number; area: number }[] = [], queue = new Int32Array(all);
  for (let start = 0; start < all; start++) {
    if (piece[start] >= 0 || far[start] < over) continue;
    const id = found.length;
    let head = 0, tail = 0, worth = 0;
    queue[tail++] = start; piece[start] = id;
    while (head < tail) {
      const i = queue[head++], x = i % width, y = (i - x) / width;
      worth += Math.max(0.1, 1 - Math.hypot(x / width - 0.5, y / height - 0.5) * 1.6);
      for (const [j, ok] of [[i - 1, x > 0], [i + 1, x < width - 1], [i - width, y > 0], [i + width, y < height - 1]] as const) if (ok && piece[j] < 0 && far[j] >= over) { piece[j] = id; queue[tail++] = j; }
    }
    found.push({ id, worth, area: tail });
  }
  const chosen = found.sort((a, b) => b.worth - a.worth)[0];
  if (!chosen || chosen.area < all * 0.03 || chosen.area > all * 0.75) return null;
  const out = new Uint8ClampedArray(all * 4);
  for (let i = 0; i < all; i++) if (piece[i] === chosen.id) out[i * 4 + 3] = 255;
  // Holes inside belong to it: whatever the outside cannot reach.
  const outside = new Uint8Array(all);
  let head = 0, tail = 0;
  const reach = (i: number) => { if (!outside[i] && piece[i] !== chosen.id) { outside[i] = 1; queue[tail++] = i; } };
  for (let x = 0; x < width; x++) { reach(x); reach(all - 1 - x); }
  for (let y = 0; y < height; y++) { reach(y * width); reach(y * width + width - 1); }
  while (head < tail) { const i = queue[head++], x = i % width; if (x > 0) reach(i - 1); if (x < width - 1) reach(i + 1); if (i >= width) reach(i - width); if (i < all - width) reach(i + width); }
  for (let i = 0; i < all; i++) if (!outside[i]) out[i * 4 + 3] = 255;
  return out;
}
