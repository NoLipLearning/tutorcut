import { applyExposure } from "../video/pro-effects";
import type { MotionAsset } from "./types";

/** More than this is not seen inside a 3D scene, and every frame of footage goes through here. */
const LONGEST = 1280;

/** A dark, foggy or washed-out picture as Auto-Edit shows it on the timeline. `once` closes the picture it was given. */
export function liftedPicture(picture: CanvasImageSource, lift: NonNullable<MotionAsset["lift"]>, once: boolean): CanvasImageSource {
  const { width: w, height: h } = picture as { width: number; height: number }, scale = Math.min(1, LONGEST / Math.max(w, h));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))), ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return picture;
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  if (once) (picture as Partial<ImageBitmap>).close?.();
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height), { data } = image, color = lift.color ?? 1;
  applyExposure(data, lift.exposure, lift.offset, lift.gamma);
  if (color < 1) for (let i = 0; i < data.length; i += 4) {
    const gray = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    for (let k = i; k < i + 3; k++) data[k] = gray + (data[k] - gray) * color;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
