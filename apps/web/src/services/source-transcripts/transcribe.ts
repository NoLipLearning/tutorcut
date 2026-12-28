import type { MediaItem, Subtitle } from "@openreel/core";
import { SPEECH_RATE, readSpeechSamples, speechPieces } from "@openreel/core/audio/speech-samples";
import { backgroundTasks } from "@openreel/core/tasks/task-registry";
import { loadAudioBuffer } from "../../utils/load-audio-buffer";
import { audioBufferToWhisperSamples } from "../../utils/whisper-audio";
import type { SpeechPhrase } from "../../workers/speech-phrases";
import type { WhisperModelKey } from "../../workers/whisper-models";
import { isDesktopRenderer } from "../../workers/whisper-threads";
import { getSpeechSettings } from "../speech-settings";

export const mediaBlobOf = async (media: MediaItem): Promise<Blob | null> =>
  media.blob ?? (media.fileHandle ? await media.fileHandle.getFile().catch(() => null) : null);

/** Whisper phrases as cues in source seconds, with each word's own time when the model gave it. `from` is where the sound began. */
export function chunksToCues(chunks: readonly SpeechPhrase[], duration: number, idPrefix: string, from = 0): Subtitle[] {
  const cues: Subtitle[] = [];
  for (const chunk of chunks) {
    const text = chunk.text.trim();
    if (!text) continue;
    const startTime = from + Math.max(0, chunk.timestamp?.[0] ?? 0);
    const rawEnd = chunk.timestamp?.[1] == null ? startTime + 3 : from + chunk.timestamp[1];
    const endTime = Math.max(startTime + 0.05, duration > 0 ? Math.min(duration, rawEnd) : rawEnd);
    cues.push({ id: `${idPrefix}-${cues.length}`, text, startTime, endTime,
      ...(chunk.words?.length ? { words: chunk.words.map((word) => ({ text: word.text, startTime: from + word.start, endTime: from + word.end })) } : {}) });
  }
  return cues;
}

export interface TranscribeOptions {
  model?: WhisperModelKey;
  language?: string;
  signal?: AbortSignal;
  /** Only this part of the file, in seconds. */
  from?: number;
  to?: number;
  audioTrackIndex?: number;
  onProgress?: (fraction: number | null, message: string) => void;
}

const stopped = () => new DOMException("Aborted", "AbortError");

/** The sound to listen to: a piece at a time, or all at once for files the browser can't read that way. */
async function speechOf(blob: Blob, from: number, to: number, options: TranscribeOptions): Promise<Float32Array> {
  const audioTrackIndex = options.audioTrackIndex ?? 0;
  const samples = Number.isFinite(to) ? await readSpeechSamples(blob, { from, to, audioTrackIndex, signal: options.signal, onProgress: (share) => options.onProgress?.(share * 0.2, "Reading the sound…") }) : null;
  if (samples) return samples;
  const context = new AudioContext();
  try {
    const buffer = await loadAudioBuffer(context, blob, { audioTrackIndex, onProgress: (p) => options.onProgress?.(p.progress * 0.2, p.message) });
    if (!buffer) throw new Error("The audio of this clip could not be decoded.");
    return audioBufferToWhisperSamples(buffer, from, Math.min(to, buffer.duration));
  } finally {
    void context.close().catch(() => undefined);
  }
}

/**
 * Transcribe one media item (or a part of it) with the on-device Whisper worker. Everything that is heard is written
 * down, hesitations too, because these words are what the video is cut by.
 */
export async function transcribeMediaItem(media: MediaItem, options: TranscribeOptions = {}): Promise<Subtitle[]> {
  const blob = await mediaBlobOf(media);
  if (!blob) throw new Error("Reconnect the source media before transcribing it.");
  const settings = getSpeechSettings(), model = options.model ?? settings.model, language = options.language ?? settings.language;
  const from = Math.max(0, options.from ?? 0), to = Math.min(media.metadata.duration || Infinity, options.to ?? Infinity);
  const samples = await speechOf(blob, from, to, options);
  const pieces = speechPieces(samples), cues: Subtitle[] = [];
  const worker = new Worker(new URL("../../workers/whisper-worker.ts", import.meta.url), { type: "module" });
  try {
    options.onProgress?.(0.2, "Loading the speech model. The first time, it is downloaded and that takes a few minutes…");
    for (const [index, piece] of pieces.entries()) {
      const requestId = crypto.randomUUID(), audio = samples.slice(piece.from, piece.to), at = from + piece.from / SPEECH_RATE;
      const chunks = await new Promise<SpeechPhrase[]>((resolve, reject) => {
        if (options.signal?.aborted) return reject(stopped());
        const done = (finish: () => void) => {
          worker.removeEventListener("message", onMessage);
          worker.removeEventListener("error", onError);
          options.signal?.removeEventListener("abort", onAbort);
          finish();
        };
        const onAbort = () => done(() => reject(stopped()));
        const onError = () => done(() => reject(new Error("The speech model stopped. Try again.")));
        const onMessage = (event: MessageEvent<Record<string, unknown>>) => {
          if (event.data.requestId !== requestId) return;
          const type = event.data.type;
          if (type === "model-progress") {
            const value = Number(event.data.progress ?? 0);
            options.onProgress?.(0.2 + Math.min(1, value > 1 ? value / 100 : value) * 0.3, "Loading the speech model. The first time, it is downloaded and that takes a few minutes…");
          } else if (type === "transcription-progress") options.onProgress?.(0.5 + (0.5 * index) / pieces.length, "Transcribing on this device…");
          else if (type === "result") done(() => resolve((event.data.chunks as SpeechPhrase[] | undefined) ?? []));
          else if (type === "error") done(() => reject(new Error(String(event.data.message ?? "Local transcription failed."))));
        };
        worker.addEventListener("message", onMessage);
        worker.addEventListener("error", onError);
        options.signal?.addEventListener("abort", onAbort, { once: true });
        worker.postMessage({ requestId, type: "transcribe", audio, model, language, hesitations: true, desktop: isDesktopRenderer() }, [audio.buffer]);
      });
      cues.push(...chunksToCues(chunks, media.metadata.duration, `st-${media.id.slice(0, 8)}-${index}`, at));
    }
    return cues;
  } finally {
    worker.terminate();
  }
}

/** Transcribe as a tracked background task, so it shows in the Background Tasks panel and can be cancelled. */
export const transcribeMediaTracked = (media: MediaItem, options: TranscribeOptions = {}): Promise<Subtitle[]> =>
  backgroundTasks.track({ kind: "transcription", source: "transcription", title: `Transcribing ${media.name}` }, (ctx) =>
    transcribeMediaItem(media, {
      ...options,
      signal: options.signal ? AbortSignal.any([options.signal, ctx.signal]) : ctx.signal,
      onProgress: (fraction, message) => {
        ctx.progress(fraction, message);
        options.onProgress?.(fraction, message);
      },
    }),
  );
