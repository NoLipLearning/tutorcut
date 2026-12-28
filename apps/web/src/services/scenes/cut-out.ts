/** Cuts the person out of a photo, so they can stand in a 3D scene. Everything stays on this computer. */
import { getPersonSegmentationEngine } from "@openreel/core";

/**
 * Tidies the shape of a person: closes the holes inside it, drops the crumbs around it and firms up its edge.
 * `alpha` is the shape, 0 to 255, and `sure` how sure the finder is of each spot: besides the main person, only
 * something it is sure of stays. Returns null when there is nobody worth cutting out.
 */
export function tidyShape(alpha: Uint8ClampedArray, width: number, height: number, sure: Uint8ClampedArray = alpha): Uint8ClampedArray | null {
  const size = width * height, part = new Int32Array(size), stack: number[] = [];
  let parts = 0;
  const flood = (from: number, inside: boolean) => {
    parts++;
    let count = 0, trust = 0, rim = false;
    part[from] = parts;
    stack.push(from);
    while (stack.length) {
      const i = stack.pop()!, x = i % width, y = (i - x) / width;
      count++;
      trust += sure[i];
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) rim = true;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1]) if (j >= 0 && !part[j] && alpha[j] > 127 === inside) { part[j] = parts; stack.push(j); }
    }
    return { id: parts, count, trust, rim };
  };
  const holes = new Set<number>(), people: { id: number; count: number; trust: number }[] = [];
  for (let i = 0; i < size; i++) if (!part[i]) {
    const inside = alpha[i] > 127, found = flood(i, inside);
    if (inside) people.push(found);
    // A gap between an arm and the body is real; one bigger than this is not a mistake of the finder.
    else if (!found.rim && found.count < size * 0.006) holes.add(found.id);
  }
  const main = people.reduce<(typeof people)[number] | null>((best, one) => (best && best.trust >= one.trust ? best : one), null);
  if (!main || main.count < size * 0.03) return null;
  const keep = new Set(people.filter((one) => one === main || (one.count > main.count * 0.12 && one.trust > one.count * 180)).map((one) => one.id));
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

/** What several looks at one picture agree on: the wide ones and, when there are any, the close ones, which see more and count for more. */
export function agree(wide: readonly Uint8ClampedArray[], close: readonly Uint8ClampedArray[] = []): { alpha: Uint8ClampedArray; sure: Uint8ClampedArray } {
  const size = wide[0].length, total = wide.length + close.length * 1.5, alpha = new Uint8ClampedArray(size), sure = new Uint8ClampedArray(size);
  for (let i = 0; i < size; i++) {
    let sum = 0;
    for (const look of wide) sum += look[i];
    for (const look of close) sum += look[i] * 1.5;
    sure[i] = sum / total;
    alpha[i] = (sum / total - 0.4 * 255) * 5;
  }
  return { alpha, sure };
}

type Box = { x: number; y: number; w: number; h: number };
/** The part of the picture that holds the person, with some room around it, as shares of the picture. */
export function around(alpha: Uint8ClampedArray, width: number, height: number): Box | null {
  let left = width, right = 0, top = height, bottom = 0;
  alpha.forEach((value, i) => { if (value > 127) { const x = i % width, y = (i - x) / width; left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); } });
  if (right <= left) return null;
  const roomX = (right - left) * 0.12, roomY = (bottom - top) * 0.12;
  left = Math.max(0, left - roomX); top = Math.max(0, top - roomY); right = Math.min(width, right + roomX); bottom = Math.min(height, bottom + roomY);
  return { x: left / width, y: top / height, w: (right - left) / width, h: (bottom - top) / height };
}

/** How sure the finder is of a shape, 0 to 255: people come out near 250, a cat near 220, shelves and planets near 200 and below. */
export function certainty(shape: Uint8ClampedArray, sure: Uint8ClampedArray): number {
  let count = 0, trust = 0;
  shape.forEach((value, i) => { if (value > 127) { count++; trust += sure[i]; } });
  return count ? trust / count : 0;
}
export const PROBABLY = 208, SURELY = 238;

let clock = 0;
/** The person of a photo on their own, cropped to their shape, or null when nobody is clearly there: the finder must be at least `certain`. */
export async function cutOutPerson(picture: ImageBitmap, certain = PROBABLY): Promise<Blob | null> {
  const engine = getPersonSegmentationEngine();
  if (!engine.isInitialized()) await engine.initialize();
  const long = Math.min(768, Math.max(picture.width, picture.height)) / Math.max(picture.width, picture.height), width = Math.max(1, Math.round(picture.width * long)), height = Math.max(1, Math.round(picture.height * long));
  // The finder makes mistakes that differ with how a picture is shown to it. A photo has time for more than one look.
  const look = async ({ x, y, w, h }: Box, mirrored: boolean): Promise<Uint8ClampedArray | null> => {
    const shown = surface(Math.max(1, Math.round(w * width)), Math.max(1, Math.round(h * height)));
    if (mirrored) shown.ctx.setTransform(-1, 0, 0, 1, shown.canvas.width, 0);
    shown.ctx.imageSmoothingQuality = "high";
    shown.ctx.drawImage(picture, x * picture.width, y * picture.height, w * picture.width, h * picture.height, 0, 0, shown.canvas.width, shown.canvas.height);
    const frame = shown.canvas.transferToImageBitmap();
    try {
      const found = await engine.getPersonMask(frame, { streamId: "scene-cut-out", timestampMs: (clock += 60_000) });
      if (!found) return null;
      const small = surface(found.mask.width, found.mask.height), whole = surface(width, height);
      small.ctx.putImageData(found.mask, 0, 0);
      if (mirrored) whole.ctx.setTransform(-1, 0, 0, 1, (2 * x + w) * width, 0);
      whole.ctx.imageSmoothingQuality = "high";
      whole.ctx.drawImage(small.canvas, x * width, y * height, w * width, h * height);
      const { data } = whole.ctx.getImageData(0, 0, width, height);
      return Uint8ClampedArray.from({ length: width * height }, (_, i) => data[i * 4 + 3]);
    } finally { frame.close(); }
  };
  const all = { x: 0, y: 0, w: 1, h: 1 }, wide = [await look(all, false), await look(all, true)].filter((one) => one !== null);
  const part = wide.length ? around(agree(wide).alpha, width, height) : null;
  if (!part) return null;
  const { alpha, sure } = agree(wide, [await look(part, false), await look(part, true)].filter((one) => one !== null));
  const shape = tidyShape(alpha, width, height, sure);
  if (!shape || certainty(shape, sure) < certain) return null;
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
