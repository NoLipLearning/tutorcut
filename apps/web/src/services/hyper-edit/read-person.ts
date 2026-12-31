import type { HyperPerson } from "@openreel/core";

/** Where the head is and whether the outline is good, from a person mask (its alpha). */
export function readPerson(mask: { width: number; height: number; data: Uint8ClampedArray }): HyperPerson | undefined {
  const { width, height, data } = mask;
  let filled = 0, edge = 0, top = -1, bottom = 0;
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      const a = data[(y * width + x) * 4 + 3];
      if (a > 128) row++;
      if (a > 50 && a < 205) edge++;
    }
    filled += row;
    if (row > width * 0.02) { if (top < 0) top = y; bottom = y; }
  }
  const area = filled / (width * height);
  if (top < 0 || area < 0.03) return undefined;
  let sx = 0, sy = 0, n = 0;
  for (let y = top; y <= top + (bottom - top) * 0.35; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 128) { sx += x; sy += y; n++; }
  return { x: n ? sx / n / width : 0.5, y: n ? sy / n / height : 0.4, area, clean: area > 0.05 && area < 0.8 && edge < filled * 0.3 };
}
