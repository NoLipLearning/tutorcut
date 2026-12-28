import type { Effect } from "../types/timeline";
import { shouldPreservePitch } from "./time-stretch";

/** The clip's Pitch setting: an audio effect whose `semitones` move the sound up or down without changing its length. */
export const PITCH_SHIFT_EFFECT_TYPE = "pitchShift";
export const MAX_PITCH_SEMITONES = 12;

export function getPitchSemitones(effects: readonly Pick<Effect, "type" | "enabled" | "params">[] | undefined): number {
  const effect = effects?.find((entry) => entry.type === PITCH_SHIFT_EFFECT_TYPE && entry.enabled);
  const value = Number((effect?.params as { semitones?: unknown } | undefined)?.semitones ?? 0);
  return Number.isFinite(value) ? Math.max(-MAX_PITCH_SEMITONES, Math.min(MAX_PITCH_SEMITONES, value)) : 0;
}

/**
 * The frequency ratio to render a clip's sound at, or null when the source can be played as it is. Preview and
 * export both ask this, so they cannot disagree. A clip that lets its pitch follow its speed keeps doing so, with
 * the Pitch setting on top.
 */
export function clipPitchRatio(
  speed: number,
  pitchCorrection: boolean | undefined,
  effects: readonly Pick<Effect, "type" | "enabled" | "params">[] | undefined,
): number | null {
  const semitones = getPitchSemitones(effects);
  if (semitones === 0) return shouldPreservePitch(speed, pitchCorrection) ? 1 : null;
  return Math.pow(2, semitones / 12) * (pitchCorrection === false && speed > 0 ? speed : 1);
}
