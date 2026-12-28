/**
 * "Apply to": an effect can cover the whole picture, only the person in it, or only what is behind them.
 * It is stored in the effect's own settings as `onlyOn`, so copying, presets and undo carry it along.
 */
import type { Effect } from "../types/timeline";
import { getPersonSegmentationEngine } from "../ai/person-segmentation-engine";
import { drawElectric, isElectric } from "./electric-contour";
import { labHandlesPerson } from "./lab-types";
import { cleanMask } from "./person-mask";
import { standoutMask } from "./standout-mask";
import { isTemporalEffectType } from "./temporal-effects";

export type EffectScope = "subject" | "background";

/** Effects that pick other frames, remove a background or bend the whole frame have no "only on the subject" version. */
export const canScopeEffect = (type: string): boolean =>
  !isTemporalEffectType(type) && !["chromaKey", "ultra-key", "crop", "corner-pin", "shadow"].includes(type) && !type.startsWith("vr-") && !labHandlesPerson(type);

/** Where an effect acts when nothing is said. */
const USUAL_SCOPE: Readonly<Record<string, EffectScope>> = { "hyper-cutout": "background", "depth-portal": "subject", "depth-marble": "subject" };

export function effectScope(effect: { readonly type: string; readonly params: Record<string, unknown> }): EffectScope | null {
  const scope = effect.params.onlyOn ?? USUAL_SCOPE[effect.type];
  return (scope === "subject" || scope === "background") && canScopeEffect(effect.type) ? scope : null;
}

/** Effects that need to know where the person is, to stay on or off them or to run along their edge. */
export const needsPerson = (effect: { readonly type: string; readonly params: Record<string, unknown> }): boolean => effectScope(effect) !== null || isElectric(effect);

/** A picture that is itself a cut-out, or null when it fills its frame. */
function cutOutOf(image: ImageBitmap): OffscreenCanvas | null {
  const { ctx } = canvasOf(64, 64);
  ctx.drawImage(image, 0, 0, 64, 64);
  const data = ctx.getImageData(0, 0, 64, 64).data;
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 100) clear++;
  if (clear < 40) return null;
  const full = canvasOf(image.width, image.height);
  full.ctx.drawImage(image, 0, 0);
  return full.canvas;
}

export type MaskSource = (image: ImageBitmap) => Promise<ImageData | null>;

const LOOK = 640;
let clock = 0;
/** Every frame is looked at on its own: an export that starts in the middle must cut out the same shape as a full one. */
export const findPerson: MaskSource = async (image) => {
  const engine = getPersonSegmentationEngine();
  if (!engine.isInitialized()) await engine.initialize();
  clock += 60_000;
  // Always looked at in the same size, or a bigger export could find somebody the preview did not.
  const scale = LOOK / Math.max(image.width, image.height), { canvas, ctx } = canvasOf(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const small = canvas.transferToImageBitmap(), result = await engine.getPersonMask(small, { streamId: "effect-scope", timestampMs: clock });
  small.close();
  if (!result?.mask) return null;
  const mask = new ImageData(new Uint8ClampedArray(result.mask.data), result.mask.width, result.mask.height);
  cleanMask(mask);
  return mask;
};

/** What stands out instead of a person, for clips the editor found nobody in (`nobody` in the effect's settings). */
function standout(image: ImageBitmap): ImageData | null {
  const scale = 96 / Math.max(image.width, image.height), width = Math.max(8, Math.round(image.width * scale)), height = Math.max(8, Math.round(image.height * scale));
  const { ctx } = canvasOf(width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, width, height);
  const mask = standoutMask(ctx.getImageData(0, 0, width, height).data, width, height);
  return mask && new ImageData(mask as Uint8ClampedArray<ArrayBuffer>, width, height);
}

const canvasOf = (width: number, height: number) => {
  const canvas = new OffscreenCanvas(width, height);
  return { canvas, ctx: canvas.getContext("2d")! };
};

/** Runs `effects` in order with `apply`, keeping each scoped one inside its half of the picture. */
export async function applyScopedEffects(
  image: ImageBitmap,
  effects: readonly Effect[],
  apply: (image: ImageBitmap, effects: Effect[]) => Promise<ImageBitmap>,
  person: MaskSource = findPerson,
): Promise<ImageBitmap> {
  const { width, height } = image;
  const own = effects.some(isElectric) ? cutOutOf(image) : null;
  const nobody = effects.some((effect) => effect.params.nobody === true && needsPerson(effect));
  const who = own && !effects.some(effectScope) ? null : await person(image), mask = who ?? (nobody ? standout(image) : null);
  let shape: OffscreenCanvas | null = null;
  if (mask) {
    const small = canvasOf(mask.width, mask.height);
    small.ctx.putImageData(mask, 0, 0);
    const full = canvasOf(width, height);
    full.ctx.imageSmoothingQuality = "high";
    full.ctx.drawImage(small.canvas, 0, 0, width, height);
    shape = full.canvas;
  }
  let current = image;
  const adopt = (next: ImageBitmap) => {
    if (current !== image && current !== next) current.close();
    current = next;
  };
  for (let i = 0; i < effects.length; ) {
    if (isElectric(effects[i])) {
      const { canvas, ctx } = canvasOf(width, height);
      drawElectric(ctx, current, own ?? shape, width, height, effects[i++].params);
      adopt(canvas.transferToImageBitmap());
      continue;
    }
    const scope = effectScope(effects[i]);
    let end = i + 1;
    while (end < effects.length && !isElectric(effects[end]) && effectScope(effects[end]) === scope) end++;
    const group = effects.slice(i, end);
    i = end;
    if (!scope) {
      adopt(await apply(current, group));
      continue;
    }
    // Nobody in the picture: everything is background. In a clip that never has anybody the effect covers the whole picture.
    if (!shape && scope === "subject" && !group.some((effect) => effect.params.nobody === true)) continue;
    // A cut-out with nothing to cut out would leave an empty frame.
    if (!shape && nobody && group[0].type === "hyper-cutout") continue;
    const changed = await apply(current, group);
    // A thing that merely stands out can come and go; only what belongs on it is kept to it.
    if (!shape || (!who && scope === "background" && group[0].type !== "hyper-cutout")) {
      adopt(changed);
      continue;
    }
    // The person is drawn over the other version of the picture, whichever of the two has the effect.
    const { canvas, ctx } = canvasOf(width, height), cut = canvasOf(width, height);
    ctx.drawImage(scope === "subject" ? current : changed, 0, 0);
    cut.ctx.drawImage(scope === "subject" ? changed : current, 0, 0);
    cut.ctx.globalCompositeOperation = "destination-in";
    cut.ctx.drawImage(shape, 0, 0);
    // Taken out first, because the effect may have opened the person: laid on top, the hole would show the old picture.
    ctx.globalCompositeOperation = "destination-out";
    ctx.drawImage(shape, 0, 0);
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(cut.canvas, 0, 0);
    if (changed !== current) changed.close();
    adopt(canvas.transferToImageBitmap());
  }
  return current === image ? createImageBitmap(image) : current;
}
