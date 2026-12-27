import { HYPER_SOUND_PRESETS, hyperSoundEffects, resolveTimelinePlacement, type Clip, type Effect, type HyperSoundPresetId, type Project } from "@openreel/core";
import { translateNow } from "@openreel/i18n/translate";
import { useProjectStore } from "../../stores/project-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { commitSequenceEdit } from "../sequence-commands";

/** Effects that belong to a sound look carry its name in their id, so choosing another look takes the old one away. */
const MARK = "sound-look:";

export function soundLookOf(clip: Pick<Clip, "audioEffects" | "speed" | "pitchCorrection">): HyperSoundPresetId | null {
  const marked = clip.audioEffects.find((effect) => effect.id.startsWith(MARK));
  if (marked) return marked.id.slice(MARK.length).split(":")[0] as HyperSoundPresetId;
  return clip.pitchCorrection === false && clip.speed === 1.25 ? "sped-up" : null;
}

/** Puts one of the music looks on a clip, or takes it off. One undo step. */
export async function setSoundLook(clipId: string, look: HyperSoundPresetId | null): Promise<void> {
  const store = useProjectStore.getState(), find = () => useProjectStore.getState().project.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === clipId);
  const clip = find();
  if (!clip) return;
  const act = async (type: string, params: Record<string, unknown>) => {
    const result = await useProjectStore.getState().executeAction({ id: crypto.randomUUID(), timestamp: Date.now(), type, params });
    if (!result.success) throw new Error(result.error?.message ?? translateNow("The sound could not be changed."));
  };
  const before = soundLookOf(clip), speedOf = (id: HyperSoundPresetId | null) => HYPER_SOUND_PRESETS.find((preset) => preset.id === id)?.speed ?? 1;
  store.beginHistoryGroup("Sound look");
  try {
    for (const effect of clip.audioEffects) if (effect.id.startsWith(MARK)) await store.removeAudioEffect(clipId, effect.id);
    // A speed the person chose stays unless the look has its own.
    const speed = speedOf(look) !== 1 ? speedOf(look) : speedOf(before) !== 1 ? 1 : (clip.speed ?? 1);
    if (speed !== (clip.speed ?? 1)) await act("clip/setSpeed", { clipId, speed });
    if (speedOf(look) !== 1 || speedOf(before) !== 1) await act("clip/setPitchCorrection", { clipId, pitchCorrection: speedOf(look) === 1 });
    if (look) for (const [i, item] of hyperSoundEffects(look).entries()) {
      if (!(await store.addAudioEffect(clipId, { id: `${MARK}${look}:${i}:${crypto.randomUUID()}`, type: item.type, params: item.params, enabled: true } as Effect))) throw new Error(translateNow("The sound could not be changed."));
    }
  } finally {
    useProjectStore.getState().endHistoryGroup();
  }
}

/** Puts pictures and clips one after another at the playhead, each on screen for a few frames. One undo step. */
export function flickThrough(project: Project, mediaIds: readonly string[], frames: number, at: number): Project | null {
  const fps = project.settings.frameRate, each = frames / fps, start = Math.round(at * fps) / fps;
  const items = mediaIds.flatMap((id) => project.mediaLibrary.items.find((item) => item.id === id && (item.type === "image" || item.type === "video")) ?? []);
  const under = project.timeline.tracks.find((track) => track.type === "video" && !track.locked) ?? project.timeline.tracks[0];
  if (items.length < 2 || !under) return null;
  const placed = resolveTimelinePlacement(project, { targetTrackId: under.id, startTime: start, duration: items.length * each, policy: "stack-above", newTrackId: `track-${crypto.randomUUID()}` });
  if (!placed.ok) return null;
  const clips = items.map((item, i): Clip => ({
    id: crypto.randomUUID(), mediaId: item.id, trackId: placed.trackId, startTime: start + i * each, duration: each, inPoint: 0, outPoint: each, effects: [], audioEffects: [], volume: 0, keyframes: [],
    transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1, fitMode: "cover" },
  }));
  const tracks = [...project.timeline.tracks];
  if (placed.createdTrack) tracks.splice(placed.createdTrack.position, 0, { ...under, id: placed.createdTrack.id, name: translateNow("Quick pictures"), type: "video", clips: [], transitions: [], locked: false, hidden: false, muted: false, solo: false });
  const end = start + items.length * each;
  return { ...project, timeline: { ...project.timeline, duration: Math.max(project.timeline.duration, end), tracks: tracks.map((track) => (track.id === placed.trackId ? { ...track, clips: [...track.clips, ...clips].sort((a, b) => a.startTime - b.startTime) } : track)) } };
}

export async function addFlickThrough(mediaIds: readonly string[], frames: number) {
  const at = useTimelineStore.getState().playheadPosition;
  return commitSequenceEdit("Flick through pictures", (project) => {
    const next = flickThrough(project, mediaIds, frames, at);
    return next ? { ok: true, project: next } : { ok: false, message: "Choose two or more pictures or clips first." };
  });
}
