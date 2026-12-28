/** Collects what an "Effects Lab" effect needs besides the picture at hand: other moments of the clip and where the person is. */
import type { Effect } from "../types/timeline";
import { effectScope, findPerson, type MaskSource } from "./effect-scope";
import { isLabEffectType, labNeedsMoments, labNeedsPerson, reportLabPerson } from "./lab-types";
import type { LabSheet } from "./lab-effects";

/** Long side of a mask, and the most pixels the other moments may take together. */
const MASK_SIDE = 384, SHEET_SIDE = 8192, HALL_PIXELS = 9e6, STRIP_PIXELS = 26e6;

export const needsLabSheet = (effect: Effect): boolean =>
  isLabEffectType(effect.type) && typeof effect.params.amount === "number" && effect.params.amount > 0 && !effectScope(effect) &&
  (labNeedsMoments(effect.type) || labNeedsPerson(effect.type, effect.params));

/** The person finder answers a little differently for every picture size, so preview and export show it the same size. */
const FINDER_SIDE = 640;
async function personAt(picture: ImageBitmap, person: MaskSource): Promise<ImageData | null> {
  const long = Math.max(picture.width, picture.height);
  if (long === FINDER_SIDE) return person(picture);
  const { canvas, ctx } = canvasOf(Math.max(1, Math.round((picture.width / long) * FINDER_SIDE)), Math.max(1, Math.round((picture.height / long) * FINDER_SIDE)));
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const same = canvas.transferToImageBitmap();
  try {
    return await person(same);
  } finally {
    same.close();
  }
}

const wantsScene = (effect: Effect): boolean => (effect.type === "lab-perspective-theft" || effect.type === "lab-elastic-horizon") && labNeedsPerson(effect.type, effect.params);

const canvasOf = (width: number, height: number) => {
  const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
};

/** The box around the person, as shares of the picture; null when there is nobody. Specks do not count. */
export function personBox(mask: { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number }): { l: number; t: number; r: number; b: number } | null {
  const { data, width, height } = mask, rows = new Uint32Array(height), cols = new Uint32Array(width);
  let all = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 127) { rows[y]++; cols[x]++; all++; }
  // The person finder sees small "people" in patterns and stripes.
  if (all < width * height * 0.01) return null;
  const ends = (counts: Uint32Array, least: number) => { const hit = (n: number) => n >= least; return [counts.findIndex(hit), counts.length - [...counts].reverse().findIndex(hit)]; };
  const least = Math.max(1, Math.sqrt(all) * 0.06), [t, b] = ends(rows, least), [l, r] = ends(cols, least);
  return t < 0 || l < 0 ? null : { l: l / width, t: t / height, r: r / width, b: b / height };
}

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

/** The scene without the person: what is around them grows into the gap, from fine to coarse. Mask 1 tells where. */
function emptyScene(image: ImageBitmap, person: OffscreenCanvas, width: number, height: number): { scene: OffscreenCanvas; gap: OffscreenCanvas } {
  const gap = canvasOf(person.width, person.height), r = Math.max(2, Math.max(person.width, person.height) * 0.014);
  for (let i = 0; i < 24; i++) { const reach = i < 12 ? r : r / 2; gap.ctx.drawImage(person, Math.cos((i / 12) * Math.PI * 2) * reach, Math.sin((i / 12) * Math.PI * 2) * reach); }
  gap.ctx.drawImage(person, 0, 0);
  const full = canvasOf(width, height);
  full.ctx.drawImage(image, 0, 0, width, height);
  full.ctx.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 3; i++) full.ctx.drawImage(gap.canvas, 0, 0, width, height);
  const levels = [full.canvas];
  for (let last = full.canvas; Math.max(last.width, last.height) > 2; ) {
    const next = canvasOf(Math.max(1, Math.ceil(last.width / 2)), Math.max(1, Math.ceil(last.height / 2)));
    next.ctx.drawImage(last, 0, 0, next.canvas.width, next.canvas.height);
    // Half-empty points count fully, or the gap would stay grey for many levels.
    for (let i = 0; i < 2; i++) next.ctx.drawImage(next.canvas, 0, 0);
    levels.push(last = next.canvas);
  }
  let scene = levels[levels.length - 1];
  for (const level of levels.slice(0, -1).reverse()) {
    const next = canvasOf(level.width, level.height);
    next.ctx.drawImage(scene, 0, 0, level.width, level.height);
    next.ctx.drawImage(level, 0, 0);
    scene = next.canvas;
  }
  return { scene, gap: gap.canvas };
}

/** `moments` are the other pictures of the clip, in the order of labMoments. */
export async function buildLabSheet(effect: Effect, image: ImageBitmap, moments: readonly ImageBitmap[], person: MaskSource = findPerson): Promise<LabSheet> {
  // Two effects lift the person off the scene: picture 1 is then the scene without them.
  const fills = wantsScene(effect) ? 1 : 0, others = moments.length + fills, cells = 1 + others, cols = Math.ceil(Math.sqrt(cells)), wantsPerson = labNeedsPerson(effect.type, effect.params);
  const most = effect.type === "lab-time-cathedral" ? HALL_PIXELS : STRIP_PIXELS, rows = Math.ceil(others / cols);
  // The shadow only needs the shape of its moment, not the picture.
  const pictures = effect.type !== "lab-shadow-rebellion" && others > 0;
  const scale = Math.min(1, fills ? 960 / Math.max(image.width, image.height) : 1, Math.sqrt(most / (others * image.width * image.height || 1)), SHEET_SIDE / (cols * image.width), (SHEET_SIDE - 2048) / (Math.max(1, rows) * image.height));
  const cw = pictures ? Math.max(1, Math.floor(image.width * scale)) : 1, ch = pictures ? Math.max(1, Math.floor(image.height * scale)) : 1;
  const small = Math.min(1, MASK_SIDE / Math.max(image.width, image.height)), mw = Math.max(1, Math.round(image.width * small)), mh = Math.max(1, Math.round(image.height * small));
  const mt = pictures ? rows * ch : 0, maskRows = Math.ceil(cells / cols);
  const { canvas, ctx } = canvasOf(cols * Math.max(cw, mw), mt + maskRows * mh);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (pictures) moments.forEach((moment, i) => ctx.drawImage(moment, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch));
  const boxes: ReturnType<typeof personBox>[] = [];
  if (wantsPerson) for (const [i, picture] of [image, ...moments].entries()) {
    const mask = await personAt(picture, person), cut = canvasOf(mw, mh);
    if (mask) {
      const raw = canvasOf(mask.width, mask.height);
      raw.ctx.putImageData(mask, 0, 0);
      cut.ctx.drawImage(raw.canvas, 0, 0, mw, mh);
      // Where the clip itself is see-through there is no person either.
      cut.ctx.globalCompositeOperation = "destination-in";
      cut.ctx.drawImage(picture, 0, 0, mw, mh);
    }
    const small = cut.ctx.getImageData(0, 0, mw, mh);
    cleanMask(small);
    const box = personBox(small);
    boxes.push(box);
    if (!box) continue;
    cut.ctx.putImageData(small, 0, 0);
    cut.ctx.globalCompositeOperation = "source-in";
    cut.ctx.fillStyle = "#fff";
    cut.ctx.fillRect(0, 0, mw, mh);
    ctx.drawImage(cut.canvas, (i % cols) * mw, mt + Math.floor(i / cols) * mh);
    if (fills) {
      const { scene, gap } = emptyScene(picture, cut.canvas, cw, ch);
      ctx.drawImage(scene, 0, 0);
      ctx.drawImage(gap, (1 % cols) * mw, mt + Math.floor(1 / cols) * mh);
    }
  }
  const a = boxes[0] ?? { l: 0, t: 0, r: 1, b: 1 }, b = boxes[1] ?? a;
  // The shadow can come from another moment even when nobody stands in this one.
  const found = Boolean(boxes[0] || (effect.type === "lab-shadow-rebellion" && boxes[1]));
  if (wantsPerson) reportLabPerson(effect.id, found);
  let pixels: ImageData | null = null;
  return {
    canvas,
    get pixels() { return (pixels ??= ctx.getImageData(0, 0, canvas.width, canvas.height)); },
    uniforms: { cells, cols, cw, ch, mt, mw, mh, person: found ? 1 : 0, filled: fills && found ? 1 : 0, al: a.l, at: a.t, ar: a.r, ab: a.b, bl: b.l, bt: b.t, br: b.r, bb: b.b },
  };
}
