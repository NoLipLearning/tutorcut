import { SegmentedAudioDecoder } from "./audio-engine";

/** How loud a sound is over time, in steps of `step` seconds. */
export interface SoundLevels {
  step: number;
  /** RMS level of the loudest channel per step, in dB (0 = full scale, -100 = nothing). */
  db: Float32Array;
}

export const LEVEL_STEP = 0.02;
const NOTHING = -100;
/** A click or a mouth sound this short, with quiet on both sides, does not end a pause. */
const BLIP = 0.06;

/** Collects samples in any block size into level steps. */
export class LevelMeter {
  private readonly sums: number[] = [];
  private readonly counts: number[] = [];
  constructor(private readonly step = LEVEL_STEP) {}

  /** `channels` of one block that starts `at` seconds into the sound. */
  add(channels: readonly Float32Array[], sampleRate: number, at: number): void {
    const length = channels[0]?.length ?? 0;
    let from = Math.max(0, Math.ceil(-at * sampleRate));
    while (from < length) {
      const index = Math.floor((at + from / sampleRate) / this.step + 1e-6);
      const to = Math.max(from + 1, Math.min(length, Math.ceil(((index + 1) * this.step - at) * sampleRate - 1e-6)));
      let loudest = 0;
      for (const channel of channels) {
        let sum = 0;
        for (let i = from; i < to; i++) sum += channel[i] * channel[i];
        if (sum > loudest) loudest = sum;
      }
      this.sums[index] = (this.sums[index] ?? 0) + loudest;
      this.counts[index] = (this.counts[index] ?? 0) + (to - from);
      from = to;
    }
  }

  levels(): SoundLevels {
    const db = new Float32Array(this.sums.length).fill(NOTHING);
    for (let i = 0; i < db.length; i++) {
      const power = this.counts[i] ? this.sums[i] / this.counts[i] : 0;
      if (power > 1e-10) db[i] = 10 * Math.log10(power);
    }
    return { step: this.step, db };
  }
}

/** Levels of a media file, read a piece at a time, so an hour of video does not have to fit in memory. */
export async function measureSoundLevels(
  file: Blob,
  options: { from?: number; to: number; audioTrackIndex?: number; signal?: AbortSignal; onProgress?: (share: number) => void },
): Promise<SoundLevels> {
  const from = Math.max(0, options.from ?? 0);
  const decoder = new SegmentedAudioDecoder(file, options.audioTrackIndex ?? 0);
  try {
    if (!(await decoder.initialize())) throw new Error("This clip has no sound that can be read.");
    const meter = new LevelMeter();
    let told = 0;
    for await (const { buffer, timestamp } of decoder.buffers(from, options.to)) {
      options.signal?.throwIfAborted();
      meter.add(Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)), buffer.sampleRate, timestamp);
      const share = Math.min(1, (timestamp - from) / Math.max(0.001, options.to - from));
      if (share - told >= 0.01) {
        told = share;
        options.onProgress?.(share);
        await new Promise((resolve) => setTimeout(resolve, 0)); // keep the screen alive
      }
    }
    return meter.levels();
  } finally {
    decoder.dispose();
  }
}

/**
 * The level that best splits talking from the room behind it (Otsu's method on the levels). Never closer than 12 dB to
 * the loud parts, so quiet words are kept. Null when there is nothing to hear.
 */
export function suggestPauseLevel(db: ArrayLike<number>): number | null {
  const LOW = -75, bins = new Float64Array(75);
  let total = 0;
  for (let i = 0; i < db.length; i++)
    if (db[i] > LOW) { bins[Math.min(74, Math.max(0, Math.floor(db[i] - LOW)))]++; total++; }
  if (!total) return null;
  let all = 0;
  bins.forEach((n, i) => { all += n * i; });
  let below = 0, belowSum = 0, best = -1, split = 0, splits = 0;
  for (let i = 0; i < 74; i++) {
    below += bins[i];
    belowSum += bins[i] * i;
    if (!below || below === total) continue;
    const gap = belowSum / below - (all - belowSum) / (total - below);
    const score = below * (total - below) * gap * gap;
    // Between two clear groups every split scores the same: take the middle one.
    if (score > best * (1 + 1e-9)) { best = score; split = i + 1; splits = 1; }
    else if (Math.abs(score - best) <= best * 1e-9) { split += i + 1; splits++; }
  }
  let count = 0, loud = 74;
  while (loud > 0 && count < total * 0.1) count += bins[loud--];
  const level = splits ? LOW + split / splits : LOW + loud - 20;
  return Math.round(Math.max(-70, Math.min(-25, level, LOW + loud - 12)));
}

export interface PauseSettings {
  /** Quieter than this many dB counts as a pause. */
  threshold: number;
  /** Only pauses at least this long, in seconds. */
  minSilenceDuration: number;
  /** Quiet kept after the last word, in seconds. */
  paddingBefore: number;
  /** Quiet kept before the next word, in seconds. */
  paddingAfter: number;
}

/**
 * The quiet stretches of a clip as seconds from its start on the timeline, with the breathing room already kept.
 * `sourceTimeAt` is the clip's own clock (seconds into the clip to seconds into the file), so speed changes, held frames
 * and reversed clips are measured as they are heard.
 */
export function findQuietParts(levels: SoundLevels, duration: number, sourceTimeAt: (local: number) => number, settings: PauseSettings): { start: number; end: number }[] {
  const steps = Math.max(1, Math.ceil(duration / levels.step - 1e-6));
  const at = (i: number) => Math.min(duration, i * levels.step);
  const runs: { start: number; end: number }[] = [];
  let open = -1;
  for (let i = 0; i <= steps; i++) {
    const index = i < steps ? Math.floor(sourceTimeAt((at(i) + at(i + 1)) / 2) / levels.step) : -1;
    const quiet = i < steps && (levels.db[index] ?? NOTHING) < settings.threshold;
    if (quiet && open < 0) open = i;
    else if (!quiet && open >= 0) { runs.push({ start: at(open), end: at(i) }); open = -1; }
  }
  const joined: { start: number; end: number }[] = [];
  for (const run of runs) {
    const last = joined[joined.length - 1];
    const blip = last ? run.start - last.end : Infinity;
    // Only a sound alone between two real pauses is a click; short gaps inside talking are left as they are.
    if (last && blip <= BLIP + 1e-6 && Math.min(last.end - last.start, run.end - run.start) >= 0.2) last.end = run.end;
    else joined.push({ ...run });
  }
  return joined
    .filter((run) => run.end - run.start >= settings.minSilenceDuration - 1e-6)
    .map((run) => ({
      // Nothing to breathe for at the very start and end of a clip.
      start: run.start <= 1e-6 ? 0 : run.start + settings.paddingBefore,
      end: run.end >= duration - 1e-6 ? duration : run.end - settings.paddingAfter,
    }))
    .filter((run) => run.end - run.start >= 0.04);
}

/** The sound between two steps that stands alone, with real quiet on both sides, and lies nearest to a time. */
function soundAlone({ step, db }: SoundLevels, low: number, high: number, near: number, threshold: number): number | null {
  const apart = Math.round(0.1 / step);
  let best: number | null = null, from = -1, last = -1, away = Infinity;
  const done = () => {
    // A sound that reaches an end of the search belongs to the word there.
    if (from - low < apart || high - last < apart || last - from < 2) return;
    const far = near < from ? from - near : near > last ? near - last : 0;
    if (far >= away) return;
    away = far;
    best = from;
    for (let i = from; i <= last; i++) if (db[i] > db[best]) best = i;
  };
  for (let i = low; i <= high; i++) {
    if (db[i] < threshold) continue;
    if (from >= 0 && i - last > apart) { done(); from = -1; }
    if (from < 0) from = i;
    last = i;
  }
  if (from >= 0) done();
  return best;
}

/**
 * Where to cut a spoken word out: from the pause before it to the pause after it, with a little quiet left on each
 * side. The times of a speech model are off by a tenth of a second or two, so the sound itself decides. Words that run
 * into their neighbours are cut at the quietest point. `low` and `high` are the middles of the words around it.
 */
export function cutAroundWord(levels: SoundLevels, word: { start: number; end: number }, threshold: number, limits: { low?: number; high?: number } = {}, breath = 0.1): { start: number; end: number } {
  const { step, db } = levels, index = (time: number) => Math.min(db.length - 1, Math.max(0, Math.floor(time / step + 1e-6)));
  const low = index(Math.max(limits.low ?? 0, word.start - 0.6)), high = index(Math.min(limits.high ?? Infinity, word.end + 0.6));
  let centre = index((word.start + word.end) / 2);
  for (let i = index(word.start); i <= index(word.end); i++) if (db[i] > db[centre]) centre = i;
  // The model can also point at the pause beside the word, or at the start of the next one.
  centre = soundAlone(levels, low, high, centre, threshold) ?? centre;
  const side = (direction: -1 | 1, edge: number): number => {
    const limit = direction < 0 ? low : high, open = (i: number) => (direction < 0 ? i >= limit : i <= limit);
    for (let i = centre; open(i); i += direction) {
      if (db[i] >= threshold) continue;
      let far = i;
      while (far + direction >= 0 && far + direction < db.length && db[far + direction] < threshold && Math.abs(far - i) * step < 1) far += direction;
      const quiet = (Math.abs(far - i) + 1) * step;
      // A dip inside the word is not the pause beside it.
      if (quiet < 0.05 && open(far)) { i = far; continue; }
      const keep = Math.min(breath, quiet / 2);
      return direction < 0 ? far * step + keep : (far + 1) * step - keep;
    }
    let best = index(edge);
    for (let i = index(edge - 0.12); i <= index(edge + 0.12); i++) if (open(i) && (i - centre) * direction > 0 && db[i] < db[best]) best = i;
    return (best + 0.5) * step;
  };
  const start = side(-1, word.start), end = side(1, word.end);
  return end > start ? { start, end } : { start: word.start, end: word.end };
}
