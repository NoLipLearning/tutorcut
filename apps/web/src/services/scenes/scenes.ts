/** Ready-made 3D scenes: adding one to the timeline and changing it from its simple controls. */
import { editSceneOfClip, insertScene, type MediaItem, type SequenceEditResult } from "@openreel/core";
import { createStageComposition, rebuildStage, stageAssetIds, stageOf, type MotionStage, type StageItem, type StageChange, type StagePresetId } from "@openreel/core/motion/motion-stage";
import { effectCues } from "@openreel/core/video/effect-timing";
import type { MotionAsset } from "@openreel/core";
import { useProjectStore } from "../../stores/project-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useUIStore } from "../../stores/ui-store";
import { commitSequenceEdit } from "../sequence-commands";
import { cutOutPerson, hasCutOut, PROBABLY } from "./cut-out";

const CAST = 6, PICTURES = 12;
const usable = (item: MediaItem) => !item.isPending && !item.isPlaceholder && !!item.blob && (item.type === "image" || item.type === "video");
const cutOutName = (name: string) => `${name.replace(/\.[^.]+$/, "")} cut-out.png`;

export const sceneAsset = (item: MediaItem): MotionAsset =>
  ({ id: item.id, type: item.type === "video" ? "video" : "image", name: item.name, mediaId: item.id, width: item.metadata.width, height: item.metadata.height, ...(item.type === "video" ? { duration: item.metadata.duration } : {}) });

const items = () => useProjectStore.getState().project.mediaLibrary.items;
// Looked at once for as long as the app is open: does a picture have a cut-out in it, and which item holds the one we made.
const clear = new Map<string, boolean>(), made = new Map<string, string | null>();

/** The cut-out of a photo, or of one frame of a video; a new one is added to the project's media. `cut: false` only takes what is a cut-out already; `certain` is how sure it must be that this is a person. */
export async function castOf(item: MediaItem, { cut: cutting = true, certain = PROBABLY, frame }: { readonly cut?: boolean; readonly certain?: number; readonly frame?: { readonly time: number; readonly picture: () => Promise<ImageBitmap | null> } } = {}): Promise<MediaItem | null> {
  if (!item.blob || (item.type !== "image" && !frame)) return null;
  if (clear.get(item.id)) return item;
  const known = made.get(item.id);
  if (known !== undefined) { const found = known && items().find((one) => one.id === known); if (found || known === null) return found || null; }
  const name = cutOutName(frame ? `${item.name.replace(/\.[^.]+$/, "")} at ${frame.time.toFixed(1)} s.png` : item.name);
  const before = items().find((one) => one.name === name);
  if (before) { made.set(item.id, before.id); return before; }
  const picture = await (frame ? frame.picture() : createImageBitmap(item.blob)).catch(() => null);
  if (!picture) return null;
  try {
    if (!frame && !clear.has(item.id)) clear.set(item.id, hasCutOut(picture));
    if (clear.get(item.id)) return item;
    if (!cutting) return null;
    const cut = await cutOutPerson(picture, certain).catch(() => null);
    // Someone who asks for this picture by hand is content with less.
    if (!cut) { if (certain <= PROBABLY) made.set(item.id, null); return null; }
    const result = await useProjectStore.getState().importMedia(new File([cut], name, { type: "image/png" }));
    const added = result.success ? items().find((one) => one.name === name) : undefined;
    if (added) { made.set(item.id, added.id); clear.set(added.id, true); }
    return added ?? null;
  } finally { picture.close(); }
}

/** Sorts media into cut-outs that stand in the scene and whole pictures. People are cut out of photos on the way. */
export async function sortForScene(ids: readonly string[], onProgress: (done: number) => void = () => undefined): Promise<{ cast: MotionAsset[]; pictures: MotionAsset[] }> {
  const chosen = ids.flatMap((id) => items().find((item) => item.id === id && usable(item)) ?? []), cast = new Map<string, MotionAsset>(), pictures: MotionAsset[] = [];
  for (const [index, item] of chosen.entries()) {
    const figure = cast.size < CAST ? await castOf(item) : clear.get(item.id) ? item : null;
    if (figure) cast.set(figure.id, sceneAsset(figure));
    if (figure?.id !== item.id && pictures.length < PICTURES) pictures.push(sceneAsset(item));
    onProgress((index + 1) / chosen.length);
  }
  return { cast: [...cast.values()], pictures };
}

/** The media to use when nothing is said: what is selected in the project, or everything in it. */
export function mediaForScene(): string[] {
  const selected = new Set(useUIStore.getState().selectedItems.map((item) => item.id)), all = items().filter(usable).filter((item) => !/ cut-out\.png$/.test(item.name) || selected.has(item.id));
  const picked = all.filter((item) => selected.has(item.id));
  return (picked.length ? picked : all).slice(0, PICTURES + CAST).map((item) => item.id);
}

export interface SceneRequest {
  readonly preset: StagePresetId;
  /** Sorted into cut-outs and pictures. */
  readonly mediaIds?: readonly string[];
  /** Or already sorted. */
  readonly cast?: readonly string[];
  readonly pictures?: readonly string[];
  readonly words?: string;
  readonly color?: string;
  readonly seed?: number;
  readonly every?: number;
  readonly light?: number;
  readonly blur?: number;
  readonly shake?: number;
  readonly letters?: string;
  readonly lines?: number;
  /** For scenes made of pieces, as in StageIngredients. */
  readonly pieces?: number;
  readonly moment?: number;
  readonly pointX?: number;
  readonly pointY?: number;
  /** 0 to 1: soft light and haze over everything, as in MotionStage. */
  readonly wash?: number;
  /** Another look of the scene, strong light that keeps drawings, and the light coming on, as in StageIngredients. */
  readonly look?: string;
  readonly detail?: string;
  readonly opening?: boolean;
  /** Another camera move, and how often the room is hit, as in StageIngredients. */
  readonly camera?: string;
  readonly tempo?: number;
  readonly duration?: number;
  readonly startTime?: number;
  readonly trackId?: string;
  /** Parts of the finished scene to use instead of its own: a camera path, items, lights. */
  readonly stage?: Partial<MotionStage>;
  /** Things to stand in the scene next to its own. */
  readonly add?: readonly Omit<StageItem, "id">[];
}

const known = (ids: readonly string[] = []) => ids.flatMap((id) => { const item = items().find((one) => one.id === id && usable(one)); return item ? [sceneAsset(item)] : []; });

/** The beats of the music under a scene, in seconds from its start. */
function beatsIn(start: number, duration: number, speed = 1): number[] {
  return effectCues(useProjectStore.getState().project.timeline).beats.map((time) => (time - start) * speed).filter((time) => time >= 0 && time <= duration);
}

/** Adds a scene at the playhead and selects it. One undo step (cut-outs stay in the project's media). */
export async function addScene(request: SceneRequest, onProgress?: (done: number) => void): Promise<SequenceEditResult> {
  const sorted = request.cast || request.pictures ? { cast: known(request.cast), pictures: known(request.pictures) } : await sortForScene(request.mediaIds ?? mediaForScene(), onProgress);
  const { width, height, frameRate } = useProjectStore.getState().project.settings, { preset, startTime, trackId, words, color, every, light, blur, shake, letters, lines, pieces, moment, pointX, pointY, wash, look, detail, opening, camera, tempo } = request;
  const plain = createStageComposition(preset, { ...sorted, words, color, every, light, blur, shake, letters, lines, pieces, moment, pointX, pointY, wash, look, detail, opening, camera, tempo, beats: beatsIn(startTime ?? useTimelineStore.getState().playheadPosition, request.duration ?? 4), seed: request.seed ?? 1 + Math.floor(Math.random() * 999_983), duration: request.duration ?? 4, width, height, frameRate });
  const changed = (stage: MotionStage): MotionStage => { const next = { ...stage, ...request.stage }; return { ...next, items: [...next.items, ...(request.add ?? []).map((item, index) => ({ ...item, id: `added-${index}` }))] }; };
  let composition = request.stage || request.add ? { ...plain, layers: plain.layers.map((layer) => (layer.type === "scene3d" && layer.stage ? { ...layer, stage: changed(layer.stage) } : layer)) } : plain;
  // A picture that only an item or a light uses belongs to the scene too.
  const stage = stageOf(composition), more = stage ? stageAssetIds(stage).filter((id) => !composition.assets.some((asset) => asset.id === id)) : [], found = known(more), missing = more.filter((id) => !found.some((asset) => asset.id === id));
  if (missing.length) return { ok: false, message: `These pictures of the scene are not in the project's media: ${missing.join(", ")}` };
  if (found.length) composition = { ...composition, assets: [...composition.assets, ...found] };
  const done = await commitSequenceEdit("Add 3D scene", (project) => insertScene(project, composition, { trackId, startTime: startTime ?? useTimelineStore.getState().playheadPosition }));
  if (done.ok && done.clipId) {
    const track = useProjectStore.getState().project.timeline.tracks.find((one) => one.clips.some((clip) => clip.id === done.clipId));
    useUIStore.getState().select({ type: "clip", id: done.clipId, ...(track ? { trackId: track.id } : {}) });
  }
  return done;
}

export type SceneChange = Omit<StageChange, "cast" | "pictures"> & { readonly mediaIds?: readonly string[] };

/** Changes a scene from its simple controls. One undo step; another clip that shows the same scene keeps it as it was. */
export async function changeScene(clipId: string, { mediaIds, ...change }: SceneChange, onProgress?: (done: number) => void): Promise<SequenceEditResult> {
  const sorted = mediaIds ? await sortForScene(mediaIds, onProgress) : {};
  const clip = useProjectStore.getState().project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId), speed = Math.abs(clip?.speed ?? 1);
  const beats = clip ? beatsIn(clip.startTime, clip.duration * speed, speed) : [];
  return commitSequenceEdit("Change 3D scene", (project) => editSceneOfClip(project, clipId, (composition) => rebuildStage(composition, { ...change, ...sorted, beats })));
}
