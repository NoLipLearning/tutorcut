import { describe, expect, it } from "vitest";
import { chooseMoments, spotOf } from "./look-and-listen";

const W = 96, H = 54;
const picture = (light: (x: number, y: number) => number) => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { const v = light(i % W, Math.floor(i / W)); data.set([v, v, v, 255], i * 4); }
  return data;
};
const box = (at: number, top: number, size = 12) => picture((x, y) => (x >= at && x < at + size && y >= top && y < top + size ? 230 : 60));

describe("where the eye goes when nobody is in the picture", () => {
  it("goes to what moves", () => {
    const spot = spotOf(box(70, 34), box(73, 34))!;
    expect(spot.x).toBeCloseTo(0.81, 1); expect(spot.y).toBeCloseTo(0.74, 1);
  });
  it("goes to what stands out when nothing moves, or everything does", () => {
    const still = box(20, 20, 16);
    expect(spotOf(still, still)!.x).toBeCloseTo(0.29, 1);
    expect(spotOf(still, still.map((v, i) => (i % 4 < 3 ? v + 25 : v)))!.x).toBeCloseTo(0.29, 1);
  });
  it("knows when there is nothing to see", () => {
    expect(spotOf(picture(() => 90))).toBeUndefined();
  });
});

describe("which moments of a clip are used", () => {
  const at = (time: number, plain: boolean) => ({ time, score: 0.5, brightness: 0.4, plain });
  it("leaves empty ones out when there is enough to see", () => {
    expect(chooseMoments([0, 1, 2, 3, 4, 5].map((t) => at(t, t < 3)), 12, 0.5).map((m) => m.time)).toEqual([3, 4, 5]);
  });
  it("keeps them when the clip has little else", () => {
    expect(chooseMoments([at(0, true), at(1, true), at(2, false)], 12, 0.5)).toHaveLength(3);
  });
});
