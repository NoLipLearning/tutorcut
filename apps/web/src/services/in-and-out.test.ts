import "../test/install-local-storage-mock";
import { describe, expect, it } from "vitest";
import type { Project } from "@openreel/core/types/project";
import { isExitKey } from "@openreel/core/editing/one-click-keys";
import { IN_AND_OUT, inAndOutOf, withInAndOut, type InAndOut } from "./in-and-out";

const clip = (id: string, trackId: string, over = {}) => ({ id, trackId, mediaId: "m", startTime: 1, duration: 6, transform: { position: { x: 0.5, y: 0.5 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 0.8 }, keyframes: [{ id: "hand", property: "rotation", time: 1, value: 3, easing: "linear" }], ...over });
const project = () => ({
  settings: { width: 1920, height: 1080 }, mediaLibrary: { items: [{ id: "m", type: "video" }] },
  timeline: { tracks: [{ id: "a", type: "video", locked: false, clips: [clip("v", "a")] }, { id: "b", type: "video", locked: true, clips: [] }] },
  textClips: [clip("t", "a", { animation: { preset: "typewriter" } }), clip("locked", "b")], shapeClips: [clip("short", "a", { duration: 0.6 })],
}) as unknown as Project;
type Any = Parameters<typeof inAndOutOf>[0];

describe("in and out", () => {
  it.each(Object.keys(IN_AND_OUT) as InAndOut[])("%s is recognized again on every kind of clip, and choosing it twice changes nothing", (look) => {
    const ids = new Set(["v", "t", "short"]), once = withInAndOut(project(), ids, look), twice = withInAndOut(once.project, ids, look);
    expect(once.changed).toBe(3);
    for (const { project: made } of [once, twice]) {
      for (const one of [made.timeline.tracks[0].clips[0], made.textClips![0], made.shapeClips![0]] as unknown as Any[]) expect(inAndOutOf(one)).toBe(look);
    }
    expect(twice.project.shapeClips![0].keyframes).toHaveLength(once.project.shapeClips![0].keyframes!.length);
  });

  it("keeps keys set by hand and ends where the clip rests", () => {
    const made = withInAndOut(project(), new Set(["v"]), "fade").project.timeline.tracks[0].clips[0];
    expect(made.keyframes.filter((key) => key.id === "hand")).toHaveLength(1);
    const fades = made.keyframes.filter((key) => key.property === "opacity").sort((a, b) => a.time - b.time);
    expect(fades.map((key) => [key.time, key.value])).toEqual([[0, 0], [0.5, 0.8], [5.5, 0.8], [6, 0]]);
  });

  it("leaves a moment of rest on a short clip", () => {
    const keys = withInAndOut(project(), new Set(["short"]), "fade").project.shapeClips![0].keyframes!;
    expect(Math.min(...keys.filter(isExitKey).map((key) => key.time))).toBeCloseTo(0.4);
  });

  it("skips locked tracks", () => {
    const before = project(), { project: made, changed } = withInAndOut(before, new Set(["locked"]), "fade");
    expect(changed).toBe(0);
    expect(made.textClips).toEqual(before.textClips);
  });
});
