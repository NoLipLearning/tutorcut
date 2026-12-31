/** The Hyperjumper Auto-Edit button: look, listen, plan, check, and put the result on a timeline of its own. */
import {
  buildHyperTimeline,
  createSequence,
  fillClipsWithScenes,
  mergeHyperTimeline,
  planHyperEdit,
  syncActiveSequence,
  type Clip,
  type HyperMusic,
  type HyperOptions,
  type HyperPlan,
  type HyperSource,
  type HyperTimeline,
  type Project,
  type SequenceEditResult,
} from "@openreel/core";
import { hyperSceneComposition } from "@openreel/core/timeline/hyper-scene-build";
import { useEngineStore } from "../../stores/engine-store";
import { useProjectStore } from "../../stores/project-store";
import { commitSequenceEdit } from "../sequence-commands";
import { cutOutPeople } from "./people";
import { hyperRecipeOf, type HyperRecipe } from "./recipe";
import { listenToMedia, lookAtMedia } from "./look-and-listen";

export type HyperStage = "look" | "people" | "listen" | "plan" | "check";
export type HyperProgress = (stage: HyperStage, share: number) => void;

// What was seen and heard, for as long as the app is open.
const looked = new Map<string, HyperSource | null>(), heard = new Map<string, HyperMusic | null>();

async function gather(mediaIds: readonly string[], musicId: string | null, scenes: boolean, onProgress: HyperProgress, signal?: AbortSignal) {
  const items = useProjectStore.getState().project.mediaLibrary.items;
  const fresh = items.filter((item) => mediaIds.includes(item.id) && !looked.has(item.id));
  if (fresh.length) {
    const found = await lookAtMedia(fresh, (share) => onProgress("look", share), signal);
    for (const item of fresh) looked.set(item.id, found.find((source) => source.mediaId === item.id) ?? null);
  }
  const song = musicId ? items.find((item) => item.id === musicId) : undefined;
  if (song && !heard.has(song.id)) { onProgress("listen", 0); heard.set(song.id, await listenToMedia(song)); }
  signal?.throwIfAborted();
  const seen = mediaIds.flatMap((id) => looked.get(id) ?? []);
  const sources = scenes ? await cutOutPeople(seen, (share) => onProgress("people", share), signal) : seen;
  return { sources, music: song ? heard.get(song.id) ?? null : null };
}

const withRecipe = (built: HyperTimeline, recipe: HyperRecipe): HyperTimeline => {
  let first = true;
  const strip = (clip: Clip): Clip => {
    const { hyperRecipe: _old, ...metadata } = clip.metadata ?? {};
    void _old;
    const mark = first && "hyperShot" in metadata;
    if (mark) first = false;
    return { ...clip, metadata: mark ? { ...metadata, hyperRecipe: recipe } : metadata };
  };
  return { ...built, timeline: { ...built.timeline, tracks: built.timeline.tracks.map((track) => (track.name === "Hyperjumper pictures" ? { ...track, clips: track.clips.map(strip) } : track)) } };
};

/** Fills a sequence with an edit; its words live next to the other texts of the project. */
function fill(input: Project, sequenceId: string, built: HyperTimeline, sources: readonly HyperSource[]): Project {
  const project = syncActiveSequence(input), old = project.sequences?.find((sequence) => sequence.id === sequenceId);
  const tracks = new Set([...(old?.timeline.tracks ?? []), ...built.timeline.tracks].map((track) => track.id));
  const filled: Project = {
    ...project,
    sequences: project.sequences?.map((sequence) => (sequence.id === sequenceId ? { ...sequence, timeline: built.timeline, modifiedAt: Date.now() } : sequence)),
    ...(project.activeSequenceId === sequenceId ? { timeline: built.timeline } : {}),
    textClips: [...(project.textClips ?? []).filter((clip) => !tracks.has(clip.trackId)), ...built.textClips],
  };
  if (!built.scenes?.length) return filled;
  const at = filled.sequences?.find((sequence) => sequence.id === sequenceId)?.settings ?? project.settings, lengths = new Map(built.timeline.tracks.flatMap((track) => track.clips.map((clip) => [clip.id, clip.duration])));
  return fillClipsWithScenes(filled, sequenceId, built.scenes.map(({ clipId, scene }) => ({ clipId, composition: hyperSceneComposition(scene, sources, lengths.get(clipId) ?? 2, { width: at.width, height: at.height, fps: at.frameRate }) })));
}

/** Draws the middle of every main shot small, and returns the ones where nothing can be seen. */
async function unreadable(project: Project, plan: HyperPlan, fps: number, onProgress: (share: number) => void, signal?: AbortSignal): Promise<number[]> {
  const engine = useEngineStore.getState().videoEngine;
  if (!engine) return [];
  const { width, height } = project.settings, w = Math.max(2, Math.round((width / Math.max(width, height)) * 160) * 2), h = Math.max(2, Math.round((height / Math.max(width, height)) * 160) * 2);
  const ctx = new OffscreenCanvas(48, 27).getContext("2d", { willReadFrequently: true })!, bad: number[] = [];
  const shots = plan.shots.filter((shot) => shot.role !== "burst" && (shot.pieces.length || shot.scene));
  for (const [i, shot] of shots.entries()) {
    signal?.throwIfAborted();
    const piece = shot.scene ? shot : shot.pieces.reduce((a, b) => (b.frames > a.frames ? b : a));
    const { image } = await engine.renderFrame(project, (piece.start + Math.floor(piece.frames * 0.6) + 0.01) / fps, w, h, { includeTransitions: false, textClips: [], shapeClips: [], svgClips: [], stickerClips: [], strictMedia: false });
    ctx.drawImage(image, 0, 0, 48, 27);
    image.close();
    const { data } = ctx.getImageData(0, 0, 48, 27);
    let sum = 0, squares = 0;
    for (let o = 0; o < data.length; o += 4) { const v = (0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]) / 255; sum += v; squares += v * v; }
    const mean = sum / (data.length / 4), spread = Math.sqrt(Math.max(0, squares / (data.length / 4) - mean * mean));
    if (mean < 0.03 || mean > 0.96 || spread < 0.02) bad.push(shot.index);
    onProgress((i + 1) / shots.length);
  }
  return bad;
}

const newSeed = () => 1 + Math.floor(Math.random() * 999_983);

export interface HyperRequest {
  readonly mediaIds: readonly string[];
  readonly musicId: string | null;
  readonly options: Omit<HyperOptions, "seed" | "shotSeeds"> & { readonly seed?: number };
}

/** Makes a new edit in a timeline of its own and opens it. One undo step; the timeline that was open is not touched. */
export async function makeHyperEdit(request: HyperRequest, onProgress: HyperProgress = () => undefined, signal?: AbortSignal): Promise<{ ok: true; plan: HyperPlan } | { ok: false; message: string }> {
  const { sources, music } = await gather(request.mediaIds, request.musicId, !!request.options.scenes, onProgress, signal);
  if (!sources.length) return { ok: false, message: "None of these clips or pictures could be read." };
  let options: HyperOptions = { ...request.options, seed: request.options.seed ?? newSeed() }, plan!: HyperPlan, built!: HyperTimeline;
  onProgress("plan", 0);
  const base = useProjectStore.getState().getFullProject(), name = "Hyperjumper edit";
  const settings = { width: options.width, height: options.height, frameRate: options.fps };
  const create = (project: Project, edit: HyperTimeline): SequenceEditResult => {
    const names = new Set((project.sequences ?? []).map((sequence) => sequence.name));
    let label = name;
    for (let n = 2; names.has(label); n++) label = `${name} ${n}`;
    const made = createSequence(project, { name: label, settings });
    return made.ok && made.sequenceId ? { ok: true, project: fill(made.project, made.sequenceId, edit, sources), sequenceId: made.sequenceId } : made;
  };
  for (let round = 0; ; round++) {
    plan = planHyperEdit(sources, music, options);
    built = buildHyperTimeline(plan, sources, music?.mediaId ?? null, options);
    if (round === 3) break;
    const trial = create(base, built);
    if (!trial.ok) return trial;
    const bad = await unreadable(trial.project, plan, options.fps, (share) => onProgress("check", (round + share) / 3), signal);
    if (!bad.length) break;
    options = { ...options, shotSeeds: { ...options.shotSeeds, ...Object.fromEntries(bad.map((shot) => [shot, newSeed()])) } };
  }
  const recipe: HyperRecipe = { mediaIds: request.mediaIds, musicId: music?.mediaId ?? null, options, locked: [], flashesPerSecond: plan.flashesPerSecond };
  const done = await commitSequenceEdit("Hyperjumper Auto-Edit", (project) => create(project, withRecipe(built, recipe)));
  return done.ok ? { ok: true, plan } : done;
}

type Change = { readonly shuffle: "all" | number } | { readonly lock: number; readonly on: boolean } | { readonly options: Partial<Pick<HyperOptions, "wildness" | "softer" | "scenes">> };

/** Changes the open auto-edit: another version, another look for one shot, a lock, a calmer or wilder one. One undo step. */
export async function changeHyperEdit(change: Change, onProgress: HyperProgress = () => undefined): Promise<{ ok: boolean; message?: string }> {
  const before = useProjectStore.getState().getFullProject(), recipe = hyperRecipeOf(before), sequenceId = before.activeSequenceId;
  if (!recipe || !sequenceId) return { ok: false, message: "Open a Hyperjumper edit first." };
  const now = (project: Project): HyperTimeline => {
    const tracks = new Set(project.timeline.tracks.map((track) => track.id));
    return { timeline: project.timeline, textClips: (project.textClips ?? []).filter((clip) => tracks.has(clip.trackId)) };
  };
  if ("lock" in change) {
    const locked = change.on ? [...new Set([...recipe.locked, change.lock])] : recipe.locked.filter((shot) => shot !== change.lock);
    return commitSequenceEdit(change.on ? "Lock shot" : "Unlock shot", (project) => ({ ok: true, project: fill(project, sequenceId, withRecipe(now(project), { ...recipe, locked }), []) }));
  }
  const { sources, music } = await gather(recipe.mediaIds, recipe.musicId, !!("options" in change ? { ...recipe.options, ...change.options } : recipe.options).scenes, onProgress);
  if (!sources.length) return { ok: false, message: "None of these clips or pictures could be read." };
  let options = recipe.options, keep: ReadonlySet<number> | null = null;
  const old = planHyperEdit(sources, music, options);
  if ("options" in change) options = { ...options, ...change.options };
  else if (change.shuffle === "all" && !recipe.locked.length) options = { ...options, seed: newSeed(), shotSeeds: {} };
  else {
    // The shots around it keep their place, so only the looks are drawn again.
    const all = old.shots.map((shot) => shot.index), again = change.shuffle === "all" ? all.filter((shot) => !recipe.locked.includes(shot)) : [change.shuffle];
    options = { ...options, shotSeeds: { ...options.shotSeeds, ...Object.fromEntries(again.map((shot) => [shot, newSeed()])) } };
    keep = new Set(all.filter((shot) => !again.includes(shot)));
  }
  const plan = planHyperEdit(sources, music, options), built = buildHyperTimeline(plan, sources, music?.mediaId ?? null, options);
  const next: HyperRecipe = { ...recipe, options, flashesPerSecond: plan.flashesPerSecond, locked: keep ? recipe.locked : [] };
  return commitSequenceEdit("Change Hyperjumper edit", (project) => ({ ok: true, project: fill(project, sequenceId, withRecipe(keep ? mergeHyperTimeline(now(project), built, keep) : built, next), sources) }));
}

