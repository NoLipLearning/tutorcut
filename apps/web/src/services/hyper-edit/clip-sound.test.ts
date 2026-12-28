import { describe, expect, it } from "vitest";
import { hitsOnTimeline, joinHits } from "./clip-sound";

const hits = [{ time: 0.5, strength: 1 }, { time: 2, strength: 0.5 }, { time: 3, strength: 0.8 }, { time: 9, strength: 1 }];

describe("the sound of a clip", () => {
  it("puts hits where the clip plays them", () => {
    const at = hitsOnTimeline({ startTime: 10, duration: 2.5, inPoint: 1 }, hits, (t) => t, 0.5);
    expect(at.map((hit) => hit.level)).toEqual([0.25, 0.4]);
    expect(at[0].time).toBeCloseTo(11, 2);
    expect(at[1].time).toBeCloseTo(12, 1);
  });
  it("follows the speed of the clip", () => {
    const at = hitsOnTimeline({ startTime: 0, duration: 2, inPoint: 0 }, hits, (t) => t * 2, 1);
    expect(at.map((hit) => Math.round(hit.time * 100) / 100)).toEqual([0.25, 1, 1.5]);
  });
  it("counts hits that fall together once, the louder one", () => {
    expect(joinHits([[{ time: 1, level: 0.4 }], [{ time: 1.05, level: 0.9 }, { time: 2, level: 0.3 }]])).toEqual([{ time: 1.05, level: 0.9 }, { time: 2, level: 0.3 }]);
  });
});
