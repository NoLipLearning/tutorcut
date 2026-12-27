/** Opening a clip as layers: the window with layers, keys, curves, masks and tracking. */
import { editSceneOfClip, insertScene, openClipAsLayers, sceneOfClip, type Clip, type MotionComposition, type SequenceEditResult } from "@openreel/core";
import { useLayersWindowStore } from "../../stores/layers-window-store";
import { useProjectStore } from "../../stores/project-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useUIStore } from "../../stores/ui-store";
import { commitSequenceEdit } from "../sequence-commands";

const project = () => useProjectStore.getState().project;
const clipOf = (clipId: string): Clip | undefined => project().timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === clipId);

export const canOpenLayers = (clip: Pick<Clip, "mediaId" | "metadata">): boolean => {
  if (sceneOfClip(project(), clip)) return true;
  const type = project().mediaLibrary.items.find((item) => item.id === clip.mediaId)?.type;
  return type === "video" || type === "image";
};

/**
 * Opens a clip in the layers window. A plain video or picture becomes a clip made of layers first (one undo step): it looks
 * and sounds the same, and its sound moves to a clip of its own. A clip that shares its layers with another gets its own.
 */
export async function openLayers(clipId: string): Promise<SequenceEditResult> {
  const clip = clipOf(clipId);
  if (!clip) return { ok: false, message: "That clip no longer exists." };
  const scene = sceneOfClip(project(), clip), store = useProjectStore.getState();
  useTimelineStore.getState().pause();
  if (!scene) {
    const media = project().mediaLibrary.items.find((item) => item.id === clip.mediaId);
    store.beginHistoryGroup("Open as layers");
    try {
      if (media?.type === "video" && clip.volume !== 0 && (media.metadata.hasAudio || media.metadata.channels)) {
        const separated = await store.separateAudio(clipId);
        if (!separated.success) return { ok: false, message: separated.error?.message ?? "The change failed." };
      }
      const opened = await commitSequenceEdit("Open as layers", (now) => openClipAsLayers(now, clipId));
      if (!opened.ok) return opened;
    } finally {
      store.endHistoryGroup();
    }
  } else if (project().timeline.tracks.some((track) => track.clips.some((one) => one.id !== clipId && one.mediaId === clip.mediaId))) {
    const own = await commitSequenceEdit("Open as layers", (now) => editSceneOfClip(now, clipId, (composition) => composition));
    if (!own.ok) return own;
  }
  useLayersWindowStore.getState().open(clipId);
  return { ok: true, project: project(), clipId };
}

/** An empty clip made of layers, at the playhead, opened right away. */
export async function addLayersClip(duration = 5): Promise<SequenceEditResult> {
  const { width, height, frameRate } = project().settings, now = Date.now();
  const composition: MotionComposition = { id: `motion-${crypto.randomUUID()}`, name: "Layers", width, height, frameRate, duration, backgroundColor: "transparent", layers: [], assets: [], variables: [], markers: [], guides: [], createdAt: now, modifiedAt: now };
  const done = await commitSequenceEdit("Add layers", (current) => insertScene(current, composition, { startTime: useTimelineStore.getState().playheadPosition }));
  if (!done.ok || !done.clipId) return done;
  useUIStore.getState().select({ type: "clip", id: done.clipId, trackId: clipOf(done.clipId)!.trackId });
  useLayersWindowStore.getState().open(done.clipId);
  return done;
}
