import "../test/install-local-storage-mock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSpeedEngine, planReplaceMedia, type Clip, type MediaItem, type Project } from "@openreel/core";
import { useProjectStore } from "../stores/project-store";
import { useTimelineStore } from "../stores/timeline-store";
import { useUIStore } from "../stores/ui-store";
import { createEmptyProject } from "../stores/project/project-helpers";
import { copyProperties, extendFrameAtPlayhead, pasteProperties, stitchClips, toggleTrackMagnetic } from "./clip-commands";
import { editTimelineSelection, trimLinkedTimelineClips } from "./linked-timeline-edit";
import { watchMagneticTracks } from "./magnetic-tracks";

const media = (id: string, duration: number): MediaItem => ({
  id, name: `${id}.mp4`, type: "video", fileHandle: null, blob: new Blob(["video"]), thumbnailUrl: null, waveformData: null,
  metadata: { duration, width: 640, height: 360, frameRate: 30, sampleRate: 48000, channels: 2, codec: "h264", fileSize: 5 },
}) as unknown as MediaItem;
const clip = (id: string, startTime: number, duration: number, extra: Partial<Clip> = {}): Clip => ({
  id, trackId: "main", mediaId: "long", startTime, duration, inPoint: 5, outPoint: 5 + duration, volume: 1, effects: [], audioEffects: [], keyframes: [],
  transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, anchor: { x: 0.5, y: 0.5 }, opacity: 1, rotation: 0 }, ...extra,
});
const track = (id: string, clips: Clip[], extra: object = {}) =>
  ({ id, name: id, type: "video", mode: "standard", clips, transitions: [], locked: false, hidden: false, muted: false, solo: false, ...extra }) as Project["timeline"]["tracks"][number];
const store = () => useProjectStore.getState();
const main = () => [...store().project.timeline.tracks.find((t) => t.id === "main")!.clips].sort((a, b) => a.startTime - b.startTime);
const layout = () => main().map((c) => [c.id, +c.startTime.toFixed(3), +c.duration.toFixed(3)]);
const setVolume = (clipId: string, volume: number) =>
  store().executeAction({ type: "audio/setVolume", id: crypto.randomUUID(), timestamp: Date.now(), params: { clipId, volume } });
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const open = (clips: Clip[], extra: object = {}) =>
  store().loadProject({
    ...createEmptyProject("Timeline"),
    mediaLibrary: { items: [media("long", 60), media("short", 2)] },
    timeline: { duration: 60, subtitles: [], markers: [], tracks: [track("main", clips, extra), track("top", [])] },
  } as unknown as Project);

let stop = () => {};
beforeEach(() => { stop = watchMagneticTracks(); });
afterEach(() => stop());

describe("magnetic track", () => {
  it("closes the gaps when switched on, and again after a delete, each as one undo step", async () => {
    open([clip("a", 1, 2), clip("b", 5, 3), clip("c", 10, 1)]);
    await toggleTrackMagnetic("main");
    expect(layout()).toEqual([["a", 0, 2], ["b", 2, 3], ["c", 5, 1]]);
    await store().undo();
    expect(layout()).toEqual([["a", 1, 2], ["b", 5, 3], ["c", 10, 1]]);
    expect(store().project.timeline.tracks[0].magnetic).toBeFalsy();
    await store().redo();
    expect(layout()).toEqual([["a", 0, 2], ["b", 2, 3], ["c", 5, 1]]);
    await editTimelineSelection(["b"], "delete");
    await settled();
    expect(layout()).toEqual([["a", 0, 2], ["c", 2, 1]]);
    await store().undo();
    await settled();
    expect(layout()).toEqual([["a", 0, 2], ["b", 2, 3], ["c", 5, 1]]);
    expect(store().canRedo()).toBe(true);
  });

  it("makes room for media dropped between two clips", async () => {
    open([clip("a", 0, 4), clip("b", 4, 4)], { magnetic: true });
    expect((await store().placeMediaClip("short", "main", 3.5)).success).toBe(true);
    await settled();
    expect(main().map((c) => c.mediaId)).toEqual(["long", "short", "long"]);
    expect(main().map((c) => c.startTime)).toEqual([0, 4, 6]);
    await store().undo();
    expect(layout()).toEqual([["a", 0, 4], ["b", 4, 4]]);
  });
});

describe("clip commands", () => {
  it("holds the frame at the playhead, and a later trim takes the held part first", async () => {
    open([clip("a", 0, 4), clip("b", 4, 4)]);
    useUIStore.getState().select({ type: "clip", id: "a" });
    useTimelineStore.getState().seekTo(4);
    extendFrameAtPlayhead("a");
    expect(main()[0]).toMatchObject({ duration: 5, holdTail: 1, outPoint: 9 });
    expect(main()[1].startTime).toBe(5);
    await trimLinkedTimelineClips("a", "right", 4.5);
    expect(main()[0]).toMatchObject({ duration: 4.5, outPoint: 9 });
    expect(main()[0].holdTail).toBeCloseTo(0.5);
    await trimLinkedTimelineClips("a", "right", 3);
    expect(main()[0]).toMatchObject({ duration: 3, outPoint: 8 });
    expect(main()[0].holdTail).toBeUndefined();
  });

  it("stitches a cut clip and copies properties", async () => {
    open([clip("a", 0, 8), clip("b", 10, 3)]);
    await editTimelineSelection(["a"], "split", 3);
    const pieces = main().slice(0, 2).map((c) => c.id);
    useUIStore.getState().selectMultiple(pieces.map((id) => ({ type: "clip" as const, id })));
    stitchClips();
    expect(main()[0]).toMatchObject({ startTime: 0, duration: 8, inPoint: 5, outPoint: 13 });
    expect(main()).toHaveLength(2);
    expect((await setVolume("a", 0.25)).success).toBe(true);
    copyProperties("a");
    useUIStore.getState().select({ type: "clip", id: "b" });
    pasteProperties();
    expect(main()[1].volume).toBe(0.25);
  });

  it("replaces a clip's media, holding the last frame when the new media is short", () => {
    open([clip("a", 2, 5, { volume: 0.5, speed: 1 })]);
    const result = store().commitTimelineToolEdit(planReplaceMedia(store().getFullProject(), "a", store().getMediaItem("short")!));
    expect(result.success).toBe(true);
    expect(main()[0]).toMatchObject({ id: "a", mediaId: "short", startTime: 2, duration: 5, inPoint: 0, outPoint: 2, holdTail: 3, volume: 0.5 });
  });
});

it("a speed ramp still plays after a project is opened again", async () => {
  open([clip("ramp", 0, 4, { speedKeyframes: [{ id: "k", time: 0, speed: 2, easing: "linear" }], pitchCorrection: false })]);
  await settled();
  expect(getSpeedEngine().getSpeedKeyframes("ramp")).toHaveLength(1);
  expect(getSpeedEngine().isPitchCorrectionEnabled("ramp")).toBe(false);
});

it.each([7, 11, 23, 42, 99])("100 mixed edits undo to the start and redo to the end (%i)", async (start) => {
  open(Array.from({ length: 12 }, (_, i) => clip(`c${i}`, i * 4, 4, { inPoint: i, outPoint: i + 4 })), { magnetic: true });
  await settled();
  // The same "random" numbers every run.
  let seed = start;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // When it was saved and which version can read it. Sync lock is on unless it says otherwise.
  const NOT_CONTENT = new Set(["modifiedAt", "blob", "capabilities", "minimumReaderVersion"]);
  // A list that is missing and one that is empty mean the same, and so do two orders of the same fields or clips.
  const plain = (value: unknown): unknown =>
    Array.isArray(value) ? value.map(plain).sort((a, b) => String((a as Clip)?.id).localeCompare(String((b as Clip)?.id)))
      : value && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).filter(([key, item]) => !NOT_CONTENT.has(key) && !(key === "syncLock" && item === true) && item !== undefined && !(Array.isArray(item) && !item.length)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, plain(item)]))
        : value;
  const snapshot = () => JSON.stringify(plain(store().getFullProject()));
  const states = [snapshot()];
  const kinds: Record<string, number> = {};
  for (let tries = 0; states.length <= 100 && tries < 600; tries++) {
    const all = main();
    const pick = all[Math.floor(random() * all.length)];
    const middle = pick.startTime + pick.duration * (0.2 + random() * 0.6);
    const edits: Array<[string, () => unknown]> = [
      ["split", () => editTimelineSelection([pick.id], "split", middle)],
      ["delete", () => (all.length > 6 ? editTimelineSelection([pick.id], "delete") : null)],
      ["ripple", () => (all.length > 6 ? editTimelineSelection([pick.id], "ripple") : null)],
      ["duplicate", () => editTimelineSelection([pick.id], "duplicate")],
      ["trim", () => trimLinkedTimelineClips(pick.id, random() > 0.5 ? "left" : "right", middle)],
      ["hold", () => { useTimelineStore.getState().seekTo(middle); extendFrameAtPlayhead(pick.id); }],
      ["volume", () => setVolume(pick.id, 0.1 + tries / 1000)],
      ["magnet", () => toggleTrackMagnetic("main")],
      ["lock", () => store().setTrackSyncLock("top", store().project.timeline.tracks.find((t) => t.id === "top")!.syncLock === false)],
      ["media", () => store().placeMediaClip("short", "main", middle)],
      ["paste", () => { copyProperties(all[0].id); useUIStore.getState().select({ type: "clip", id: pick.id }); pasteProperties(pick.id); }],
      ["stitch", () => { useUIStore.getState().selectMultiple(all.slice(0, 3).map(({ id }) => ({ type: "clip" as const, id }))); stitchClips(); }],
    ];
    const [name, edit] = edits[Math.floor(random() * edits.length)];
    await edit();
    await settled();
    const next = snapshot();
    if (next === states[states.length - 1]) continue;
    kinds[name] = (kinds[name] ?? 0) + 1;
    states.push(next);
  }
  expect(states).toHaveLength(101);
  expect(Object.keys(kinds).length).toBeGreaterThan(9);
  for (let i = 99; i >= 0; i--) {
    await store().undo();
    await settled();
    expect(snapshot() === states[i], `undo to step ${i}`).toBe(true);
  }
  for (let i = 1; i <= 100; i++) {
    await store().redo();
    await settled();
    expect(snapshot() === states[i], `redo to step ${i}`).toBe(true);
  }
}, 60_000);
