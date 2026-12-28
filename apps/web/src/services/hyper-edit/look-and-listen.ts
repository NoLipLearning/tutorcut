/** Looks through clips and pictures for their best moments, and listens to a song. Everything stays on this computer. */
import {
  getBeatDetectionEngine,
  getPersonSegmentationEngine,
  listenToMusic,
  type HyperMoment,
  type HyperMusic,
  type HyperPerson,
  type HyperSource,
  type MediaItem,
} from "@openreel/core";
import { useEngineStore } from "../../stores/engine-store";
import { loadAudioBuffer } from "../../utils/load-audio-buffer";

const W = 96, H = 54;

export interface Measured { profile: NonNullable<HyperMoment["profile"]>; brightness: number; score: number; light?: { x: number; y: number }; luma: Float32Array }

/** How good one small picture is: sharp, lit and with some contrast. `next` is the same shot a moment later. */
export function measurePicture(rgba: Uint8ClampedArray, next?: Uint8ClampedArray): Measured {
  const luma = new Float32Array(W * H);
  let sum = 0, squares = 0, detail = 0, moved = 0, chroma = 0;
  for (let i = 0; i < luma.length; i++) {
    const o = i * 4, v = (0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]) / 255;
    luma[i] = v;
    chroma += (Math.max(rgba[o], rgba[o + 1], rgba[o + 2]) - Math.min(rgba[o], rgba[o + 1], rgba[o + 2])) / 255;
    sum += v;
    squares += v * v;
    if (next) moved += Math.abs(v - (0.299 * next[o] + 0.587 * next[o + 1] + 0.114 * next[o + 2]) / 255);
  }
  const brightness = sum / luma.length, contrast = Math.sqrt(Math.max(0, squares / luma.length - brightness ** 2));
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    detail += Math.abs(4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - W] - luma[i + W]);
  }
  detail /= luma.length;
  // The brightest spot counts as a light when the rest of the picture is clearly darker.
  let best = 0, at = 0;
  for (let y = 0; y + 6 <= H; y += 3) for (let x = 0; x + 6 <= W; x += 3) {
    let v = 0;
    for (let b = 0; b < 6; b++) for (let a = 0; a < 6; a++) v += luma[(y + b) * W + x + a] / 36;
    if (v > best) { best = v; at = y * W + x; }
  }
  const lit = 1 - Math.min(1, Math.abs(brightness - 0.45) / 0.45);
  const score = 0.3 * Math.min(1, detail / 0.12) + 0.3 * Math.min(1, contrast / 0.22) + 0.25 * lit + 0.15 * Math.min(1, moved / luma.length / 0.06);
  const profile = { contrast, detail, motion: moved / luma.length, chroma: chroma / luma.length };
  return { brightness, score, luma, profile, ...(best > 0.82 && best - brightness > 0.35 ? { light: { x: ((at % W) + 3) / W, y: (Math.floor(at / W) + 3) / H } } : {}) };
}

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

/** Good moments, spread out: at most `most`, none closer than `apart`, blurry and black ones only when there is nothing else. */
export function chooseMoments<T extends { time: number; score: number; brightness: number }>(found: readonly T[], most: number, apart: number): T[] {
  const fine = found.filter((item) => item.score > 0.22 && item.brightness > 0.04 && item.brightness < 0.96);
  const out: T[] = [];
  for (const item of [...(fine.length ? fine : found)].sort((a, b) => b.score - a.score)) {
    if (out.length < most && out.every((other) => Math.abs(other.time - item.time) >= apart)) out.push(item);
  }
  return out.sort((a, b) => a.time - b.time);
}

const surface = () => new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true })!;

export async function lookAtMedia(items: readonly MediaItem[], onProgress: (done: number) => void, signal?: AbortSignal): Promise<HyperSource[]> {
  const engine = useEngineStore.getState().videoEngine;
  if (!engine) throw new Error("The video engine is still loading");
  const ctx = surface(), person = getPersonSegmentationEngine();
  const small = (picture: ImageBitmap) => { ctx.drawImage(picture, 0, 0, W, H); return ctx.getImageData(0, 0, W, H).data; };
  let people = true, clock = 0;
  try { if (!person.isInitialized()) await person.initialize(); } catch { people = false; }
  const out: HyperSource[] = [], photos: Float32Array[] = [];
  for (const [index, item] of items.entries()) {
    signal?.throwIfAborted();
    const image = item.type === "image", duration = image ? 0 : item.metadata.duration;
    const count = image ? 1 : Math.max(2, Math.min(24, Math.ceil(duration * 1.5)));
    const found: (HyperMoment & { luma: Float32Array })[] = [];
    let width = item.metadata.width, height = item.metadata.height;
    for (let i = 0; i < count; i++) {
      signal?.throwIfAborted();
      const time = image ? 0 : ((i + 0.5) / count) * duration;
      const picture = image && item.blob ? await createImageBitmap(item.blob).catch(() => null) : await engine.decodeFrame(item, time);
      if (!picture) continue;
      width ||= picture.width;
      height ||= picture.height;
      const later = image ? null : await engine.decodeFrame(item, Math.min(duration - 0.02, time + 0.12));
      const pixels = small(picture), seen = measurePicture(pixels, later ? small(later) : undefined);
      later?.close();
      const mask = people && seen.score > 0.2 ? await person.getPersonMask(picture, { streamId: "hyper-edit", timestampMs: (clock += 60_000) }).catch(() => null) : null;
      picture.close();
      const who = mask ? readPerson(mask.mask) : undefined;
      found.push({ time, score: seen.score + (who ? 0.1 : 0), brightness: seen.brightness, profile: seen.profile, luma: seen.luma, ...(who ? { person: who } : {}), ...(seen.light ? { light: seen.light } : {}) });
      onProgress((index + (i + 1) / count) / items.length);
    }
    // The same photo twice would look like a mistake.
    if (image && found[0]) {
      const same = photos.some((other) => { let d = 0; for (let k = 0; k < other.length; k++) d += Math.abs(other[k] - found[0].luma[k]); return d / other.length < 0.012; });
      if (same) continue;
      photos.push(found[0].luma);
    }
    const moments = chooseMoments(found, 12, Math.min(1, duration / 12)).map(({ luma: _luma, ...moment }) => { void _luma; return moment; });
    if (moments.length && width > 0 && height > 0) out.push({ mediaId: item.id, kind: image ? "image" : "video", duration, width, height, moments });
    onProgress((index + 1) / items.length);
  }
  return out;
}

export async function listenToMedia(item: MediaItem): Promise<HyperMusic | null> {
  if (!item.blob) return null;
  const context = new OfflineAudioContext(1, 1, 44_100), buffer = await loadAudioBuffer(context, item.blob);
  if (!buffer || buffer.duration < 0.5) return null;
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) { const data = buffer.getChannelData(c); for (let i = 0; i < mono.length; i++) mono[i] += data[i] / buffer.numberOfChannels; }
  const { hits, rise } = listenToMusic(mono, buffer.sampleRate);
  // Bars only help when the tempo is sure; otherwise the hits lead.
  const beat = await getBeatDetectionEngine().analyzeAudioBuffer(buffer).catch(() => null);
  return { mediaId: item.id, duration: buffer.duration, hits, rise, bars: beat && beat.confidence > 0.6 ? beat.downbeats : [] };
}
