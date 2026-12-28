import { describe, expect, it } from "vitest";
import { agree, around, certainty, PROBABLY, SURELY, tidyShape } from "./cut-out";

const W = 40, H = 40;
const drawn = (at: (x: number, y: number) => number) => Uint8ClampedArray.from({ length: W * H }, (_, i) => at(i % W, Math.floor(i / W)));
const body = (x: number, y: number) => x >= 10 && x < 30 && y >= 5;

describe("tidyShape", () => {
  it("closes small holes, keeps real gaps and drops crumbs", () => {
    const hole = (x: number, y: number) => x >= 18 && x < 20 && y >= 20 && y < 22, gap = (x: number, y: number) => x >= 12 && x < 17 && y >= 10 && y < 18, crumb = (x: number, y: number) => x === 2 && y === 2;
    const shape = tidyShape(drawn((x, y) => ((body(x, y) && !hole(x, y) && !gap(x, y)) || crumb(x, y) ? 255 : 0)), W, H)!;
    const at = (x: number, y: number) => shape[y * W + x];
    expect([at(18, 20), at(14, 14), at(2, 2), at(25, 30), at(0, 39)]).toEqual([255, 0, 0, 255, 0]);
  });
  it("finds nobody in an empty or nearly empty picture", () => {
    expect(tidyShape(drawn(() => 0), W, H)).toBeNull();
    expect(tidyShape(drawn((x, y) => (x < 4 && y < 4 ? 255 : 0)), W, H)).toBeNull();
  });
  it("keeps something beside the person only when the finder is sure of it", () => {
    const thing = (x: number, y: number) => x < 8 && y >= 25, shape = drawn((x, y) => (body(x, y) || thing(x, y) ? 255 : 0));
    const at = (sure: number) => tidyShape(shape, W, H, drawn((x, y) => (body(x, y) ? 255 : thing(x, y) ? sure : 0)))![30 * W + 3];
    expect([at(120), at(240)]).toEqual([0, 255]);
  });
});

describe("several looks at a photo", () => {
  it("closes a hole that one look made and leaves out what only one look saw", () => {
    const hole = (x: number, y: number) => x >= 14 && x < 26 && y >= 12 && y < 30, wall = (x: number) => x > 34;
    const right = drawn((x, y) => (body(x, y) ? 255 : 0)), wrong = drawn((x, y) => ((body(x, y) && !hole(x, y)) || wall(x) ? 255 : 0));
    const { alpha, sure } = agree([wrong, right], [right, right]), shape = tidyShape(alpha, W, H, sure)!;
    expect([shape[20 * W + 20], shape[20 * W + 37], shape[2 * W + 20]]).toEqual([255, 0, 0]);
  });
  it("looks closer at the part with the person, with room around it", () => {
    const box = around(drawn((x, y) => (body(x, y) ? 255 : 0)), W, H)!;
    expect([box.x * W, box.y * H, box.w * W, box.h * H].map((v) => Math.round(v * 10) / 10)).toEqual([7.6, 0.8, 24.8, 39.2]);
    expect(around(drawn(() => 0), W, H)).toBeNull();
  });
});

describe("how sure the finder is", () => {
  it("only counts the shape itself, and tells a clear person from a guess", () => {
    const shape = drawn((x, y) => (body(x, y) ? 255 : 0)), clear = drawn((x, y) => (body(x, y) ? 250 : 0)), guess = drawn((x, y) => (body(x, y) ? 170 : 90));
    expect(certainty(shape, clear)).toBeGreaterThan(SURELY);
    expect(certainty(shape, guess)).toBeLessThan(PROBABLY);
    expect(certainty(drawn(() => 0), clear)).toBe(0);
  });
});
