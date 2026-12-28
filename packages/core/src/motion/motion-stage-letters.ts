import * as THREE from "three";
import { areaOf, inside, simplify, traceOutlines, type Loop, type Point } from "../video/outline-trace";

/**
 * Solid letters: the outline of every letter is read off a drawing of it, so any font and any alphabet works, and is
 * then given a front, a rounded edge, sides and a back. Bending happens later, on the graphics card.
 */
const SIZE = 180, PAD = 6;
export const PART_FRONT = 0, PART_EDGE = 1, PART_SIDE = 2;

/** Cuts long straight stretches, so they can follow a curve. */
const divide = (loop: Loop, longest: number): Loop => loop.flatMap(([x, y], i) => {
  const [a, b] = loop[(i + 1) % loop.length], parts = Math.max(1, Math.ceil(Math.hypot(a - x, b - y) / longest));
  return Array.from({ length: parts }, (_, k): Point => [x + ((a - x) * k) / parts, y + ((b - y) * k) / parts]);
});

interface Glyph { readonly wide: number; readonly shapes: readonly { readonly outer: Loop; readonly holes: readonly Loop[] }[] }
const glyphs = new Map<string, Glyph>();

const LINKED = /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/;
/** Letters one by one, or whole words where letters join each other. */
export function lettersOf(words: string): string[] {
  if (LINKED.test(words)) return words.split(/(\s+)/).filter(Boolean);
  const Splitter = (Intl as unknown as { Segmenter?: new () => { segment(text: string): Iterable<{ segment: string }> } }).Segmenter;
  return Splitter ? Array.from(new Splitter().segment(words), (one) => one.segment) : Array.from(words);
}

function glyphOf(letter: string, font: (size: number) => string): Glyph {
  const key = font(1) + letter, kept = glyphs.get(key);
  if (kept) return kept;
  const make = (w: number, h: number) => (typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width: w, height: h }) : new OffscreenCanvas(w, h));
  const ruler = make(4, 4).getContext("2d") as CanvasRenderingContext2D;
  ruler.font = font(SIZE);
  const box = ruler.measureText(letter), w = Math.ceil(box.actualBoundingBoxLeft + box.actualBoundingBoxRight) + PAD * 2, h = Math.ceil(box.actualBoundingBoxAscent + box.actualBoundingBoxDescent) + PAD * 2;
  let shapes: Glyph["shapes"] = [];
  if (letter.trim() && w > PAD * 2 && h > PAD * 2) {
    const ctx = make(w, h).getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D, left = box.actualBoundingBoxLeft + PAD, up = box.actualBoundingBoxAscent + PAD;
    ctx.font = font(SIZE); ctx.fillText(letter, left, up);
    const data = ctx.getImageData(0, 0, w, h).data, alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    const loops = traceOutlines(alpha, w, h).map((loop) => divide(simplify(loop, 0.32), SIZE / 7).map(([x, y]): Point => [(x + 0.5 - left) / SIZE, (up - y - 0.5) / SIZE]));
    // Whatever lies inside an odd number of others is a hole.
    const deep = loops.map((loop, i) => loops.reduce((sum, other, k) => sum + (k !== i && inside(loop[0], other) ? 1 : 0), 0));
    shapes = loops.flatMap((outer, i) => (deep[i] % 2 ? [] : [{ outer: areaOf(outer) < 0 ? [...outer].reverse() : outer, holes: loops.filter((hole, k) => deep[k] === deep[i] + 1 && inside(hole[0], outer)).map((hole) => (areaOf(hole) > 0 ? [...hole].reverse() : hole)) }]));
  }
  const glyph = { wide: box.width / SIZE, shapes };
  if (glyphs.size > 400) glyphs.delete(glyphs.keys().next().value!);
  glyphs.set(key, glyph);
  return glyph;
}

/** Cuts a face into triangles. The cutter now and then slips in a tight corner, so several cuts are tried and the one that covers the face exactly is kept. */
function cutUp(outline: readonly Loop[], inner: readonly Loop[]): number[][] {
  const points = inner.flat(), wanted = Math.abs(inner.reduce((sum, loop) => sum + areaOf(loop), 0));
  let best: number[][] = [], least = Infinity;
  for (const [loops, turn] of [[inner, 0], [outline, 0], [outline, 0.37], [inner, 0.37], [outline, 1.1], [inner, 1.1], [outline, 2.3]] as const) {
    const c = Math.cos(turn), s = Math.sin(turn), [outer, ...holes] = loops.map((loop) => loop.map(([x, y]) => new THREE.Vector2(x * c - y * s, x * s + y * c)));
    const faces = THREE.ShapeUtils.triangulateShape(outer, holes);
    const off = Math.abs(faces.reduce((sum, face) => sum + Math.abs(areaOf(face.map((i) => points[i]))), 0) - wanted) / wanted;
    if (off < least) { least = off; best = faces; }
    if (off < 1e-4) break;
  }
  return best;
}

/**
 * One line of letters around x = 0, standing on y = 0, a capital letter 1 high. `spot` holds, for every point, the middle
 * of its letter, the number of the letter, the number of its word, and 1 for points that belong to the back.
 */
export function letterGeometry(words: string, font: (size: number) => string, bevel: number): { geometry: THREE.BufferGeometry; wide: number; count: number; rims: Float32Array } {
  const letters = lettersOf(words), tall = Math.max(0.3, ...glyphOf("H", font).shapes.flatMap(({ outer }) => outer.map(([, y]) => y))) || 0.72;
  const position: number[] = [], normal: number[] = [], spot: number[] = [], part: number[] = [], index: number[] = [], rims: number[] = [];
  // Where every letter starts, with the spacing the font wants between pairs.
  const ruler = (typeof OffscreenCanvas === "undefined" ? document.createElement("canvas") : new OffscreenCanvas(4, 4)).getContext("2d") as CanvasRenderingContext2D;
  ruler.font = font(SIZE);
  const starts: number[] = [];
  let text = "";
  for (const letter of letters) { starts.push(ruler.measureText(text + letter).width / SIZE - glyphOf(letter, font).wide); text += letter; }
  const wide = Math.max(1e-3, ruler.measureText(words).width / SIZE);
  let word = 0;
  letters.forEach((letter, number) => {
    if (!letter.trim()) { word++; return; }
    const { shapes, wide: own } = glyphOf(letter, font), from = starts[number] - wide / 2, middle = (from + own / 2) / tall;
    const put = (x: number, y: number, z: number, n: readonly [number, number, number], kind: number, back: number) => {
      position.push((x + from) / tall, y / tall, z); normal.push(...n); spot.push(middle, number, word, back); part.push(kind);
      return position.length / 3 - 1;
    };
    for (const { outer, holes } of shapes) {
      const loops = [outer, ...holes], outs = loops.map((loop) => loop.map(([x, y], i): Point => {
        const [px, py] = loop[(i + loop.length - 1) % loop.length], [nx, ny] = loop[(i + 1) % loop.length], a = Math.hypot(x - px, y - py) || 1, b = Math.hypot(nx - x, ny - y) || 1;
        const ox = (y - py) / a + (ny - y) / b, oy = -(x - px) / a - (nx - x) / b, long = Math.hypot(ox, oy) || 1;
        // At a sharp corner the edge stays as wide as elsewhere, within reason.
        const reach = Math.min(1.8, 2 / Math.max(0.6, long));
        return [(ox / long) * reach, (oy / long) * reach];
      }));
      const wideEdge = bevel * tall, inner = loops.map((loop, k) => loop.map(([x, y], i): Point => [x - outs[k][i][0] * wideEdge, y - outs[k][i][1] * wideEdge]));
      const faces = cutUp(loops, inner);
      for (const back of [0, 1]) {
        const first = position.length / 3;
        for (const loop of inner) for (const [x, y] of loop) put(x, y, 0, [0, 0, back ? -1 : 1], back ? PART_SIDE : PART_FRONT, back);
        for (const [a, b, c] of faces) index.push(first + a, first + (back ? c : b), first + (back ? b : c));
      }
      loops.forEach((loop, k) => {
        const flat = (i: number): Point => { const [x, y] = outs[k][i], long = Math.hypot(x, y) || 1; return [x / long, y / long]; };
        const ring = (points: Loop, z: number, up: number, kind: number, back: number) => points.map(([x, y], i) => { const [a, b] = flat(i), side = Math.sqrt(1 - up * up); return put(x, y, z, [a * side, b * side, up], kind, back); });
        // Two steps make the edge look round.
        const half = loop.map(([x, y], i): Point => [x - outs[k][i][0] * wideEdge * 0.3, y - outs[k][i][1] * wideEdge * 0.3]);
        const rings: [number[], number[]][] = [
          [ring(inner[k], 0, 0.92, PART_EDGE, 0), ring(half, -bevel * 0.3, 0.7, PART_EDGE, 0)], [ring(half, -bevel * 0.3, 0.7, PART_EDGE, 0), ring(loop, -bevel, 0.25, PART_EDGE, 0)],
          [ring(loop, -bevel, 0, PART_SIDE, 0), ring(loop, bevel, 0, PART_SIDE, 1)], [ring(loop, bevel, -0.4, PART_SIDE, 1), ring(inner[k], 0, -0.9, PART_SIDE, 1)],
        ];
        for (const [near, far] of rings) for (let i = 0; i < loop.length; i++) { const j = (i + 1) % loop.length; index.push(near[i], far[i], near[j], near[j], far[i], far[j]); }
        for (let i = 0; i < loop.length; i += 2) rims.push((loop[i][0] + from) / tall, loop[i][1] / tall, middle, number, word, ...flat(i));
      });
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3)); geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("spot", new THREE.Float32BufferAttribute(spot, 4)); geometry.setAttribute("part", new THREE.Float32BufferAttribute(part, 1));
  geometry.setIndex(index);
  return { geometry, wide: wide / tall, count: letters.length, rims: new Float32Array(rims) };
}
