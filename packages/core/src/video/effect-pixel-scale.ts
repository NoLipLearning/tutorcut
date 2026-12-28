import type { Effect } from "../types/timeline";

/**
 * Effect settings given in pixels (a blur radius, a shadow offset, a mosaic block) are measured in project pixels.
 * Effects run on whatever frame is at hand: the footage at its own size, the monitor canvas, or the export frame. The
 * settings are therefore converted to that frame's pixels first, so the picture is the same everywhere.
 */
const CLASSIC_PIXEL_PARAMS: Readonly<Record<string, readonly string[]>> = {
  blur: ["radius"],
  glow: ["radius"],
  shadow: ["offsetX", "offsetY", "blur"],
  "motion-blur": ["distance"],
  "chromatic-aberration": ["amount"],
};

const pixelParamsByType = new Map<string, readonly string[]>(Object.entries(CLASSIC_PIXEL_PARAMS));
/** What a setting is when the effect does not say: the quick looks and saved presets give only the ones they change. */
const pixelDefaults = new Map<string, Readonly<Record<string, number>>>();

/**
 * The built-in effects add theirs when they load (see the end of pro-effects.ts). They are not imported here: this file
 * is also used at startup, long before anything is drawn, and would load every effect with it.
 */
export function registerPixelParams(
  specs: Readonly<Record<string, { readonly params: readonly { readonly key: string; readonly unit?: string; readonly default?: unknown }[] }>>,
): void {
  for (const [type, spec] of Object.entries(specs)) {
    const inPixels = spec.params.filter((param) => param.unit === "px" || param.unit === "px/s");
    pixelParamsByType.set(type, inPixels.map((param) => param.key));
    pixelDefaults.set(type, Object.fromEntries(inPixels.flatMap((param) => (typeof param.default === "number" ? [[param.key, param.default]] : []))));
  }
}

export const pixelParamsOf = (type: string): readonly string[] => pixelParamsByType.get(type) ?? [];

/** Frame pixels per project pixel for a frame that is fitted into the project frame (1 when the sizes match). */
export function framePixelScale(
  frameWidth: number,
  frameHeight: number,
  projectWidth: number,
  projectHeight: number,
): number {
  if (!(frameWidth > 0 && frameHeight > 0 && projectWidth > 0 && projectHeight > 0)) return 1;
  const scale = Math.max(frameWidth / projectWidth, frameHeight / projectHeight);
  // Rounding a fitted size to whole pixels must not change the settings of footage that matches the project.
  return Math.abs(scale - 1) < 0.002 ? 1 : scale;
}

export function scaleEffectPixels<T extends Pick<Effect, "type" | "params">>(effects: T[], scale: number): T[] {
  if (scale === 1) return effects;
  let changed = false;
  const scaled = effects.map((effect) => {
    let params: Record<string, unknown> | null = null;
    for (const key of pixelParamsOf(effect.type)) {
      const value = (effect.params as Record<string, unknown>)[key] ?? pixelDefaults.get(effect.type)?.[key];
      if (typeof value !== "number" || value === 0) continue;
      params ??= { ...effect.params };
      params[key] = value * scale;
    }
    if (!params) return effect;
    changed = true;
    return { ...effect, params };
  });
  return changed ? scaled : effects;
}
