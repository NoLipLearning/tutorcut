import { SegmentedAudioDecoder } from "./audio-engine";

export const SPEECH_RATE = 16_000;

/** Mixes blocks of sound to one channel at the rate the speech model hears, whatever their size and rate. */
export class SpeechMixer {
  private readonly sums: Float32Array;
  private readonly counts: Uint16Array;
  constructor(seconds: number) {
    this.sums = new Float32Array(Math.max(0, Math.round(seconds * SPEECH_RATE)));
    this.counts = new Uint16Array(this.sums.length);
  }

  /** `channels` of one block that starts `at` seconds into the result. */
  add(channels: readonly Float32Array[], sampleRate: number, at: number): void {
    const length = channels[0]?.length ?? 0, offset = Math.round(at * sampleRate), ratio = SPEECH_RATE / sampleRate;
    for (let i = 0; i < length; i++) {
      // Every frame goes to the sample it lies in, so what a sample stands for is averaged: high sounds don't fold
      // down into the voice. Below the model's rate one frame fills several samples.
      const from = Math.floor((offset + i) * ratio + 1e-6), to = Math.max(from + 1, Math.floor((offset + i + 1) * ratio + 1e-6));
      if (from < 0) continue;
      if (from >= this.sums.length) break;
      let sum = 0;
      for (const channel of channels) sum += channel[i];
      for (let out = from; out < to && out < this.sums.length; out++) {
        this.sums[out] += sum / channels.length;
        this.counts[out]++;
      }
    }
  }

  /** The finished sound. */
  samples(): Float32Array {
    for (let i = 0; i < this.sums.length; i++) if (this.counts[i] > 1) { this.sums[i] /= this.counts[i]; this.counts[i] = 1; }
    return this.sums;
  }
}

/** The sound of a file for the speech model, read a piece at a time. Null when the browser can't read it this way. */
export async function readSpeechSamples(
  file: Blob,
  options: { from?: number; to: number; audioTrackIndex?: number; signal?: AbortSignal; onProgress?: (share: number) => void },
): Promise<Float32Array | null> {
  const from = Math.max(0, options.from ?? 0), length = Math.max(0.001, options.to - from);
  const decoder = new SegmentedAudioDecoder(file, options.audioTrackIndex ?? 0);
  try {
    if (!(await decoder.initialize())) return null;
    const mixer = new SpeechMixer(length);
    let told = 0;
    for await (const { buffer, timestamp } of decoder.buffers(from, options.to)) {
      options.signal?.throwIfAborted();
      mixer.add(Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)), buffer.sampleRate, timestamp - from);
      const share = Math.min(1, (timestamp - from) / length);
      if (share - told >= 0.01) {
        told = share;
        options.onProgress?.(share);
        await new Promise((resolve) => setTimeout(resolve, 0)); // keep the screen alive
      }
    }
    return mixer.samples();
  } finally {
    decoder.dispose();
  }
}

/** Splits long speech where it is quiet, so there is progress to show and a stop takes effect soon. */
export function speechPieces(samples: Float32Array, seconds = 120): { from: number; to: number }[] {
  const pieces: { from: number; to: number }[] = [], step = SPEECH_RATE / 50, most = seconds * SPEECH_RATE;
  let from = 0;
  while (samples.length - from > most * 1.25) {
    let best = from + most, quiet = Infinity;
    for (let at = from + most - 10 * SPEECH_RATE; at < from + most; at += step) {
      let power = 0;
      // A fifth of a second: the middle of a pause, not a gap between two sounds.
      for (let i = at - 5 * step; i < at + 5 * step; i++) power += samples[i] * samples[i];
      if (power < quiet) { quiet = power; best = at; }
    }
    pieces.push({ from, to: best });
    from = best;
  }
  if (samples.length > from) pieces.push({ from, to: samples.length });
  return pieces;
}
