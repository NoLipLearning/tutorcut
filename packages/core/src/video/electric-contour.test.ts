import { describe, expect, it } from "vitest";
import { contourPaths, ELECTRIC_MODES, electricLines, isElectric } from "./electric-contour";
import { areaOf, simplify, traceOutlines } from "./outline-trace";

/** A filled box of 40 by 60 in a picture of 100 by 100. */
const box = () => { const alpha = new Uint8ClampedArray(100 * 100); for (let y = 20; y < 80; y++) for (let x = 30; x < 70; x++) alpha[y * 100 + x] = 255; return alpha; };

describe("electric lines along an edge", () => {
  it("finds the edge of a shape", () => {
    const loops = traceOutlines(box(), 100, 100);
    expect(loops).toHaveLength(1);
    expect(Math.abs(areaOf(loops[0]))).toBeGreaterThan(2200);
    expect(Math.abs(areaOf(loops[0]))).toBeLessThan(2600);
    expect(simplify(loops[0], 1).length).toBeLessThan(12);
    expect(traceOutlines(new Uint8ClampedArray(100 * 100), 100, 100)).toEqual([]);
  });
  it.each(ELECTRIC_MODES)("%s stays on the edge and is the same every time", (mode) => {
    const paths = contourPaths(box(), 100, 100), of = (time: number) => electricLines(paths, { mode, lines: 20, seed: 3 }, time, 1080);
    expect(paths.length).toBeGreaterThan(0);
    for (const time of [0, 0.4, 7.3]) {
      expect(of(time)).toEqual(of(time));
      for (const line of of(time)) { expect(line.at).toBeGreaterThanOrEqual(0); expect(line.at).toBeLessThanOrEqual(paths[line.path].long); expect(line.light).toBeLessThanOrEqual(1); }
    }
    expect(electricLines([], { mode }, 1, 1080)).toEqual([]);
  });
  it("is only on when asked", () => {
    expect(isElectric({ type: "hyper-outline", params: {} })).toBe(false);
    expect(isElectric({ type: "hyper-outline", params: { mode: "runner" } })).toBe(true);
  });
});
