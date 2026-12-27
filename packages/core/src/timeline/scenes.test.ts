import { describe, expect, it } from "vitest";
import { ActionExecutor } from "../actions/action-executor";
import { editSnapshot } from "../actions/handlers/edit-snapshot";
import { createStageComposition, rebuildStage, stageOf } from "../motion/motion-stage";
import { buildPixelModel } from "../render-cache/pixel-entities";
import { ProjectSerializer } from "../storage/project-serializer";
import type { Clip, Project } from "../types";
import { activateSequence, deleteSequence, dropUnusedScenes, editSceneOfClip, ensureSequences, insertScene, listSequences, sceneOfClip, unnestClip, type SequenceEditResult } from "./sequences";
import { createTimelineClipCapabilityResolver } from "./timeline-items";

const picture = { id: "m1", type: "image" as const, name: "moon", mediaId: "m1", width: 1600, height: 900 };
const scene = () => createStageComposition("word-canyon", { cast: [], pictures: [picture], words: "hi", seed: 4, duration: 3, width: 1280, height: 720, frameRate: 30 });
const base = (): Project => ({
  id: "p", name: "P", createdAt: 1, modifiedAt: 1, settings: { width: 1280, height: 720, frameRate: 30, sampleRate: 48000, channels: 2 }, mediaLibrary: { items: [] },
  timeline: { tracks: [{ id: "v1", type: "video", name: "v1", mode: "standard", clips: [], transitions: [], locked: false, hidden: false, muted: false, solo: false }], subtitles: [], duration: 0, markers: [] },
} as unknown as Project);
const must = (result: SequenceEditResult) => { if (!result.ok) throw new Error(result.message); return result; };
const clips = (project: Project): Clip[] => project.timeline.tracks.flatMap((track) => track.clips);
const words = (project: Project, clip: Clip) => stageOf(sceneOfClip(project, clip)!.composition)!.recipe!.words;

describe("3D scenes on the timeline", () => {
  it("is an ordinary clip that can be made longer than the scene was designed for", () => {
    const { project, clipId } = must(insertScene(base(), scene(), { trackId: "v1", startTime: 2 })), clip = clips(project)[0];
    expect([clip.id, clip.startTime, clip.duration, clip.trackId]).toEqual([clipId, 2, 3, "v1"]);
    expect(project.timeline.duration).toBeCloseTo(5);
    expect(project.compoundClips![0].content.duration).toBeGreaterThan(600);
    expect(createTimelineClipCapabilityResolver(project.mediaLibrary, project.compoundClips)(clip)).toEqual({ visual: true, audio: false });
  });

  it("changes one clip only, and gives it a scene of its own when another clip shows the same one", () => {
    const added = must(insertScene(base(), scene(), { trackId: "v1", startTime: 0 })), first = clips(added.project)[0];
    const alone = must(editSceneOfClip(added.project, first.id, (one) => rebuildStage(one, { words: "yo" })));
    expect(words(alone.project, clips(alone.project)[0])).toBe("yo");
    expect(alone.project.motionCompositions).toHaveLength(1);

    const copy = { ...first, id: "copy", startTime: 3 };
    const twice: Project = { ...added.project, timeline: { ...added.project.timeline, tracks: added.project.timeline.tracks.map((track) => ({ ...track, clips: [...track.clips, copy] })) } };
    const split = must(editSceneOfClip(twice, "copy", (one) => rebuildStage(one, { words: "yo" })));
    expect(clips(split.project).map((clip) => words(split.project, clip))).toEqual(["hi", "yo"]);
  });

  it("draws again in the render cache when its scene changes", () => {
    const added = must(insertScene(base(), scene(), { trackId: "v1", startTime: 0 })), id = clips(added.project)[0].id;
    const changed = must(editSceneOfClip(added.project, id, (one) => rebuildStage(one, { words: "yo" }))).project;
    const print = (project: Project) => buildPixelModel(project).entities.get(`clip:${id}`)!.fingerprint;
    expect(print(added.project)).toBe(print({ ...added.project }));
    expect(print(changed)).not.toBe(print(added.project));
  });

  it("cannot be opened, ungrouped, or left as the only timeline", () => {
    const { project, sequenceId, clipId } = must(insertScene(base(), scene(), { trackId: "v1", startTime: 0 }));
    expect([activateSequence(project, sequenceId!), unnestClip(project, clipId!), deleteSequence(project, project.activeSequenceId!)].map((result) => result.ok)).toEqual([false, false, false]);
  });

  it("survives undo, redo, saving and opening; one that no clip shows is let go on opening", async () => {
    const executor = new ActionExecutor(), target = ensureSequences(base()), next = must(insertScene(target, scene(), { trackId: "v1", startTime: 0 })).project;
    expect((await executor.execute({ type: "project/applyEditSnapshot", id: "x", timestamp: 1, params: { snapshot: editSnapshot(next) } }, target)).success).toBe(true);
    await executor.undo(target);
    expect([clips(target).length, target.motionCompositions?.length ?? 0]).toEqual([0, 0]);
    await executor.redo(target);
    expect(words(target, clips(target)[0])).toBe("hi");

    const serializer = new ProjectSerializer({} as never), opened = ensureSequences(serializer.importFromJson(serializer.exportToJson(target)));
    expect(sceneOfClip(opened, clips(opened)[0])!.composition.layers).toEqual(target.motionCompositions![0].layers);
    expect(dropUnusedScenes(opened)).toBe(opened);
    const empty: Project = { ...opened, timeline: { ...opened.timeline, tracks: opened.timeline.tracks.map((track) => ({ ...track, clips: [] })) } }, tidy = dropUnusedScenes(empty);
    expect([listSequences(tidy).length, tidy.motionCompositions!.length]).toEqual([1, 0]);
  });
});
