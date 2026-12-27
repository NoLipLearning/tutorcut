import {
  findEnhanceSpeechEffect, getClipAudioGraph, getEmphasis, getPitchSemitones, resolveAudibleAudioTarget, restoreRange, silenceRange,
  MIX_CHANNELS, PITCH_SHIFT_EFFECT_TYPE, type Clip, type Effect, type ShapeClip,
} from "@openreel/core";
import { translateNow } from "@openreel/i18n/translate";
import { toast } from "../stores/notification-store";
import { useProjectStore } from "../stores/project-store";
import { insertTimelineOverlay } from "../stores/project/insert-timeline-overlay";
import { useTimelineStore } from "../stores/timeline-store";
import { useUIStore } from "../stores/ui-store";
import { setClipChannelMap } from "./audio-channels";
import { clipGainPoints, commitClipGainPoints } from "./clip-gain-edit";
import { applyEnhanceSpeech, removeEnhanceSpeech, setEnhanceSpeechMix } from "./enhance-speech";

/**
 * The sound controls of the simple screen, one function each. They write the same clip settings as the full audio tools,
 * so a clip can move between the two screens.
 */

const project = () => useProjectStore.getState().project;
const allClips = () => project().timeline.tracks.flatMap((track) => track.clips);
const trackOf = (clip: Clip) => project().timeline.tracks.find((track) => track.id === clip.trackId);

/** The clip whose sound is heard for `clipId`: a video whose sound was separated hands over to its sound clip. */
export function audibleClip(clipId: string): Clip | null {
  const clip = allClips().find((candidate) => candidate.id === clipId);
  if (!clip) return null;
  const target = resolveAudibleAudioTarget(clip, project().timeline);
  if (!target) return null;
  const media = project().mediaLibrary.items.find((item) => item.id === target.mediaId);
  if (media && (media.type === "image" || (media.type === "video" && media.metadata.hasAudio === false))) return null;
  return target;
}

/** The audible, unlocked clips behind the current selection. */
export function selectedSoundClips(): Clip[] {
  const found = new Map<string, Clip>();
  for (const id of useUIStore.getState().getSelectedClipIds()) {
    const clip = audibleClip(id);
    if (clip && !trackOf(clip)?.locked) found.set(clip.id, clip);
  }
  return [...found.values()];
}

/** Several edits as one undo step. */
async function together<T>(label: string, work: () => Promise<T>): Promise<T> {
  const history = useProjectStore.getState().actionHistory;
  history.beginGroup(label);
  try {
    return await work();
  } finally {
    history.endGroup();
  }
}

async function act(type: string, params: Record<string, unknown>): Promise<void> {
  const result = await useProjectStore.getState().executeAction({ id: crypto.randomUUID(), timestamp: Date.now(), type, params });
  if (!result.success) throw new Error(result.error?.message ?? translateNow("The sound could not be changed."));
}

/** Adds, changes, or (with null) removes the clip's effect of one kind. */
async function setEffect(clipId: string, type: string, params: Record<string, unknown> | null): Promise<void> {
  const store = useProjectStore.getState();
  const existing = store.getAudioEffects(clipId).find((effect) => effect.type === type);
  let ok: unknown = true;
  if (!params) ok = existing ? await store.removeAudioEffect(clipId, existing.id) : true;
  else if (!existing) ok = await store.addAudioEffect(clipId, { id: crypto.randomUUID(), type, enabled: true, params } as Effect);
  else {
    ok = await store.updateAudioEffect(clipId, existing.id, params);
    if (ok && !existing.enabled) ok = await useProjectStore.getState().toggleAudioEffect(clipId, existing.id, true);
  }
  if (!ok) throw new Error(translateNow("The sound could not be changed."));
}

export const pitchOf = (clip: Clip): number => getPitchSemitones(clip.audioEffects);
export const setPitch = (clipId: string, semitones: number) =>
  setEffect(clipId, PITCH_SHIFT_EFFECT_TYPE, semitones === 0 ? null : { semitones });

/** "Even out volume", 0..100: how strongly loud parts are brought down to the quiet ones. */
export const evenOutParams = (amount: number) => ({
  threshold: -10 - amount * 0.35, ratio: 1.5 + amount * 0.065, attack: 0.005, release: 0.2, knee: 12,
});
export function evenOutOf(clip: Clip): number {
  const effect = clip.audioEffects.find((candidate) => candidate.type === "compressor" && candidate.enabled);
  const threshold = Number(effect?.params.threshold);
  return Number.isFinite(threshold) ? Math.round(Math.max(1, Math.min(100, (-10 - threshold) / 0.35))) : 0;
}
export const setEvenOut = (clipId: string, amount: number) => setEffect(clipId, "compressor", amount <= 0 ? null : evenOutParams(amount));

export const isMono = (clip: Clip): boolean => clip.channelMap?.format === "mono" && clip.channelMap.sources[0] === MIX_CHANNELS;
export async function setMono(clipId: string, mono: boolean): Promise<void> {
  const result = await setClipChannelMap([clipId], mono ? { format: "mono", sources: [MIX_CHANNELS] } : null);
  if (!result.success) throw new Error(result.error?.message);
}

export const LOWER_OTHERS_DB = 14;
export const lowerOthersOf = (clip: Clip): number | null => getEmphasis(clip)?.amountDb ?? null;
export const setLowerOthers = (clipId: string, amountDb: number | null) =>
  act("audio/setEmphasis", { clipId, config: amountDb === null ? null : { amountDb, fadeMs: 400 } });

export const NOISE_AMOUNT = 85;
/** Takes background noise and echo out of a voice; `amount` 0 turns it off. */
export async function setNoiseRemoval(clipId: string, amount: number): Promise<void> {
  if (amount <= 0) return void (await removeEnhanceSpeech(clipId));
  await together("Remove background noise", async () => {
    if (!findEnhanceSpeechEffect(audibleClip(clipId) ?? undefined)) await applyEnhanceSpeech([clipId]);
    await setEnhanceSpeechMix(clipId, amount);
  });
}

/** One button for a voice: noise out, volume even. */
export const cleanUpVoice = (clipId: string) => together("Clean up voice", async () => {
  await setNoiseRemoval(clipId, NOISE_AMOUNT);
  await setEvenOut(clipId, 50);
});

export const setFade = (clipId: string, edge: "fadeIn" | "fadeOut", seconds: number) => act("audio/setFade", { clipId, [edge]: seconds });

/** How loud the whole video is, on top of every clip and track; 1 = as mixed. */
export const overallVolume = () => project().timeline.masterAudioRack?.volume ?? 1;
export async function setOverallVolume(volume: number): Promise<void> {
  const rack = project().timeline.masterAudioRack;
  const result = await useProjectStore.getState().setAudioRack("master", { ...rack, effects: rack?.effects ?? [], volume });
  if (!result.success) throw new Error(result.error?.message);
}

/** The section marked on the timeline, if there is one. */
export function markedRange(): { start: number; end: number } | null {
  const { loopStart, loopEnd } = useTimelineStore.getState();
  return loopEnd > loopStart ? { start: loopStart, end: loopEnd } : null;
}

/** Silences (or restores) the marked section of `clips`; with nothing marked, the whole clips. */
export async function setSilence(clips: readonly Clip[], silent: boolean): Promise<number> {
  const range = markedRange();
  let changed = 0;
  await together(silent ? "Silence audio" : "Restore audio", async () => {
    for (const clip of clips) {
      const from = range ? Math.max(0, range.start - clip.startTime) : 0;
      const to = range ? Math.min(clip.duration, range.end - clip.startTime) : clip.duration;
      if (to <= from) continue;
      const points = clipGainPoints(clip);
      if (!silent && !points.length && !getClipAudioGraph(clip, "volume")) continue;
      const next = silent ? silenceRange(points, clip.volume, clip.duration, from, to) : restoreRange(points, clip.volume, from, to);
      if (await commitClipGainPoints(clip.id, next)) changed++;
    }
  });
  return changed;
}

/** Shift+S and Shift+R: works on the selected clips, or on everything under the marked section when nothing is selected. */
export async function silenceSelection(silent: boolean): Promise<void> {
  let clips = selectedSoundClips();
  if (!clips.length && markedRange()) {
    clips = [...new Map(allClips().map((clip) => audibleClip(clip.id)).filter((clip): clip is Clip => !!clip && !trackOf(clip)?.locked)
      .map((clip) => [clip.id, clip])).values()];
  }
  if (!clips.length) {
    toast.warning(translateNow(silent ? "Nothing to silence" : "Nothing to restore"), translateNow("Select a clip with sound, or mark a section of the timeline."));
    return;
  }
  await setSilence(clips, silent);
}

/** Puts a picture of the sound on the timeline: over the selected clip, or 10 seconds from the playhead. */
export async function addVisualizer(kind: NonNullable<ShapeClip["visualizer"]>["kind"], over?: Clip): Promise<ShapeClip | null> {
  const clip = over ?? selectedSoundClips()[0];
  const start = clip?.startTime ?? useTimelineStore.getState().playheadPosition;
  const { width, height } = project().settings;
  // Shape sizes are measured on a canvas whose short side is 1080.
  const wide = (width / Math.min(width, height)) * 1080;
  const extent = kind === "circle" ? { width: 620, height: 620 } : { width: wide * 0.6, height: kind === "wave" ? 260 : 320 };
  const created = await insertTimelineOverlay(start, clip?.duration ?? 10, (trackId) => useProjectStore.getState().createShapeClip(
    trackId, start, "rectangle", clip?.duration ?? 10,
    { fill: { type: "solid", color: "#ffffff", opacity: 1 }, stroke: { color: "#ffffff", width: 0, opacity: 0 } },
    { extent, visualizer: { kind, ...(clip ? { trackId: clip.trackId } : {}) } },
  ));
  if (created) useUIStore.getState().select({ type: "shape-clip", id: created.id, trackId: created.trackId });
  return created;
}

/** Runs an edit and says so when it fails. */
export async function trySound(work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    toast.error(translateNow("The sound could not be changed."), error instanceof Error ? error.message : translateNow("Try again."));
    return false;
  }
}
