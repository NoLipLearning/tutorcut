import "../test/install-local-storage-mock";
import { describe, expect, it } from "vitest";
import { effectInstanceKeyframeProperty } from "@openreel/core/video/effect-instance-keyframes";
import type { Project } from "@openreel/core/types/project";
import { limbOf, limbPoints, withLimbPoint, type LimbClip } from "./limb-points";

const clip = (keyframes: unknown[] = []) => ({ id: "c", startTime: 2, duration: 4, keyframes, effects: [{ id: "e", type: "look-limb", enabled: true, params: { handX: 70 } }] });
const project = (one: object, where: "clips" | "stickerClips") => ({ timeline: { tracks: [{ id: "t", clips: where === "clips" ? [one] : [] }] }, ...(where === "stickerClips" ? { stickerClips: [one] } : {}) }) as unknown as Project;
const read = (made: Project, where: string) => (where === "clips" ? made.timeline.tracks[0].clips[0] : made.stickerClips![0]) as unknown as LimbClip;

describe("limb points", () => {
  it.each(["clips", "stickerClips"] as const)("moves a point of a clip in %s and leaves the others", (where) => {
    const made = read(withLimbPoint(project(clip(), where), "c", "e", "hand", { x: 31.26, y: 120 }, 3)!, where), points = limbPoints(made, limbOf(made)!, 3);
    expect(points.hand).toEqual({ x: 31.3, y: 100 });
    expect(points.rest).toEqual({ x: 80, y: 50 });
    expect(made.keyframes).toEqual([]);
  });
  it("sets a key at the playhead when the hand already has keys", () => {
    const first = clip([{ id: "k", time: 0, property: effectInstanceKeyframeProperty("e", "handX"), value: 20, easing: "linear" }]);
    const made = read(withLimbPoint(project(first, "clips"), "c", "e", "hand", { x: 60, y: 10 }, 4, () => "new")!, "clips");
    expect(limbPoints(made, limbOf(made)!, 2).hand.x).toBe(20);
    expect(limbPoints(made, limbOf(made)!, 3).hand).toEqual({ x: 40, y: 10 });
    expect(limbPoints(made, limbOf(made)!, 4).hand.x).toBe(60);
  });
  it("says so when the effect is gone", () => expect(withLimbPoint(project(clip(), "clips"), "c", "other", "hand", { x: 1, y: 1 }, 3)).toBeNull());
});
