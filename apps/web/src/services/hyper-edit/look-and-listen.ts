/** Looks through clips and pictures for their best moments, and listens to a song. Everything stays on this computer. */
import {
  applyExposure,
  calmFor,
  getBeatDetectionEngine,
  getPersonSegmentationEngine,
  liftFor,
  listenToMusic,
  lookToText,
  measureLight,
  readLook,
  standoutMask,
  type HyperLift,
  type HyperMoment,
  type HyperMusic,
  type HyperSource,
  type MediaItem,
} from "@openreel/core";
import { useEngineStore } from "../../stores/engine-store";
import { loadAudioBuffer } from "../../utils/load-audio-buffer";
import { LOOK_EDGE, pointsOf } from "../clip-light-service";
import { readPerson } from "./read-person";

export { readPerson };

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

/** Where the eye goes in a small picture: to what moves until `next`, or else to what stands out. */
export function spotOf(rgba: Uint8ClampedArray, next?: Uint8ClampedArray): { x: number; y: number } | undefined {
  let sx = 0, sy = 0, all = 0, places = 0;
  if (next) for (let i = 0; i < W * H; i++) {
    const o = i * 4, d = Math.max(Math.abs(rgba[o] - next[o]), Math.abs(rgba[o + 1] - next[o + 1]), Math.abs(rgba[o + 2] - next[o + 2]));
    if (d > 26) { sx += (i % W) * d; sy += Math.floor(i / W) * d; all += d; places++; }
  }
  // A whole picture that moves is a moving camera.
  if (places > W * H * 0.004 && places < W * H * 0.3) return { x: (sx / all + 0.5) / W, y: (sy / all + 0.5) / H };
  const mask = standoutMask(rgba, W, H);
  if (!mask) return undefined;
  sx = 0; sy = 0; all = 0;
  for (let i = 0; i < W * H; i++) if (mask[i * 4 + 3]) { sx += i % W; sy += Math.floor(i / W); all++; }
  return { x: (sx / all + 0.5) / W, y: (sy / all + 0.5) / H };
}

/** Good moments, spread out: at most `most`, none closer than `apart`, blurry and black ones only when there is nothing else. */
export function chooseMoments<T extends { time: number; score: number; brightness: number; plain?: boolean }>(found: readonly T[], most: number, apart: number): T[] {
  const fine = found.filter((item) => item.score > 0.22 && item.brightness > 0.04 && item.brightness < 0.96), alive = fine.filter((item) => !item.plain);
  const out: T[] = [];
  for (const item of [...(alive.length >= 3 ? alive : fine.length ? fine : found)].sort((a, b) => b.score - a.score)) {
    if (out.length < most && out.every((other) => Math.abs(other.time - item.time) >= apart)) out.push(item);
  }
  return out.sort((a, b) => a.time - b.time);
}

const surface = () => new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true })!;

export async function lookAtMedia(items: readonly MediaItem[], onProgress: (done: number) => void, signal?: AbortSignal): Promise<HyperSource[]> {
  const engine = useEngineStore.getState().videoEngine;
  if (!engine) throw new Error("The video engine is still loading");
  const ctx = surface(), person = getPersonSegmentationEngine();
  /** A dark, foggy or washed-out picture as it will be shown, for finding people in it. */
  const lifted = (picture: ImageBitmap, lift: HyperLift): ImageBitmap => {
    const scale = Math.min(1, 640 / Math.max(picture.width, picture.height)), canvas = new OffscreenCanvas(Math.max(1, Math.round(picture.width * scale)), Math.max(1, Math.round(picture.height * scale)));
    const g = canvas.getContext("2d")!;
    g.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const data = g.getImageData(0, 0, canvas.width, canvas.height);
    applyExposure(data.data, lift.exposure, lift.offset, lift.gamma);
    g.putImageData(data, 0, 0);
    return canvas.transferToImageBitmap();
  };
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
      const pixels = small(picture), next = later ? small(later) : undefined, tone = measureLight([pixels]), light = tone && liftFor(tone);
      if (light) for (const data of [pixels, next]) if (data) applyExposure(data, light.exposure, light.offset, light.gamma);
      const color = light ? calmFor(pixels) : 1, lift: HyperLift | null = light && (color < 1 ? { ...light, color } : light);
      const seen = measurePicture(pixels, next);
      later?.close();
      const shown = lift ? lifted(picture, lift) : picture;
      const mask = people && seen.score > 0.2 ? await person.getPersonMask(shown, { streamId: "hyper-edit", timestampMs: (clock += 60_000) }).catch(() => null) : null;
      if (shown !== picture) shown.close();
      const look = lift ? null : readLook([pointsOf(picture, LOOK_EDGE)]);
      picture.close();
      const who = mask ? readPerson(mask.mask) : undefined, spot = who ? undefined : spotOf(pixels, next), plain = !who && !spot && seen.profile.detail < 0.05;
      found.push({ time, score: seen.score + (who ? 0.1 : plain ? -0.15 : 0), brightness: seen.brightness, profile: seen.profile, luma: seen.luma, ...(who ? { person: who } : {}), ...(seen.light ? { light: seen.light } : {}), ...(spot ? { spot } : {}), ...(plain ? { plain } : {}), ...(lift ? { lift } : look ? { clipLook: lookToText(look) } : {}) });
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
