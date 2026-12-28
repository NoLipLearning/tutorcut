import { describe, expect, it } from "vitest";
import type { Project } from "@openreel/core/types/project";
import { itemAtPoint } from "./item-at-point";

const transform = (x: number, y: number, extra = {}) => ({ position: { x, y }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1, ...extra });
const track = (id: string, clips: unknown[] = [], extra = {}) => ({ id, name: id, type: "video", clips, hidden: false, locked: false, ...extra });
const time = { startTime: 0, duration: 5, keyframes: [] };
const video = { id: "v", trackId: "low", mediaId: "m", ...time, transform: transform(0, 0) };
const box = { id: "s", trackId: "mid", type: "shape", shapeType: "rectangle", extent: { width: 200, height: 100 }, style: {}, ...time, transform: transform(0.5, 0.5) };
const title = { id: "t", trackId: "top", text: "Hello", style: { fontSize: 100, lineHeight: 1, textAlign: "center", verticalAlign: "middle", backgroundColor: "transparent", strokeWidth: 0 }, ...time, transform: transform(0.5, 0.5) };
const project = (over: Record<string, unknown> = {}, tracks = [track("top"), track("mid"), track("low", [video])]) => ({
  settings: { width: 1920, height: 1080 }, mediaLibrary: { items: [{ id: "m", type: "video", metadata: { width: 1920, height: 1080 } }] },
  timeline: { tracks }, textClips: [title], shapeClips: [box], ...over,
}) as unknown as Project;
const pick = (of: Project, x: number, y: number, at = 1) => itemAtPoint(of, at, { x, y }, () => ({ width: 100, lines: 1 }), { width: 1920, height: 1080, par: 1 })?.id ?? null;

describe("what is under the pointer", () => {
  it("is whatever lies on top there", () => {
    expect(pick(project(), 960, 540)).toBe("t");
    expect(pick(project(), 1040, 540)).toBe("s");
    expect(pick(project(), 100, 100)).toBe("v");
    expect(pick(project(), 960, 540, 6)).toBeNull();
  });

  it("follows turning and movement", () => {
    const turned = { ...box, transform: transform(0.5, 0.5, { rotation: 90 }) };
    expect(pick(project({ textClips: [], shapeClips: [turned] }), 960, 630)).toBe("s");
    expect(pick(project({ textClips: [], shapeClips: [turned] }), 1040, 540)).toBe("v");
    const moving = { ...box, keyframes: [{ id: "a", property: "position.x", time: 0, value: 0.1, easing: "linear" }, { id: "b", property: "position.x", time: 5, value: 0.1, easing: "linear" }] };
    expect(pick(project({ textClips: [], shapeClips: [moving] }), 192, 540)).toBe("s");
  });

  it("does not reach through a locked track, and leaves hidden ones and captions alone", () => {
    expect(pick(project({}, [track("top", [], { locked: true }), track("mid"), track("low", [video])]), 960, 540)).toBeNull();
    expect(pick(project({}, [track("top", [], { hidden: true }), track("mid"), track("low", [video])]), 960, 540)).toBe("s");
    expect(pick(project({}, [track("top", [], { role: "captions" }), track("mid"), track("low", [video])]), 960, 540)).toBeNull();
  });
});
