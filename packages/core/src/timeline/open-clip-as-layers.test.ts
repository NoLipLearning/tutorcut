import { describe, expect, it } from "vitest";
import { rebuildStage, createStageComposition, stageOf } from "../motion/motion-stage";
import type { MotionVideoLayer } from "../motion/types";
import type { Clip, Project, Track } from "../types";
import { openClipAsLayers } from "./sequences";

const clip = (more: Partial<Clip> = {}): Clip => ({
  id: "a", mediaId: "m", trackId: "v1", startTime: 3, duration: 4, inPoint: 2, outPoint: 6, effects: [], audioEffects: [], volume: 0.5, keyframes: [],
  transform: { position: { x: 0.1, y: 0 }, scale: { x: 1, y: 1 }, anchor: { x: 0.5, y: 0.5 }, rotation: 0, opacity: 1 }, ...more,
});
const track = (id: string, type: Track["type"], clips: Clip[], more: Partial<Track> = {}): Track => ({ id, type, name: id, mode: "standard", clips, transitions: [], locked: false, hidden: false, muted: false, solo: false, ...more });
const project = (one: Clip, more: { type?: string; metadata?: object; tracks?: Track[]; locked?: boolean } = {}): Project => ({
  id: "p", name: "P", createdAt: 1, modifiedAt: 1, settings: { width: 1920, height: 1080, frameRate: 30, sampleRate: 48000, channels: 2 },
  mediaLibrary: { items: [{ id: "m", name: "talk.mp4", type: more.type ?? "video", blob: null, fileHandle: null, thumbnailUrl: null, waveformData: null, isPlaceholder: false, metadata: { duration: 10, width: 1280, height: 720, frameRate: 30, codec: "", sampleRate: 48000, channels: 2, fileSize: 1, ...more.metadata } }] } as unknown as Project["mediaLibrary"],
  timeline: { tracks: [track("v1", "video", [one], { locked: more.locked ?? false }), ...(more.tracks ?? [track("a1", "audio", [])])], subtitles: [], duration: 7, markers: [] },
});
const open = (input: Project) => {
  const result = openClipAsLayers(input, "a");
  if (!result.ok) throw new Error(result.message);
  const clips = result.project.timeline.tracks.flatMap((one) => one.clips), sequence = result.project.sequences!.find((one) => one.id === result.sequenceId)!;
  const composition = result.project.motionCompositions!.find((one) => one.id === sequence.compositionId)!;
  return { project: result.project, nest: clips.find((one) => one.id === "a")!, sound: clips.find((one) => one.id !== "a"), composition, layer: composition.layers[0] as MotionVideoLayer };
};

describe("openClipAsLayers", () => {
  it("keeps the clip where it is and starts the footage at its trim", () => {
    const { nest, composition, layer, project: next } = open(project(clip()));
    expect([nest.startTime, nest.duration, nest.inPoint, nest.outPoint]).toEqual([3, 4, 0, 4]);
    expect(nest.mediaId).toMatch(/^compound:/);
    expect(nest.transform.position.x).toBe(0.1);
    expect([composition.width, composition.height, composition.duration]).toEqual([1920, 1080, 4]);
    expect(composition.backgroundColor).toBe("transparent");
    expect([layer.type, layer.trimStart, layer.transform.scale.x]).toEqual(["video", 2, 1.5]);
    expect(next.nestedInstances).toHaveLength(1);
  });

  it("moves the sound to a free audio track, in step and at the same volume", () => {
    const { sound, nest, project: next } = open(project(clip()));
    expect(sound).toMatchObject({ mediaId: "m", trackId: "a1", startTime: 3, duration: 4, inPoint: 2, outPoint: 6, volume: 0.5 });
    expect(nest.volume).toBe(1);
    expect(next.timeline.tracks).toHaveLength(2);
  });

  it("adds an audio track when the others are busy or locked", () => {
    const busy = track("a1", "audio", [clip({ id: "music", trackId: "a1", startTime: 0, duration: 20 })]), locked = track("a2", "audio", [], { locked: true });
    const next = open(project(clip(), { tracks: [busy, locked] })).project;
    expect(next.timeline.tracks).toHaveLength(4);
    expect(next.timeline.tracks[3].clips[0]).toMatchObject({ mediaId: "m", startTime: 3 });
  });

  it("adds no sound for a silent clip or a picture", () => {
    expect(open(project(clip({ volume: 0 }))).sound).toBeUndefined();
    expect(open(project(clip(), { metadata: { hasAudio: false } })).sound).toBeUndefined();
    const picture = open(project(clip({ inPoint: 0, outPoint: 4 }), { type: "image" }));
    expect(picture.sound).toBeUndefined();
    expect([picture.layer.type, picture.composition.duration, picture.nest.outPoint]).toEqual(["image", 4, 4]);
  });

  it("keeps speed, reverse and effects on the clip itself", () => {
    const { nest, composition } = open(project(clip({ speed: 2, reversed: true, duration: 2, effects: [{ id: "e", type: "blur", params: {}, enabled: true }] })));
    expect([nest.speed, nest.reversed, nest.duration, nest.outPoint - nest.inPoint, composition.duration]).toEqual([2, true, 2, 4, 4]);
    expect(nest.effects).toHaveLength(1);
  });

  it("takes the whole file when speed changes along the clip", () => {
    const { nest, composition, layer } = open(project(clip({ speedKeyframes: [{ id: "s", time: 0, speed: 1 }] as unknown as Clip["speedKeyframes"] })));
    expect([composition.duration, layer.trimStart, nest.inPoint, nest.outPoint]).toEqual([10, 0, 2, 6]);
  });

  it("explains what stands in the way", () => {
    const why = (input: Project) => { const result = openClipAsLayers(input, "a"); return result.ok ? "" : result.message; };
    expect(why(project(clip(), { locked: true }))).toMatch(/Unlock/);
    expect(why(project(clip({ stabilization: { enabled: true } as Clip["stabilization"] })))).toMatch(/Stabilize/);
    expect(why(project(clip(), { type: "audio" }))).toMatch(/Only video and picture/);
    expect(why(project(clip(), { metadata: { width: 0 } }))).toMatch(/loading/);
  });
});

describe("a scene changed by hand", () => {
  it("keeps the layers and pictures that were added to it", () => {
    const asset = { id: "logo", name: "logo", type: "image" as const, src: "logo.png" };
    const scene = createStageComposition("disco-title", { cast: [], pictures: [], words: "HI", seed: 1, duration: 4, width: 1920, height: 1080, frameRate: 30 } as Parameters<typeof createStageComposition>[1]);
    const extra = { ...scene.layers[0], id: "extra", type: "image", assetId: "logo", stage: undefined } as unknown as (typeof scene.layers)[number];
    const next = rebuildStage({ ...scene, assets: [...scene.assets, asset as (typeof scene.assets)[number]], layers: [...scene.layers, extra] }, { words: "BYE" });
    expect(next.layers).toHaveLength(2);
    expect(next.assets.map((one) => one.id)).toContain("logo");
    expect(stageOf(next)?.recipe?.words).toBe("BYE");
  });
});
