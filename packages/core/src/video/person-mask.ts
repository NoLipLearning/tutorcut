/**
 * The person finder leaves holes in striped clothes and takes a plant for a hand. This keeps the biggest shape and any
 * other at least a quarter of its size, and fills holes in it. The space between an arm on a hip and the body is closed too: it looks just like a hole.
 */
export function cleanMask({ data, width, height }: { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number }): void {
  const seen = new Uint8Array(width * height), queue = new Int32Array(width * height);
  const parts = (solid: boolean, data: Uint8ClampedArray) => {
    const found: { cells: Int32Array; edge: boolean }[] = [];
    seen.fill(0);
    for (let start = 0; start < seen.length; start++) {
      if (seen[start] || data[start * 4 + 3] > 127 !== solid) continue;
      let end = 1, edge = false;
      queue[0] = start; seen[start] = 1;
      for (let i = 0; i < end; i++) {
        const at = queue[i], x = at % width, y = (at - x) / width;
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) edge = true;
        for (const [next, ok] of [[at - 1, x > 0], [at + 1, x < width - 1], [at - width, y > 0], [at + width, y < height - 1]] as const) {
          if (ok && !seen[next] && data[next * 4 + 3] > 127 === solid) { seen[next] = 1; queue[end++] = next; }
        }
      }
      found.push({ cells: queue.slice(0, end), edge });
    }
    return found;
  };
  const shapes = parts(true, data), biggest = Math.max(0, ...shapes.map((shape) => shape.cells.length));
  const body = shapes.reduce((sum, shape) => sum + (shape.cells.length < biggest / 4 ? 0 : shape.cells.length), 0);
  const paint = (cells: Int32Array, value: number, grow: boolean) => {
    for (const at of cells) {
      data[at * 4 + 3] = value;
      // The soft rim goes the same way.
      if (grow) for (const next of [at - 1, at + 1, at - width, at + width, at - 2, at + 2, at - 2 * width, at + 2 * width]) if (next >= 0 && next < seen.length && (value > 127 ? data[next * 4 + 3] > 127 : data[next * 4 + 3] <= 127)) data[next * 4 + 3] = value;
    }
  };
  for (const shape of shapes) if (shape.cells.length < biggest / 4) paint(shape.cells, 0, true);
  // A hole often opens to the outside, at the side of an arm for one. A point with the person in at least seven of the
  // eight directions counts as inside; the space next to a raised hand is open above, so it stays.
  const around = new Uint8Array(width * height), inside = new Uint8ClampedArray(data.length).fill(255), met = new Uint8Array(width * height);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      // Walks away from the side it looks at, so the neighbour it asks is always done already.
      const x = dx > 0 ? width - 1 - i : i, y = dy > 0 ? height - 1 - j : j, u = x + dx, v = y + dy, at = y * width + x;
      met[at] = data[at * 4 + 3] > 127 || (u >= 0 && v >= 0 && u < width && v < height && met[v * width + u]) ? 1 : 0;
      around[at] += met[at];
    }
  }
  for (let at = 0; at < around.length; at++) if (around[at] >= 7 && data[at * 4 + 3] <= 127) inside[at * 4 + 3] = 0;
  for (const hole of parts(false, inside)) if (hole.cells.length < body / 3) paint(hole.cells, 255, true);
  // Whatever is closed in completely now.
  for (const hole of parts(false, data)) if (!hole.edge && hole.cells.length < body / 3) paint(hole.cells, 255, true);
}
