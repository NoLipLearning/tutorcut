import "../test/install-local-storage-mock";
import { describe, expect, it } from "vitest";
import type { Project } from "@openreel/core/types/project";
import type { Keyframe } from "@openreel/core/types/timeline";
import { DROP_MOVES, dropOf, withDrop } from "./drop-and-bounce";

const transform = (x: number, y: number) => ({ position: { x, y }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1 });
const clip = (id: string, x: number, y: number, over = {}) => ({ id, trackId: "a", mediaId: "m", startTime: 1, duration: 6, transform: transform(x, y), keyframes: [{ id: `kf-entry-opacity-${id}`, property: "opacity", time: 0, value: 0, easing: "linear" }], ...over });
const style = { fontSize: 100, lineHeight: 1.2, textAlign: "center", verticalAlign: "middle", strokeWidth: 0 };
const project = () => ({
  settings: { width: 1920, height: 1080, frameRate: 30 }, mediaLibrary: { items: [{ id: "m", type: "video", metadata: { width: 1920, height: 1080 } }] },
  timeline: { tracks: [{ id: "a", type: "video", locked: false, clips: [clip("video", 0, 0, { transform: { ...transform(0, 0), scale: { x: 0.2, y: 0.2 } } })] }, { id: "b", type: "video", locked: true, clips: [] }] },
  textClips: [clip("title", 0.5, 0.3, { text: "HELLO", style }), clip("left", 0.1, 0.5, { text: "LEFT", style: { ...style, textAlign: "left" } }), clip("locked", 0.5, 0.5, { trackId: "b", text: "NO", style })],
  shapeClips: [clip("ball", 0.7, 0.4, { type: "shape", shapeType: "circle" })],
}) as unknown as Project;
const measure = () => ({ width: 300, lines: 1 });
const ids = new Set(["video", "title", "left", "ball", "locked"]);
const all = (made: Project) => [made.timeline.tracks[0].clips[0], ...made.textClips!, ...made.shapeClips!] as unknown as { id: string; keyframes: Keyframe[] }[];
const last = (one: { keyframes: Keyframe[] }, property: string) => one.keyframes.filter((key) => key.property === property).at(-1)!.value as number;

describe("drop and bounce", () => {
  it.each(DROP_MOVES.filter((move) => move !== "none"))("%s: moves everything that is selected, keeps the fade and can be taken off again", (move) => {
    const before = project(), { project: made, changed } = withDrop(before, ids, move, 40, measure);
    expect(changed).toBe(4);
    for (const one of all(made)) {
      if (one.id === "locked") { expect(one.keyframes).toHaveLength(1); continue; }
      expect(dropOf(one)).toEqual({ move, bounce: 40 });
      expect(one.keyframes.some((key) => key.id.startsWith("kf-entry-"))).toBe(true);
      expect(one.keyframes.every((key) => key.time >= 0 && key.time <= 6 && Number.isFinite(key.value))).toBe(true);
      expect(one.keyframes.length).toBeLessThan(900);
    }
    expect(all(withDrop(made, ids, "none", 40, measure).project)).toEqual(all(before));
    expect(withDrop(withDrop(before, ids, "float", 10, measure).project, ids, move, 40, measure).project).toEqual(made);
  });

  it("lands on the bottom of the picture, whatever counts its position", () => {
    const made = all(withDrop(project(), ids, "drop", 20, measure).project), of = (id: string) => made.find((one) => one.id === id)!;
    // A ball always lies at its half width; the video counts pixels from the middle, 216 high.
    expect(last(of("ball"), "position.y") * 1080).toBeLessThanOrEqual(1080 - 80);
    expect(last(of("video"), "position.y")).toBeLessThan(540 - 100);
    expect(last(of("video"), "position.y")).toBeGreaterThan(0);
    expect(last(of("title"), "position.y") * 1080).toBeGreaterThan(700);
    // The first moment is above the picture.
    for (const one of made) if (one.id !== "locked") { const first = one.keyframes.find((key) => key.property === "position.y")!.value as number; expect(first).toBeLessThan(one.id === "video" ? -540 : 0); }
  });

  it("falls down from exactly where it was", () => {
    const made = all(withDrop(project(), ids, "fall", 20, measure).project), left = made.find((one) => one.id === "left")!;
    const first = Object.fromEntries(["position.x", "position.y", "rotation"].map((property) => [property, left.keyframes.find((key) => key.property === property)!.value as number]));
    expect(first["position.x"]).toBeCloseTo(0.1, 6); expect(first["position.y"]).toBeCloseTo(0.5, 6); expect(first.rotation).toBeCloseTo(0, 6);
    expect(left.keyframes.find((key) => key.property === "position.y")!.time).toBeGreaterThan(0.4);
  });
});
