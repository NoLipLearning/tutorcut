import { describe, expect, it } from "vitest";
import { sampleClipAutomation } from "./clip-automation-sample";
import { restoreRange, silenceRange } from "./silence-range";

const at = (points: { time: number; value: number }[], time: number, volume = 0.8) => sampleClipAutomation(points, time, volume).value;

describe("silence a section", () => {
  it("is silent inside and unchanged outside", () => {
    const lane = silenceRange([], 0.8, 10, 3, 5);
    for (const t of [0, 1.5, 2.99, 5.01, 9]) expect(at(lane, t)).toBeCloseTo(0.8, 4);
    for (const t of [3.02, 4, 4.98]) expect(at(lane, t)).toBe(0);
  });

  it("keeps the volume points around it", () => {
    const lane = silenceRange([{ time: 1, value: 0.2 }, { time: 4, value: 0.9 }, { time: 8, value: 0.5 }], 0.8, 10, 3, 5);
    expect(at(lane, 1)).toBeCloseTo(0.2, 5);
    expect(at(lane, 4)).toBe(0);
    expect(at(lane, 8)).toBeCloseTo(0.5, 5);
  });

  it("silences a whole clip from its first to its last sample", () => {
    const lane = silenceRange([], 0.8, 10, 0, 10);
    for (const t of [0, 5, 10]) expect(at(lane, t)).toBe(0);
  });

  it("restores the sound, and leaves other silences alone", () => {
    const both = silenceRange(silenceRange([], 0.8, 10, 1, 2), 0.8, 10, 6, 7);
    const one = restoreRange(both, 0.8, 6.5, 6.6)!;
    expect(at(one, 6.5)).toBeCloseTo(0.8, 4);
    expect(at(one, 1.5)).toBe(0);
    expect(restoreRange(one, 0.8, 0, 10)).toBeNull();
  });

  it("does nothing for an empty range", () => {
    expect(silenceRange([], 1, 10, 4, 4)).toEqual([]);
  });
});
