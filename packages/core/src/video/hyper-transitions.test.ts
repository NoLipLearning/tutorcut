import { describe, expect, it } from "vitest";
import { lightBurstAt, stripWhipAt } from "./hyper-transitions";

describe("Hyperjumper transitions", () => {
  it("Whip Strip starts on the old shot and lands on the new one", () => {
    const start = stripWhipAt({ direction: "left" }, 0), end = stripWhipAt({ direction: "left" }, 1);
    expect(Math.abs(start.x) + Math.abs(start.y)).toBeCloseTo(0, 5);
    expect(Math.abs(end.x) + Math.abs(end.y)).toBeCloseTo(1, 5);
  });
  it("Light Burst is full white where the shots change", () => {
    expect(lightBurstAt({}, 0)).toEqual({ amount: 0, incoming: false });
    expect(lightBurstAt({}, 0.5)).toEqual({ amount: 1, incoming: true });
    expect(lightBurstAt({}, 1)).toEqual({ amount: 0, incoming: true });
  });
});
