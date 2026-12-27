import type { Project } from "../types/project";
import type { MediaItem } from "../types/project";
import type { Clip, Track } from "../types/timeline";
import type { ShapeClip } from "../graphics/types";
import { getCompoundClipId } from "../timeline/timeline-items";
import { clipPlayDuration } from "../editing/clip-hold";
import { resolveClipVolumeAutomation } from "./clip-audio-resolution";
import { sampleClipAutomation } from "./clip-automation-sample";
import { getClipFadeEnvelopePoints } from "./clip-fade-envelope";
import { FFT } from "./fft";

/**
 * Audio visualizers: a shape clip whose `visualizer` field draws the sound that plays under it.
 *
 * Each media file is analysed once (30 times a second, streamed, so an hour-long file never sits decoded in memory).
 * A frame looks up what is on the timeline at that moment, with volume, fades and ducking applied, so the picture is
 * the same in the preview and in the export, and follows the clips when they move.
 */
export type VisualizerKind = "bars" | "wave" | "circle";

export interface VisualizerSettings {
  readonly kind: VisualizerKind;
  /** The track it listens to; absent = all sound. */
  readonly trackId?: string;
  /** 1 = as measured; higher makes quiet sound move more. */
  readonly sensitivity?: number;
}

export interface VisualizerLevels {
  /** Loudness from low to high notes, 0..1. */
  readonly bands: Float32Array;
  /** A short excerpt of the waveform, -1..1. */
  readonly wave: Float32Array;
}

export const VISUALIZER_BANDS = 48;
const WAVE_POINTS = 96;
const FRAMES_PER_SECOND = 30;
const FFT_SIZE = 2048;
const FRAME_BYTES = VISUALIZER_BANDS + WAVE_POINTS;
const LOW_HZ = 50;
const HIGH_HZ = 14000;
const FLOOR_DB = -72;
const RANGE_DB = 60;
/** How far a bar may fall from one analysis frame to the next, in bytes. */
const FALL = 14;

/** Bands (0..255) then waveform points (128 = silence), one record per analysis frame. */
export interface VisualizerAnalysis {
  readonly frames: number;
  readonly data: Uint8Array;
}

/** Feeds blocks of samples in; `finish` returns the analysis. */
export class SoundAnalyzer {
  private readonly fft = new FFT(FFT_SIZE);
  private readonly window = Float32Array.from({ length: FFT_SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_SIZE));
  private readonly ring = new Float32Array(FFT_SIZE);
  private readonly edges: number[];
  private data = new Uint8Array(FRAME_BYTES * 256);
  private frames = 0;
  private written = 0;

  constructor(private readonly sampleRate: number) {
    this.edges = Array.from({ length: VISUALIZER_BANDS + 1 }, (_, i) =>
      (LOW_HZ * Math.pow(HIGH_HZ / LOW_HZ, i / VISUALIZER_BANDS) * FFT_SIZE) / sampleRate);
  }

  /** `at` is where the block starts, in seconds: gaps in a file are filled with silence. */
  push(channels: readonly Float32Array[], at?: number): void {
    const gap = at === undefined ? 0 : Math.round(at * this.sampleRate) - this.written;
    for (let i = 0; i < gap; i++) this.add(0);
    const length = channels[0]?.length ?? 0;
    // Files whose blocks overlap would drift late; drop what was already heard.
    for (let i = Math.max(0, -gap); i < length; i++) {
      let sum = 0;
      for (const channel of channels) sum += channel[i];
      this.add(sum / channels.length);
    }
  }

  finish(): VisualizerAnalysis {
    for (let i = 0; i < FFT_SIZE / 2; i++) this.add(0);
    return { frames: this.frames, data: this.data.slice(0, this.frames * FRAME_BYTES) };
  }

  private add(sample: number): void {
    this.ring[this.written % FFT_SIZE] = sample;
    this.written++;
    // Frame n is centred on its own moment, so bars move with the sound and not after it.
    if (this.written >= Math.round((this.frames * this.sampleRate) / FRAMES_PER_SECOND) + FFT_SIZE / 2) this.analyse();
  }

  private analyse(): void {
    const offset = this.frames * FRAME_BYTES;
    if (offset + FRAME_BYTES > this.data.length) {
      const larger = new Uint8Array(this.data.length * 2);
      larger.set(this.data);
      this.data = larger;
    }
    const block = new Float32Array(FFT_SIZE);
    const read = (i: number) => (this.written - FFT_SIZE + i >= 0 ? this.ring[(this.written + i) % FFT_SIZE] : 0);
    for (let i = 0; i < FFT_SIZE; i++) block[i] = read(i) * this.window[i];
    const { real, imag } = this.fft.forward(block);
    for (let band = 0; band < VISUALIZER_BANDS; band++) {
      const from = Math.max(1, Math.floor(this.edges[band]));
      const to = Math.min(FFT_SIZE / 2 - 1, Math.max(from, Math.ceil(this.edges[band + 1]) - 1));
      let peak = 0;
      for (let bin = from; bin <= to; bin++) peak = Math.max(peak, real[bin] * real[bin] + imag[bin] * imag[bin]);
      // A full-scale tone reads 0 dB. High notes carry less energy, so they are lifted to fill the picture.
      const db = 10 * Math.log10(peak * (16 / (FFT_SIZE * FFT_SIZE)) + 1e-12) + (band / VISUALIZER_BANDS) * 18;
      const level = Math.round(255 * Math.max(0, Math.min(1, (db - FLOOR_DB) / RANGE_DB)));
      const before = this.frames ? this.data[offset - FRAME_BYTES + band] : 0;
      this.data[offset + band] = Math.max(level, before - FALL, 0);
    }
    // Start at an upward zero crossing, so a steady tone stands still.
    const span = WAVE_POINTS * 8;
    let start = (FFT_SIZE - span) / 2;
    for (let i = start; i > start - 480 && i > 1; i--) if (read(i - 1) <= 0 && read(i) > 0) { start = i; break; }
    for (let i = 0; i < WAVE_POINTS; i++) {
      this.data[offset + VISUALIZER_BANDS + i] = 128 + Math.round(127 * Math.max(-1, Math.min(1, read(start + i * 8))));
    }
    this.frames++;
  }
}

async function analyseMedia(blob: Blob): Promise<VisualizerAnalysis | null> {
  const { Input, ALL_FORMATS, BlobSource, AudioBufferSink } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    let analyzer: SoundAnalyzer | null = null;
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers()) {
      analyzer ??= new SoundAnalyzer(buffer.sampleRate);
      analyzer.push(Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)), timestamp);
    }
    return analyzer?.finish() ?? null;
  } finally {
    input[Symbol.dispose]?.();
  }
}

type Entry = { readonly blob: Blob; readonly ready: Promise<void>; analysis: VisualizerAnalysis | null };
const analyses = new Map<string, Entry>();
const listeners = new Set<() => void>();

/** Called each time a file has been analysed, so a paused preview can draw again. */
export function onVisualizerSoundReady(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function analysisFor(media: MediaItem | undefined): Entry | null {
  if (!media?.blob) return null;
  const known = analyses.get(media.id);
  if (known?.blob === media.blob) return known;
  const entry: Entry = {
    blob: media.blob,
    analysis: null,
    ready: analyseMedia(media.blob).catch(() => null).then((analysis) => {
      entry.analysis = analysis;
      for (const listener of listeners) listener();
    }),
  };
  analyses.set(media.id, entry);
  return entry;
}

/** For tests and hosts that already have the samples. */
export function setSoundAnalysis(media: Pick<MediaItem, "id" | "blob">, analysis: VisualizerAnalysis): void {
  analyses.set(media.id, { blob: media.blob as Blob, analysis, ready: Promise.resolve() });
}

type SoundProject = Pick<Project, "timeline" | "mediaLibrary" | "compoundClips">;

const heardTracks = (tracks: readonly Track[], trackId?: string): Track[] => {
  const anySolo = tracks.some((track) => track.solo);
  const own = trackId && tracks.some((track) => track.id === trackId) ? trackId : undefined;
  return tracks.filter((track) => (track.type === "audio" || track.type === "video") && !track.muted && !track.hidden
    && (!anySolo || track.solo) && (!own || track.id === own));
};

/** Every file the project's visualizers listen to, analysed. Exports wait for this; without visualizers it does nothing. */
export async function prepareVisualizers(project: Project): Promise<void> {
  const needed: Promise<void>[] = [];
  const seen = new Set<string>();
  const collect = (tracks: readonly Track[], trackId?: string) => {
    for (const track of heardTracks(tracks, trackId)) for (const clip of track.clips) {
      const group = getCompoundClipId(clip);
      const key = group ?? clip.mediaId;
      if (seen.has(key)) continue;
      seen.add(key);
      if (group) collect(project.compoundClips?.find((entry) => entry.id === group)?.content.tracks ?? []);
      else {
        const entry = analysisFor(project.mediaLibrary.items.find((item) => item.id === clip.mediaId));
        if (entry) needed.push(entry.ready);
      }
    }
  };
  const shapes = [
    ...(project.shapeClips ?? []).map((shape) => ({ shape, tracks: project.timeline.tracks })),
    ...(project.compoundClips ?? []).flatMap(({ content }) =>
      ((content as { shapeClips?: ShapeClip[] }).shapeClips ?? []).map((shape) => ({ shape, tracks: content.tracks }))),
  ];
  for (const { shape, tracks } of shapes) if (shape.visualizer) { seen.clear(); collect(tracks, shape.visualizer.trackId); }
  await Promise.all(needed);
}

function clipGain(clip: Clip, timeline: Pick<Project["timeline"], "tracks">, local: number): number {
  const lane = resolveClipVolumeAutomation(clip, timeline);
  const volume = lane.length ? sampleClipAutomation(lane, local, clip.volume).value : clip.volume;
  const fade = getClipFadeEnvelopePoints({
    clipOffset: 0, rangeDuration: clip.duration, clipDuration: clip.duration,
    fadeIn: clip.fade?.fadeIn, fadeOut: clip.fade?.fadeOut, fadeOrigin: clip.fade?.origin,
  });
  return volume * (fade.length ? sampleClipAutomation(fade, local, 1).value : 1);
}

function addLevels(into: { bands: Float32Array; wave: Float32Array }, project: SoundProject, trackId: string | undefined, time: number, gain: number, depth: number): void {
  for (const track of heardTracks(project.timeline.tracks, trackId)) {
    for (const clip of track.clips) {
      const local = time - clip.startTime;
      if (local < 0 || local >= clipPlayDuration(clip)) continue;
      const level = gain * clipGain(clip, project.timeline, local);
      if (!(level > 0)) continue;
      const speed = clip.speed && clip.speed > 0 ? clip.speed : 1;
      const at = clip.reversed ? clip.outPoint - local * speed : clip.inPoint + local * speed;
      const group = getCompoundClipId(clip);
      if (group) {
        const content = project.compoundClips?.find((entry) => entry.id === group)?.content;
        if (content && depth < 8) addLevels(into, { ...project, timeline: { ...project.timeline, tracks: content.tracks } }, undefined, at, level, depth + 1);
        continue;
      }
      const analysis = analysisFor(project.mediaLibrary.items.find((item) => item.id === clip.mediaId))?.analysis;
      if (!analysis?.frames) continue;
      const position = Math.max(0, Math.min(analysis.frames - 1, at * FRAMES_PER_SECOND));
      const frame = Math.floor(position), mix = position - frame;
      const a = frame * FRAME_BYTES, b = Math.min(analysis.frames - 1, frame + 1) * FRAME_BYTES;
      const lift = (20 * Math.log10(level)) / RANGE_DB;
      for (let i = 0; i < VISUALIZER_BANDS; i++) {
        const raw = (analysis.data[a + i] * (1 - mix) + analysis.data[b + i] * mix) / 255;
        if (raw > 0) into.bands[i] = Math.max(into.bands[i], Math.min(1, raw + lift));
      }
      const nearest = (mix < 0.5 ? a : b) + VISUALIZER_BANDS;
      for (let i = 0; i < WAVE_POINTS; i++) into.wave[i] += ((analysis.data[nearest + i] - 128) / 127) * level;
    }
  }
}

/** What the visualizer shows at `time` (seconds on the timeline). Files not analysed yet count as silent. */
export function visualizerLevelsAt(project: SoundProject, settings: VisualizerSettings, time: number): VisualizerLevels {
  const levels = { bands: new Float32Array(VISUALIZER_BANDS), wave: new Float32Array(WAVE_POINTS) };
  addLevels(levels, project, settings.trackId, time, 1, 0);
  const sensitivity = settings.sensitivity ?? 1;
  for (let i = 0; i < VISUALIZER_BANDS; i++) levels.bands[i] = Math.min(1, levels.bands[i] * sensitivity);
  for (let i = 0; i < WAVE_POINTS; i++) levels.wave[i] = Math.max(-1, Math.min(1, levels.wave[i] * sensitivity * 1.6));
  return levels;
}

/** Draws into the box centred on (x, y). The preview and the export both draw with this. */
export function drawVisualizer(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  kind: VisualizerKind,
  { bands, wave }: VisualizerLevels,
  x: number, y: number, width: number, height: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.setLineDash([]);
  ctx.beginPath();
  if (kind === "wave") {
    ctx.lineWidth = Math.max(1, height * 0.03);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    wave.forEach((value, i) => {
      // Taper the ends so the line starts and stops on its centre.
      const taper = Math.sin((Math.PI * i) / (wave.length - 1));
      const px = x - width / 2 + (width * i) / (wave.length - 1), py = y - (value * taper * height) / 2;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    });
    ctx.stroke();
    return;
  }
  const count = bands.length;
  if (kind === "circle") {
    const outer = Math.min(width, height) / 2, inner = outer * 0.55;
    // Mirrored left and right, so the ring closes without a jump.
    const spokes = count * 2;
    ctx.lineWidth = Math.max(1, ((2 * Math.PI * inner) / spokes) * 0.6);
    ctx.lineCap = "round";
    for (let i = 0; i < spokes; i++) {
      const value = bands[i < count ? i : spokes - 1 - i];
      const angle = -Math.PI / 2 + ((i + 0.5) / spokes) * 2 * Math.PI;
      const end = inner + Math.max(0.01, value) * (outer - inner);
      ctx.moveTo(x + Math.cos(angle) * inner, y + Math.sin(angle) * inner);
      ctx.lineTo(x + Math.cos(angle) * end, y + Math.sin(angle) * end);
    }
    ctx.stroke();
    return;
  }
  const step = width / count, bar = step * 0.65;
  bands.forEach((value, i) => {
    const tall = Math.max(bar * 0.5, value * height);
    ctx.roundRect(x - width / 2 + i * step + (step - bar) / 2, y + height / 2 - tall, bar, tall, Math.min(bar, tall) / 2);
  });
  ctx.fill();
}
