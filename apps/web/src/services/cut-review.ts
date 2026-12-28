/**
 * Every automatic cut (silences, filler words, long pauses) is proposed first: the cuts lie red on the timeline, can be
 * heard, moved or kept one by one, and only "Cut" changes the project, as one undo step.
 */
import { fillerWords, findFillerWords, getMasterClock, getRealtimeAudioGraph, SpeedEngine, tracksUnderCuts, type Clip, type Project, type Subtitle, type TimeRange } from "@openreel/core";
import { buildTranscript, type TranscriptWord } from "@openreel/core/captions/transcript";
import { cutAroundWord, findQuietParts, measureSoundLevels, suggestPauseLevel, type PauseSettings, type SoundLevels } from "@openreel/core/audio/speech-pauses";
import { translateNow } from "@openreel/i18n/translate";
import { useProjectStore } from "../stores/project-store";
import { useUIStore } from "../stores/ui-store";
import { useTimelineStore } from "../stores/timeline-store";
import { useCutReviewStore, type CutReview, type CutReviewKind, type ReviewCut } from "../stores/cut-review-store";
import { wordsToPhrases } from "../workers/speech-phrases";
import { resolveCaptionSource } from "./caption-source";
import { getSpeechSettings } from "./speech-settings";
import { toast } from "../stores/notification-store";
import { cutTranscriptRanges, type TranscriptOutcome } from "./transcript-commands";

export const PAUSE_DEFAULTS: PauseSettings = { threshold: -40, minSilenceDuration: 0.5, paddingBefore: 0.1, paddingAfter: 0.1 };

/** Where every clip lies. Cuts found on one layout must not be made on another. */
export const clipLayout = (project: Project): string =>
  project.timeline.tracks.map((track) => `${track.id}${track.locked ? "!" : ""}=${track.clips.map((clip) => [clip.id, clip.startTime, clip.duration, clip.inPoint, clip.speed ?? 1, clip.reversed ? 1 : 0].join(",")).join(";")}`).join("|");

const findClip = (id: string): Clip | undefined => useProjectStore.getState().getClip(id);

/** Seconds into the clip to seconds into its file, with speed changes, held frames and reversing. */
function sourceClock(clip: Clip): (local: number) => number {
  const engine = new SpeedEngine(), span = clip.outPoint - clip.inPoint;
  engine.setClipSpeed(clip.id, Math.abs(clip.speed ?? 1), span);
  engine.setReverse(clip.id, clip.reversed === true || (clip.speed ?? 1) < 0, span);
  for (const key of clip.speedKeyframes ?? []) engine.addSpeedKeyframe(clip.id, key.time, key.speed, key.easing);
  for (const held of clip.freezeFrames ?? []) engine.createFreezeFrame(clip.id, held.sourceTime, held.startTime, held.duration);
  return (local) => clip.inPoint + engine.getSourceTimeAtPlaybackTime(clip.id, local);
}

const heard = new WeakMap<Blob, { from: number; to: number; track: number; levels: SoundLevels }>();

/** The levels of a clip's sound, kept so that moving a slider answers at once. */
export async function clipLevels(clipId: string, options: { signal?: AbortSignal; onProgress?: (share: number) => void } = {}): Promise<SoundLevels> {
  const clip = findClip(clipId);
  if (!clip) throw new Error(translateNow("This clip is no longer on the timeline."));
  const blob = useProjectStore.getState().getMediaItem(clip.mediaId)?.blob;
  if (!blob) throw new Error(translateNow("The file of this clip can't be read right now."));
  const track = clip.audioTrackIndex ?? 0, from = Math.max(0, clip.inPoint - 0.5), to = clip.outPoint + 0.5, known = heard.get(blob);
  if (known && known.track === track && known.from <= from && known.to >= to) return known.levels;
  const levels = await measureSoundLevels(blob, { from, to, audioTrackIndex: track, ...options });
  heard.set(blob, { from, to, track, levels });
  return levels;
}

/** The pauses of one clip, in seconds on the timeline. */
export function pausesOnTimeline(clip: Clip, levels: SoundLevels, settings: PauseSettings): ReviewCut[] {
  return findQuietParts(levels, clip.duration, sourceClock(clip), settings)
    .map((run, i) => ({ id: `cut-${i}-${run.start.toFixed(2)}`, start: clip.startTime + run.start, end: clip.startTime + run.end, on: true }));
}

/** The level that suits this clip's own part of the recording. */
export function clipPauseLevel(clip: Clip, levels: SoundLevels): number {
  const part = levels.db.subarray(Math.floor(clip.inPoint / levels.step), Math.ceil(clip.outPoint / levels.step));
  return suggestPauseLevel(part) ?? PAUSE_DEFAULTS.threshold;
}

/** How many pauses a clip has, or null when its sound can't be read or is too long to listen to unasked. */
export async function countPauses(clipId: string): Promise<number | null> {
  const clip = findClip(clipId);
  if (!clip || clip.outPoint - clip.inPoint > 15 * 60) return null;
  const levels = await clipLevels(clipId).catch(() => null);
  return levels && pausesOnTimeline(clip, levels, { ...PAUSE_DEFAULTS, threshold: clipPauseLevel(clip, levels) }).length;
}

/** Runs something that listens to a clip, with its progress in the bar and a way to stop it. */
async function listening(clipId: string, task: "silences" | "fillers", work: (context: { signal: AbortSignal; tell: (share: number, message?: string) => void }) => Promise<(clip: Clip) => void>): Promise<void> {
  useCutReviewStore.getState().close();
  const stop = new AbortController();
  const mine = () => !stop.signal.aborted && useCutReviewStore.getState().listening?.clipId === clipId;
  const show = (share: number, message?: string) => useCutReviewStore.getState().listen({ clipId, task, share, ...(message ? { message } : {}), stop: () => stop.abort() });
  show(0);
  try {
    const finish = await work({ signal: stop.signal, tell: (share, message) => { if (mine()) show(share, message); } });
    if (!mine()) return;
    const clip = findClip(clipId);
    if (!clip) throw new Error(translateNow("This clip is no longer on the timeline."));
    finish(clip);
  } catch (error) {
    if (!mine()) return;
    useCutReviewStore.getState().close();
    toast.error(translateNow("Couldn't listen to this clip"), error instanceof Error ? error.message : undefined);
  }
}

/** Listens to a clip and lays the cuts on the timeline, with the level chosen for this recording. */
export const startSilenceReview = (clipId: string): Promise<void> =>
  listening(clipId, "silences", async ({ signal, tell }) => {
    const levels = await clipLevels(clipId, { signal, onProgress: tell });
    return (clip) => {
      const settings = { ...PAUSE_DEFAULTS, threshold: clipPauseLevel(clip, levels) };
      openReview("silences", pausesOnTimeline(clip, levels, settings), clip, { levels, settings });
    };
  });

/** Parts of a clip's file as seconds on the timeline, through speed changes, held frames and reversing. */
export function onTimeline(clip: Clip, ranges: readonly TimeRange[], step = 0.01): (TimeRange | null)[] {
  const clock = sourceClock(clip), found: (TimeRange | null)[] = ranges.map(() => null);
  if (!ranges.length) return found;
  const order = ranges.map((_, i) => i).sort((a, b) => ranges[a].start - ranges[b].start);
  let near = 0;
  for (let local = 0; local < clip.duration; local += step) {
    const time = clock(local + step / 2);
    while (near > 0 && ranges[order[near]].start > time) near--;
    while (near < order.length - 1 && ranges[order[near]].end <= time) near++;
    const index = order[near], range = ranges[index];
    if (time < range.start || time >= range.end) continue;
    const start = clip.startTime + local, end = clip.startTime + Math.min(clip.duration, local + step), known = found[index];
    // Played more than once: the first time only, later ones are left alone.
    if (!known) found[index] = { start, end };
    else if (start - known.end < step / 2) known.end = end;
  }
  return found;
}

/** The caption track that holds what is said. */
const SAID = "Speech";

const spoken = new WeakMap<Blob, { key: string; from: number; to: number; words: TranscriptWord[] }>();
const timed = (cues: readonly Subtitle[]) => cues.length > 0 && cues.every((cue) => cue.words?.length);

/** Every word heard in a clip, hesitations too, in seconds of its file. Kept, and shared with the Source transcript. */
export async function clipWords(clipId: string, options: { signal?: AbortSignal; onProgress?: (share: number, message?: string) => void } = {}): Promise<TranscriptWord[]> {
  const clip = findClip(clipId), media = clip && useProjectStore.getState().getMediaItem(clip.mediaId);
  if (!clip || !media) throw new Error(translateNow("This clip is no longer on the timeline."));
  if (!media.blob) throw new Error(translateNow("The file of this clip can't be read right now."));
  const track = clip.audioTrackIndex ?? 0, { model, language } = getSpeechSettings(), key = `${track} ${model} ${language}`;
  const length = media.metadata?.duration || clip.outPoint, from = Math.max(0, clip.inPoint - 0.5), to = Math.min(length, clip.outPoint + 0.5), known = spoken.get(media.blob);
  if (known && known.key === key && known.from <= from && known.to >= to) return known.words;
  const [{ getSourceTranscriptStore }, { transcribeMediaTracked }] = await Promise.all([import("../stores/source-transcript-store"), import("./source-transcripts/transcribe")]);
  const store = getSourceTranscriptStore().getState();
  if (!track) {
    const record = (await store.refresh(media)).record;
    if (record && timed(record.cues)) return buildTranscript(record.cues).words;
  }
  const cues = await transcribeMediaTracked(media, { from, to, audioTrackIndex: track, model, language, signal: options.signal, onProgress: (share, message) => options.onProgress?.(share ?? 0, message) });
  const words = buildTranscript(cues).words;
  spoken.set(media.blob, { key, from, to, words });
  if (!track && cues.length && to - from >= length - 0.05) await store.adopt(media, cues, "whisper").catch(() => undefined);
  return words;
}

/**
 * Writes down what is said in the clips captions are made from, each word with its own time, so the video can be cut by
 * its text. Kept as a caption track that is not in the picture. One undo step.
 */
export async function writeTranscript(options: { signal?: AbortSignal; onProgress?: (share: number, message?: string) => void } = {}): Promise<TranscriptOutcome> {
  const before = useProjectStore.getState().project, layout = clipLayout(before), { clipIds } = resolveCaptionSource(before, useUIStore.getState().selectedItems);
  if (!clipIds.length) return { success: false, message: translateNow("Put a clip with speech on the timeline first.") };
  const cues: Subtitle[] = [];
  for (const [index, id] of clipIds.entries()) {
    const words = await clipWords(id, { signal: options.signal, onProgress: (share, message) => options.onProgress?.((index + share) / clipIds.length, message) });
    const clip = findClip(id);
    if (!clip || clipLayout(useProjectStore.getState().project) !== layout) return { success: false, message: translateNow("The timeline changed. Try again.") };
    const placed = onTimeline(clip, words), heard = words.flatMap((word, i) => (placed[i] ? [{ text: word.text, timestamp: [placed[i].start, placed[i].end] as [number, number] }] : []));
    for (const phrase of wordsToPhrases(heard.sort((a, b) => a.timestamp[0] - b.timestamp[0]), clip.startTime + clip.duration)) {
      cues.push({ id: `said-${crypto.randomUUID()}`, text: phrase.text, startTime: phrase.timestamp[0]!, endTime: phrase.timestamp[1]!, hidden: true, captionTrackId: SAID,
        words: phrase.words!.map((word) => ({ text: word.text, startTime: word.start, endTime: word.end })) });
    }
  }
  if (!cues.length) return { success: false, message: translateNow("No speech was heard in this clip.") };
  const others = useProjectStore.getState().project.timeline.subtitles.filter((cue) => cue.captionTrackId !== SAID);
  const result = await useProjectStore.getState().executeAction({ type: "subtitle/setAll", id: crypto.randomUUID(), timestamp: Date.now(), params: { subtitles: [...others, ...cues] } });
  return result.success ? { success: true } : { success: false, message: result.error?.message };
}

/** Listens for "um", "uh" and the like, and lays them on the timeline as cuts. Words that can also be meant start out kept. */
export const startFillerReview = (clipId: string): Promise<void> =>
  listening(clipId, "fillers", async ({ signal, tell }) => {
    const words = await clipWords(clipId, { signal, onProgress: (share, message) => tell(share * 0.95, message) });
    const levels = await clipLevels(clipId, { signal, onProgress: (share) => tell(0.95 + share * 0.05) });
    return (clip) => {
      if (!words.length) throw new Error(translateNow("No speech was heard in this clip."));
      const { sure, loose } = fillerWords(getSpeechSettings().language), certain = new Set(sure), threshold = clipPauseLevel(clip, levels);
      const middle = (word: TranscriptWord | undefined) => (word ? (word.start + word.end) / 2 : undefined);
      const found = findFillerWords(words, [...sure, ...loose]).filter((one) => one.end > clip.inPoint && one.start < clip.outPoint);
      const parts = found.map((one) => cutAroundWord(levels, one, threshold, { low: middle(words[one.wordStart - 1]), high: middle(words[one.wordEnd + 1]) }));
      // Two in a row share the pause between them.
      parts.forEach((part, i) => { if (i && part.start < parts[i - 1].end) part.start = Math.min(part.end - 0.04, parts[i - 1].end); });
      const cuts = onTimeline(clip, parts).flatMap((range, i) => (range ? [{ id: `filler-${found[i].wordStart}`, ...range, on: certain.has(found[i].phrase), text: found[i].text }] : []));
      if (cuts.length) openReview("fillers", cuts, clip);
      else {
        useCutReviewStore.getState().close();
        toast.info(translateNow("No filler words found."));
      }
    };
  });

/** New settings: the cuts are found again, and what was kept by hand stays kept. */
export function retuneSilences(patch: Partial<PauseSettings>): void {
  const { review, setCuts } = useCutReviewStore.getState(), clip = review?.clipId ? findClip(review.clipId) : undefined;
  if (!review?.tuning || !clip) return;
  const settings = { ...review.tuning.settings, ...patch }, kept = review.cuts.filter((cut) => !cut.on);
  setCuts(pausesOnTimeline(clip, review.tuning.levels, settings)
    .map((cut) => ({ ...cut, on: !kept.some((old) => old.start < cut.end && old.end > cut.start) })), settings);
}

/** Shows cuts for approval. `clip` is where they were heard; its track is always cut. */
export function openReview(kind: CutReviewKind, cuts: ReviewCut[], clip?: Clip, tuning?: CutReview["tuning"]): void {
  const project = useProjectStore.getState().project;
  const ordered = [...cuts].sort((a, b) => a.start - b.start);
  useTimelineStore.getState().pause();
  useCutReviewStore.getState().open({ kind, ...(clip ? { clipId: clip.id } : {}), cuts: ordered, leaveTrackIds: tracksUnderCuts(project, ordered, clip?.trackId), layout: clipLayout(project), ...(tuning ? { tuning } : {}) });
}

const LABELS: Record<CutReviewKind, string> = { silences: "Cut silence", fillers: "Remove filler words", pauses: "Remove pauses" };

/** Makes the cuts that are on: one undo step. */
export function applyReview(): TranscriptOutcome {
  const { review, close } = useCutReviewStore.getState();
  const cuts = review?.cuts.filter((cut) => cut.on) ?? [];
  if (!review || !cuts.length) return { success: false, message: translateNow("There is nothing to cut.") };
  if (review.layout !== clipLayout(useProjectStore.getState().project)) {
    close();
    return { success: false, message: translateNow("The timeline changed. Look for the cuts again.") };
  }
  useTimelineStore.getState().pause();
  const outcome = cutTranscriptRanges(cuts, LABELS[review.kind], review.leaveTrackIds);
  if (outcome.success) close("cut");
  return outcome;
}

/** Seconds of lead-in and lead-out around a cut that is listened to. */
const AROUND = 1.2;

/** Plays from just before a cut to just after it, the way it will sound. */
export function hearCut(id: string): void {
  const { review, focus, setStopAt } = useCutReviewStore.getState(), cut = review?.cuts.find((one) => one.id === id);
  if (!cut) return;
  const timeline = useTimelineStore.getState();
  timeline.pause();
  focus(id);
  // The preview takes the new place on its next pass; started in the same one, it would go on from the old place.
  timeline.seekTo(Math.max(0, cut.start - AROUND));
  window.setTimeout(() => {
    setStopAt(cut.end + AROUND);
    useTimelineStore.getState().play();
  }, 60);
}

/** Jumps over the cuts while the review is open. Returns the way to stop doing so. */
export function skipCutsWhilePlaying(): () => void {
  const clock = getMasterClock();
  return clock.subscribe({
    onTimeUpdate: (time) => {
      const { review, skip, stopAt, setStopAt } = useCutReviewStore.getState();
      if (!review || !clock.isPlaying) return;
      if (stopAt !== null && time >= stopAt) {
        setStopAt(null);
        useTimelineStore.getState().pause();
        return;
      }
      if (!skip) return;
      // Half a frame early, so the first sound of the cut is not heard.
      const cut = review.cuts.find((one) => one.on && time >= one.start - 0.008 && time < one.end - 0.02);
      if (!cut) return;
      clock.seek(cut.end);
      getRealtimeAudioGraph().seekTo(cut.end);
    },
  });
}
