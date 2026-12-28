/**
 * The loud hits Sound Fossils draws. They are listened to once and kept in the effect's own settings, as `peaks`, in
 * seconds from the start of the clip: the preview and every export then show the same rings without hearing the sound again.
 */
export interface SoundPeak {
  readonly time: number;
  /** 0 to 1, the loudest being 1. */
  readonly level: number;
}

/** More than this many hits in one clip are thinned out, loudest first. */
export const MOST_PEAKS = 400;

let lastText = "", lastPeaks: readonly SoundPeak[] = [];

export function readSoundPeaks(value: unknown): readonly SoundPeak[] {
  if (typeof value !== "string" || value === "") return [];
  if (value === lastText) return lastPeaks;
  const peaks = value.split(";").flatMap((part) => {
    const [time, level] = part.split(":").map((text) => (text === "" ? NaN : Number(text)));
    return Number.isFinite(time) && Number.isFinite(level) && time >= 0 ? [{ time, level: Math.min(1, Math.max(0, level)) }] : [];
  }).sort((a, b) => a.time - b.time);
  lastText = value; lastPeaks = peaks;
  return peaks;
}

export function writeSoundPeaks(peaks: readonly SoundPeak[]): string {
  const kept = peaks.length > MOST_PEAKS ? [...peaks].sort((a, b) => b.level - a.level).slice(0, MOST_PEAKS) : [...peaks];
  return kept.sort((a, b) => a.time - b.time).map((peak) => `${+peak.time.toFixed(3)}:${+peak.level.toFixed(2)}`).join(";");
}
