/** Cuts the person out of a photo, so they can stand in a 3D scene. Everything stays on this computer. */
import { getPersonSegmentationEngine } from "@openreel/core";

/**
 * Tidies the shape of a person: closes the holes inside it, drops the crumbs around it and firms up its edge.
 * `alpha` is how sure the finder is, 0 to 255. Returns null when there is nobody worth cutting out.
 */
export function tidyShape(alpha: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray | null {
  const size = width * height, part = new Int32Array(size), stack: number[] = [];
  let parts = 0;
  const flood = (from: number, inside: boolean) => {
    parts++;
    let count = 0, rim = false;
    part[from] = parts;
    stack.push(from);
    while (stack.length) {
      const i = stack.pop()!, x = i % width, y = (i - x) / width;
      count++;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) rim = true;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1]) if (j >= 0 && !part[j] && alpha[j] > 127 === inside) { part[j] = parts; stack.push(j); }
    }
    return { id: parts, count, rim };
  };
  const holes = new Set<number>(), people: { id: number; count: number }[] = [];
  for (let i = 0; i < size; i++) if (!part[i]) {
    const inside = alpha[i] > 127, found = flood(i, inside);
    if (inside) people.push(found);
    // A gap between an arm and the body is real; one bigger than this is not a mistake of the finder.
    else if (!found.rim && found.count < size * 0.006) holes.add(found.id);
  }
  const biggest = Math.max(0, ...people.map((one) => one.count));
  if (biggest < size * 0.03) return null;
  const keep = new Set(people.filter((one) => one.count > biggest * 0.12).map((one) => one.id));
  const near = (i: number) => {
    const x = i % width, y = (i - x) / width;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (x + dx >= 0 && y + dy >= 0 && x + dx < width && y + dy < height && keep.has(part[i + dy * width + dx])) return true;
    return false;
  };
  const out = new Uint8ClampedArray(size);
  for (let i = 0; i < size; i++) {
    if (holes.has(part[i])) out[i] = 255;
    else if (alpha[i] > 127 ? keep.has(part[i]) : alpha[i] > 40 && near(i)) { const t = Math.max(0, Math.min(1, (alpha[i] / 255 - 0.3) / 0.45)); out[i] = 255 * t * t * (3 - 2 * t); }
  }
  return out;
}

const surface = (width: number, height: number) => {
  const canvas = new OffscreenCanvas(width, height);
  return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true })! };
};

/** True when a good part of the picture is see-through already. */
export function hasCutOut(picture: ImageBitmap): boolean {
  const { ctx } = surface(48, 48);
  ctx.drawImage(picture, 0, 0, 48, 48);
  const { data } = ctx.getImageData(0, 0, 48, 48);
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 30) clear++;
  return clear > 48 * 48 * 0.04;
}

let clock = 0;
/** The person of a photo on their own, cropped to their shape, or null when nobody is clearly there. */
export async function cutOutPerson(picture: ImageBitmap): Promise<Blob | null> {
  const engine = getPersonSegmentationEngine();
  if (!engine.isInitialized()) await engine.initialize();
  const found = await engine.getPersonMask(picture, { streamId: "scene-cut-out", timestampMs: (clock += 60_000) });
  if (!found) return null;
  const { width, height, data } = found.mask, alpha = new Uint8ClampedArray(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  const shape = tidyShape(alpha, width, height);
  if (!shape) return null;
  let left = width, right = 0, top = height, bottom = 0;
  const mask = surface(width, height), image = mask.ctx.createImageData(width, height);
  shape.forEach((value, i) => {
    image.data[i * 4 + 3] = value;
    if (value > 20) { const x = i % width, y = (i - x) / width; left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); }
  });
  mask.ctx.putImageData(image, 0, 0);
  const scale = Math.min(1, 2048 / Math.max(picture.width, picture.height)), w = picture.width * scale, h = picture.height * scale;
  const x = (left / width) * w, y = (top / height) * h, cut = surface(Math.max(1, Math.ceil(((right - left) / width) * w)), Math.max(1, Math.ceil(((bottom - top) / height) * h)));
  cut.ctx.imageSmoothingQuality = "high";
  cut.ctx.drawImage(mask.canvas, -x, -y, w, h);
  cut.ctx.globalCompositeOperation = "source-in";
  cut.ctx.drawImage(picture, -x, -y, w, h);
  return cut.canvas.convertToBlob({ type: "image/png" });
}
