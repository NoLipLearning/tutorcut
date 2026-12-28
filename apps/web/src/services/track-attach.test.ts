import "../test/install-local-storage-mock";
import { beforeEach, describe, expect, it } from "vitest";
import { GraphicsEngine, TitleEngine, keyframeEngine, type Clip, type TrackingData } from "@openreel/core";
import { effectInstanceKeyframeProperty } from "@openreel/core/video/effect-instance-keyframes";
import { useEngineStore } from "../stores/engine-store";
import { useProjectStore } from "../stores/project-store";
import { useTimelineStore } from "../stores/timeline-store";
import { useUIStore } from "../stores/ui-store";
import { getMotionTrackingTarget, persistMotionTrackingAnalysis, trackOf } from "./motion-tracking-edit";
import { motionTrackingSourceSignature } from "./motion-tracking-source";
import { persistPlanarTrackAnalysis } from "./planar-track-edit";
import { projectTrackedPoint } from "./tracked-point";
import { changeFollower, coverSurface, followWithEffect, followWithItem, followWithMedia, followWithShape, followWithText, followWithTheCamera, readFollowers, stopFollowing, trackedBox } from "./track-attach";

const state = () => useProjectStore.getState();
const plain = { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, opacity: 1, anchor: { x: 0.5, y: 0.5 } };
const metadata = { width: 200, height: 100, duration: 10, frameRate: 10, codec: "h264", sampleRate: 0, channels: 0, fileSize: 1 };
/** Ten frames a second for two seconds, from (40, 50) to (140, 50), growing to twice the size. */
const path = (end = 140): TrackingData => ({
  trackId: "path", clipId: "source", frameRate: 10, region: { x: 30, y: 40, width: 20, height: 20 }, confidence: Array(21).fill(1), lostFrames: [],
  keyframes: Array.from({ length: 21 }, (_, frame) => ({ frame, position: { x: 40 + ((end - 40) * frame) / 20, y: 50 }, scale: 1 + frame / 20, rotation: 0 })),
});
const source = (): Clip => state().getClip("source")!;
const at = (id: string, property: string, time: number) => Number(keyframeEngine.getValueAtTime(keyframeEngine.getKeyframesForProperty(getMotionTrackingTarget(state().getFullProject(), id)!.clip.keyframes, property), time).value);
const undoSteps = () => state().actionHistory.getUndoStackSize();
async function track(data = path()) {
  const project = state().project;
  await persistMotionTrackingAnalysis(project.id, { version: 1, signature: motionTrackingSourceSignature(project, source(), project.mediaLibrary.items[0]), data });
}
/** Where the tracked thing is on the canvas. */
const seen = (time: number, data = path()) => { const { clip, media } = trackOf(state().project, "source")!; return projectTrackedPoint(state().project, clip, media, data.keyframes[Math.round(time * 10)].position, time); };

beforeEach(async () => {
  useEngineStore.setState({ titleEngine: new TitleEngine(), graphicsEngine: new GraphicsEngine() });
  state().createNewProject("Followers");
  const project = state().project, track0 = project.timeline.tracks.find((one) => one.type === "video")!;
  const clip = { id: "source", mediaId: "video", trackId: track0.id, startTime: 1, duration: 2, inPoint: 0, outPoint: 2, volume: 1, effects: [], audioEffects: [], keyframes: [], transform: plain } as unknown as Clip;
  const item = (id: string, type: string) => ({ id, name: id, type, metadata, blob: null, fileHandle: null, thumbnailUrl: null, waveformData: null });
  state().loadProject({
    ...project, settings: { ...project.settings, width: 200, height: 100, frameRate: 10 }, mediaLibrary: { items: [item("video", "video"), item("photo", "image")] } as never,
    timeline: { ...project.timeline, duration: 3, tracks: project.timeline.tracks.map((one) => (one.id === track0.id ? { ...one, clips: [clip] } : one)) },
  });
  useUIStore.setState({ effectApplicationClipId: null, exportState: { isExporting: false, progress: 0, phase: "" } });
  useTimelineStore.setState({ playbackLockedReason: null, playbackState: "paused" });
  await track();
  state().actionHistory.clear();
});

describe("things that follow a track", () => {
  it("measures the tracked box on the canvas", () => {
    const tracked = trackOf(state().project, "source")!;
    expect(trackedBox(state().project, tracked, 1)).toMatchObject({ x: 40, y: 50, width: 20, height: 20 });
    expect(trackedBox(state().project, tracked, 3)).toMatchObject({ x: 140, y: 50, width: 40, height: 40 });
  });

  it("adds text above the thing in one undo step and keeps the distance", async () => {
    const id = await followWithText("source", "Look", 1);
    expect(undoSteps()).toBe(1);
    const text = state().project.textClips!.find((one) => one.id === id)!;
    expect(text).toMatchObject({ text: "Look", startTime: 1, duration: 2 });
    expect(text.trackId).not.toBe(source().trackId);
    expect([at(id, "position.x", 0), at(id, "position.x", 1), at(id, "position.x", 2)].map((x) => Math.round(x * 200))).toEqual([40, 90, 140]);
    expect(at(id, "position.y", 0)).toBeLessThan(0.4);
    expect(at(id, "position.y", 0)).toBeCloseTo(at(id, "position.y", 2));
    await state().undo();
    expect(state().project.textClips ?? []).toHaveLength(0);
  });

  it("points an arrow at it, or frames it", async () => {
    const arrow = await followWithShape("source", "arrow", 1), ring = await followWithShape("source", "circle", 1);
    const shapes = state().project.shapeClips!;
    expect(shapes.find((one) => one.id === arrow)!.transform.rotation).toBe(90);
    expect(shapes.find((one) => one.id === ring)!.extent).toEqual({ width: (24 * 1080) / 100, height: (24 * 1080) / 100 });
    expect(at(ring, "scale.x", 2) / at(ring, "scale.x", 0)).toBeCloseTo(2, 1);
    expect(shapes.find((one) => one.id === arrow)!.trackId).not.toBe(shapes.find((one) => one.id === ring)!.trackId);
    expect(undoSteps()).toBe(2);
  });

  it("covers it with a picture that grows along", async () => {
    const id = await followWithMedia("source", "photo"), clip = state().getClip(id)!;
    expect(clip).toMatchObject({ mediaId: "photo", startTime: 1, duration: 2 });
    // A 200 by 100 picture inside a box of 20 by 20.
    expect(at(id, "scale.x", 0)).toBeCloseTo(0.22, 2);
    expect(at(id, "scale.x", 2)).toBeCloseTo(0.44, 2);
    await expect(followWithMedia("source", "missing")).rejects.toThrow("Choose a picture");
  });

  it("lets something that is there already follow from its place", async () => {
    const title = state().createTextClip(source().trackId, 1, "Name", 2)!;
    state().actionHistory.clear();
    await followWithItem("source", title.id, 2);
    expect(at(title.id, "position.x", 1)).toBeCloseTo(0.5, 2);
    expect(at(title.id, "position.x", 2)).toBeCloseTo(0.75, 5);
    await changeFollower("source", title.id, { offset: { x: 0, y: 0 } });
    expect(at(title.id, "position.x", 1) * 200).toBeCloseTo(90, 0);
    expect(undoSteps()).toBe(2);
  });

  it("hides it with a spot inside the clip, and lets go again", async () => {
    const id = await followWithEffect("source", "spot-hide"), spot = (param: string, time: number) => at("source", effectInstanceKeyframeProperty(id, param), time);
    expect([spot("centerX", 0), spot("centerX", 2), spot("centerY", 1)]).toEqual([20, 70, 50]);
    expect([spot("width", 0), spot("width", 2)].map((share) => Math.round(share * 10) / 10)).toEqual([11.5, 23]);
    expect(readFollowers("source").spots.map((effect) => effect.id)).toEqual([id]);
    await stopFollowing("source", { spot: id });
    expect(source()).toMatchObject({ effects: [], keyframes: [] });
  });

  it("moves the camera so the thing stays in the middle, without empty borders", async () => {
    await followWithTheCamera("source", { zoom: 2, smoothing: 0 });
    for (const time of [1, 1.5]) expect(seen(time)).toMatchObject({ x: expect.closeTo(100, 0), y: expect.closeTo(50, 0) });
    // Zoomed to twice the size the picture reaches 100 past each side at most.
    for (let time = 0; time <= 2; time += 0.1) expect(Math.abs(at("source", "position.x", time))).toBeLessThanOrEqual(100 * at("source", "scale.x", time) - 100 + 0.01);
    await stopFollowing("source", { camera: true });
    expect(source().keyframes).toEqual([]);
    await state().undo(); await state().undo();
    expect(source().keyframes).toEqual([]);
  });

  it("keeps things as far from the thing as they look, also when the camera moves in", async () => {
    const text = await followWithText("source", "Look", 2), distance = () => 50 - at(text, "position.y", 1) * 100, before = distance();
    await followWithTheCamera("source", { zoom: 2, smoothing: 0 });
    expect(distance()).toBeCloseTo(before * 2, 1);
    const second = await followWithText("source", "Again", 2);
    await stopFollowing("source", { camera: true });
    expect(distance()).toBeCloseTo(before, 1);
    expect(at(second, "position.y", 1)).toBeGreaterThan(-0.5);
  });

  it("keeps the camera's own keys for later", async () => {
    const zoomed = { id: "mine", property: "scale.x", time: 0, value: 1.4, easing: "linear" as const }, project = state().project;
    useProjectStore.setState({ project: { ...project, timeline: { ...project.timeline, tracks: project.timeline.tracks.map((one) => ({ ...one, clips: one.clips.map((clip) => ({ ...clip, keyframes: [zoomed] })) })) } } });
    await followWithTheCamera("source", { zoom: 1.5, smoothing: 50 });
    await followWithTheCamera("source", { zoom: 3, smoothing: 50 });
    expect(source().keyframes).not.toContainEqual(zoomed);
    await stopFollowing("source", { camera: true });
    expect(source().keyframes).toEqual([zoomed]);
  });

  it("moves everything again when the track is repaired, the camera included", async () => {
    const effect = await followWithEffect("source", "spot-light"), text = await followWithText("source", "Look", 1);
    await followWithTheCamera("source", { zoom: 2, smoothing: 0 });
    const onThing = (data?: TrackingData) => { for (const time of [0, 1, 2]) expect(at(text, "position.x", time) * 200 - seen(time, data).x).toBeCloseTo(0, -1); };
    onThing();
    state().actionHistory.clear();
    await track(path(80));
    expect(undoSteps()).toBe(1);
    onThing(path(80));
    expect(at("source", effectInstanceKeyframeProperty(effect, "centerX"), 2)).toBe(40);
    expect(readFollowers("source")).toMatchObject({ camera: { zoom: 2 }, items: [{ id: text }] });
  });

  it("covers a tracked screen corner to corner, and follows when the screen is tracked again", async () => {
    const project = state().project, corners = (shift: number) => [20 + shift, 10, 120 + shift, 20, 120 + shift, 80, 20 + shift, 70];
    const surface = (end: number) => persistPlanarTrackAnalysis(project.id, {
      version: 1, signature: motionTrackingSourceSignature(state().project, source(), state().project.mediaLibrary.items[0]),
      data: { version: 1, trackId: "screen", clipId: "source", frameRate: 10, anchorFrame: 0, anchorCorners: corners(0), keyframes: Array.from({ length: 21 }, (_, frame) => ({ frame, corners: corners((end * frame) / 20) })), confidence: Array(21).fill(1), lostFrames: [], manualFrames: [] },
    });
    await expect(coverSurface("source", "photo")).rejects.toThrow(/Track a screen/);
    await surface(40);
    state().actionHistory.clear();
    const id = await coverSurface("source", "photo"), cover = () => state().getClip(id)!, pinned = (param: string, time: number) => at(id, effectInstanceKeyframeProperty(cover().effects[0].id, param), time);
    expect(undoSteps()).toBe(1);
    expect(cover()).toMatchObject({ startTime: 1, duration: 2, transform: { fitMode: "stretch" }, effects: [{ type: "corner-pin" }] });
    const params = Object.keys(cover().effects[0].params);
    const before = params.map((param) => pinned(param, 2));
    await surface(20);
    expect(params.map((param) => pinned(param, 0))).not.toEqual(before);
    expect(params.map((param) => pinned(param, 2))).not.toEqual(before);
    await state().undo(); await state().undo();
    expect(state().getClip(id)).toBeUndefined();
  });
});
