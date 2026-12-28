import { describe, expect, it } from "vitest";
import { EFFECT_MOVEMENTS, effectCues, movementSeconds, softened, withEffectTiming, type EffectCues } from "./effect-timing";

const cues: EffectCues = { beats: [10, 10.5, 11, 11.5], bars: [10, 11], markers: [12] };
const effect = (params: Record<string, unknown>, type = "hyper-glow") => ({ id: "a", type, enabled: true, params: { amount: 80, ...params } as Record<string, unknown> });
/** The clip starts at 10 seconds. */
const at = (params: Record<string, unknown>, local: number, type?: string) => withEffectTiming([effect(params, type)], 10, local, () => cues)[0];

describe("effect timing", () => {
  it("reads the beats, bars and markers of a timeline in order", () => {
    expect(effectCues({ markers: [{ time: 3 }, { time: 1 }], beatMarkers: [{ time: 2, isDownbeat: false }, { time: 1, isDownbeat: true }] })).toEqual({ beats: [1, 2], bars: [1], markers: [1, 3] });
    expect(effectCues(undefined)).toEqual({ beats: [], bars: [], markers: [] });
  });
  it("hands back the same list when nothing has timing", () => {
    const effects = [effect({})];
    expect(withEffectTiming(effects, 10, 1, () => cues)).toBe(effects);
  });
  it("starts late, lasts as long as asked, and counts its own time from there", () => {
    expect(at({ startOffset: 1, playFor: 0.5 }, 0.9)).toBeUndefined();
    expect(at({ startOffset: 1, playFor: 0.5 }, 1.2).params.time).toBeCloseTo(-1);
    expect(at({ startOffset: 1, playFor: 0.5 }, 1.5)).toBeUndefined();
  });
  it("starts again on every beat, bar or marker, but not before the first one", () => {
    const seconds = (startOn: string, local: number) => { const found = at({ startOn }, local); return found && local + (found.params.time as number); };
    expect(seconds("beat", 0.7)).toBeCloseTo(0.2);
    expect(seconds("bar", 0.7)).toBeCloseTo(0.7);
    expect(seconds("marker", 1.9)).toBeUndefined();
    expect(seconds("marker", 2.25)).toBeCloseTo(0.25);
    expect(withEffectTiming([effect({ startOn: "beat" })], 12, 1, () => cues)).toEqual([]);
  });
  it("hits and fades, and fades in", () => {
    expect(at({ move: "hit", moveTime: 1 }, 0).params.amount).toBe(80);
    expect(at({ move: "hit", moveTime: 1 }, 0.5).params.amount).toBeCloseTo(20);
    expect(at({ move: "hit", moveTime: 1 }, 1)).toBeUndefined();
    expect(at({ move: "in", moveTime: 1 }, 0.5).params.amount).toBeCloseTo(40);
  });
  it.each(Object.keys(EFFECT_MOVEMENTS))("%s plays its own movement with finite values, at any length", (type) => {
    for (const long of [movementSeconds(type), 4]) for (let i = 0; i <= 20; i++) {
      const found = at({ move: "own", moveTime: long, power: 1.5, size: 60, lines: 12 }, (i / 20) * long, type);
      for (const value of Object.values(found?.params ?? {})) if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
    }
  });
  it("makes flashing effects softer and leaves the others alone", () => {
    expect(softened("hyper-flicker", { rate: 15, dark: 15, bright: 190 })).toMatchObject({ rate: 3, dark: 70, bright: 125 });
    const params = { amount: 100 };
    expect(softened("hyper-melt", params)).toBe(params);
    expect(at({ softFlash: true }, 1, "hyper-invert").params.amount).toBe(35);
  });
});
