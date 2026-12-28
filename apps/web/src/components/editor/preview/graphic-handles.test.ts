import { describe, expect, it } from "vitest";
import { graphicBetween, graphicEnds, resizedGraphic, type GraphicBox } from "./graphic-handles";

const frame = { width: 1920, height: 1080 };
const box: GraphicBox = { position: { x: 0.5, y: 0.5 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, base: { width: 400, height: 200 } };
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => { expect(a.x).toBeCloseTo(b.x, 6); expect(a.y).toBeCloseTo(b.y, 6); };

describe("dragging the handles of a graphic", () => {
  it("lets the dragged side follow the pointer and keeps the side across in place", () => {
    const wider = resizedGraphic(box, "e", { x: 100, y: 40 }, frame, false);
    near(wider.scale, { x: 1.25, y: 1 });
    near(wider.position, { x: 0.5 + 50 / 1920, y: 0.5 });
    const taller = resizedGraphic(box, "nw", { x: -100, y: -50 }, frame, false);
    near(taller.scale, { x: 1.25, y: 1.25 });
    near(taller.position, { x: 0.5 - 50 / 1920, y: 0.5 - 25 / 1080 });
  });

  it("works along the shape's own sides when it is turned", () => {
    const next = resizedGraphic({ ...box, rotation: 90 }, "e", { x: 0, y: 100 }, frame, false);
    near(next.scale, { x: 1.25, y: 1 });
    near(next.position, { x: 0.5, y: 0.5 + 50 / 1080 });
  });

  it("keeps the proportions, a mirrored shape, and never turns inside out", () => {
    near(resizedGraphic(box, "s", { x: 0, y: 100 }, frame, true).scale, { x: 1.5, y: 1.5 });
    near(resizedGraphic({ ...box, scale: { x: -1, y: 1 } }, "e", { x: 100, y: 0 }, frame, false).scale, { x: -1.25, y: 1 });
    expect(resizedGraphic(box, "e", { x: -5000, y: 0 }, frame, false).scale.x).toBeCloseTo(8 / 400);
    expect(resizedGraphic(box, "e", { x: -5000, y: 0 }, frame, true).scale.y).toBeGreaterThan(0);
  });

  it("puts an arrow between any two points, also with its anchor elsewhere", () => {
    for (const anchor of [{ x: 0.5, y: 0.5 }, { x: 0, y: 0.5 }, { x: 0.2, y: 1 }]) {
      const from = { x: 1200, y: 900 }, to = { x: 300, y: 250 }, next = graphicBetween({ ...box, anchor }, from, to, frame), ends = graphicEnds({ ...box, anchor, ...next }, frame);
      near(ends.from, from);
      near(ends.to, to);
      expect(next.scale.y).toBe(1);
    }
  });
});
