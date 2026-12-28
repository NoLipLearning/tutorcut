import { describe, expect, it } from "vitest";
import { lightBurstAt, stripWhipAt, tornSmearAt } from "./hyper-transitions";

describe("Hyperjumper transitions", () => {
  it("Whip Strip starts on the old shot and lands on the new one", () => {
    const start = stripWhipAt({ direction: "left" }, 0), end = stripWhipAt({ direction: "left" }, 1);
    expect(Math.abs(start.x) + Math.abs(start.y)).toBeCloseTo(0, 5);
    expect(Math.abs(end.x) + Math.abs(end.y)).toBeCloseTo(1, 5);
  });
  it("Torn Smear is the untouched old shot at the start and the untouched new one at the end, whichever way it goes", () => {
    for (const direction of ["left", "right", "up", "down"]) for (const p of [0, 1]) {
      const { keep, soft, split, front, rows, side, vertical } = tornSmearAt({ direction, tear: 1, pieces: 1, colors: 1, paper: 1 }, p, 1920, 1080), span = vertical ? 1080 : 1920;
      expect([keep, soft, split]).toEqual([1, 0, 0]);
      for (let row = 0; row < rows.length; row += 3) {
        expect([rows[row + 1], rows[row + 2]].map(Math.abs)).toEqual([0, 0]);
        const fresh = [0, span].map((at) => (at - front - rows[row]) * side >= 0);
        expect(fresh).toEqual(p ? [true, true] : [false, false]);
      }
    }
    expect(tornSmearAt({}, 0.5, 1920, 1080).keep).toBeLessThan(0.2);
  });
  it("Light Burst is full white where the shots change", () => {
    expect(lightBurstAt({}, 0)).toEqual({ amount: 0, incoming: false });
    expect(lightBurstAt({}, 0.5)).toEqual({ amount: 1, incoming: true });
    expect(lightBurstAt({}, 1)).toEqual({ amount: 0, incoming: true });
  });
});
