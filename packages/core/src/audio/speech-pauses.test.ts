import { describe, expect, it } from "vitest";
import { LEVEL_STEP, LevelMeter, cutAroundWord, findQuietParts, suggestPauseLevel } from "./speech-pauses";

const RATE = 8000;
/** Seconds of sound at a level (amplitude), one after the other. */
const sound = (...parts: [seconds: number, amplitude: number][]) => {
  const out: number[] = [];
  for (const [seconds, amplitude] of parts)
    for (let i = 0; i < Math.round(seconds * RATE); i++) out.push(amplitude * Math.sin(i * 1.3));
  return new Float32Array(out);
};
const measure = (samples: Float32Array, block = 1024) => {
  const meter = new LevelMeter();
  for (let i = 0; i < samples.length; i += block) meter.add([samples.subarray(i, i + block)], RATE, i / RATE);
  return meter.levels();
};
const settings = { threshold: -40, minSilenceDuration: 0.5, paddingBefore: 0.1, paddingAfter: 0.1 };
const near = (found: { start: number; end: number }[], expected: [number, number][]) => {
  expect(found.length).toBe(expected.length);
  found.forEach((run, i) => {
    expect(Math.abs(run.start - expected[i][0])).toBeLessThan(0.03);
    expect(Math.abs(run.end - expected[i][1])).toBeLessThan(0.03);
  });
};

describe("speech pauses", () => {
  const talk = sound([1, 0.3], [1, 0.001], [1, 0.3], [0.3, 0.001], [1, 0.3]);

  it("measures the same levels whatever the block size", () => {
    const a = measure(talk, 1024).db, b = measure(talk, 333).db;
    expect(a.length).toBe(b.length);
    a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(0.01));
    expect(a[10]).toBeCloseTo(20 * Math.log10(0.3 / Math.SQRT2), 0);
  });

  it("hears a voice that is only in the second channel", () => {
    const meter = new LevelMeter();
    meter.add([new Float32Array(RATE), sound([1, 0.3])], RATE, 0);
    expect(meter.levels().db[20]).toBeGreaterThan(-20);
  });

  it("finds long pauses, keeps breathing room and leaves short ones", () => {
    near(findQuietParts(measure(talk), 4.3, (t) => t, settings), [[1.1, 1.9]]);
  });

  it("cuts quiet at the very start and end completely", () => {
    near(findQuietParts(measure(sound([1, 0], [1, 0.3], [1, 0])), 3, (t) => t, settings), [[0, 0.9], [2.1, 3]]);
  });

  it("does not let a click split a pause", () => {
    near(findQuietParts(measure(sound([1, 0.3], [0.6, 0], [0.04, 0.3], [0.6, 0], [1, 0.3])), 3.24, (t) => t, settings), [[1.1, 2.14]]);
  });

  it("measures a clip that is trimmed, runs twice as fast, or is reversed", () => {
    const levels = measure(talk);
    near(findQuietParts(levels, 1.65, (t) => 1 + t * 2, { ...settings, minSilenceDuration: 0.3 }), [[0, 0.4]]);
    near(findQuietParts(levels, 4.3, (t) => 4.3 - t, settings), [[2.4, 3.2]]);
  });

  it("sets the level between the voice and the room, for clean and noisy recordings", () => {
    const mix = (room: number) => measure(sound([2, 0.2], [1, room], [2, 0.25], [1, room], [2, 0.15]));
    for (const room of [0.0005, 0.003, 0.02]) {
      const levels = mix(room), threshold = suggestPauseLevel(levels.db)!;
      expect(threshold).toBeGreaterThan(20 * Math.log10(room / Math.SQRT2));
      expect(threshold).toBeLessThan(20 * Math.log10(0.15 / Math.SQRT2) - 5);
      near(findQuietParts(levels, 8, (t) => t, { ...settings, threshold }), [[2.1, 2.9], [5.1, 5.9]]);
    }
  });

  it("keeps clear of the voice when there are no pauses, and says nothing about pure silence", () => {
    const levels = measure(sound([3, 0.2], [0.2, 0.12], [3, 0.25]));
    expect(findQuietParts(levels, 6.2, (t) => t, { ...settings, threshold: suggestPauseLevel(levels.db)! })).toEqual([]);
    expect(suggestPauseLevel(measure(new Float32Array(RATE)).db)).toBeNull();
  });
});

describe("cutAroundWord", () => {
  /** Loud from each start to each end, quiet elsewhere. */
  const sound = (...loud: [number, number][]) => ({ step: LEVEL_STEP, db: Float32Array.from({ length: 200 }, (_, i) => (loud.some(([a, b]) => i * LEVEL_STEP >= a - 1e-6 && i * LEVEL_STEP < b - 1e-6) ? -20 : -60)) });

  it("takes the word and its pauses, and leaves a breath, although the model's times are off", () => {
    const levels = sound([0.4, 1], [1.4, 1.7], [2, 3]);
    for (const off of [-0.12, 0, 0.12]) {
      const cut = cutAroundWord(levels, { start: 1.4 + off, end: 1.7 + off }, -40, { low: 0.7, high: 2.5 });
      expect(cut.start).toBeCloseTo(1.1, 1);
      expect(cut.end).toBeCloseTo(1.9, 1);
    }
  });
  it("finds the word when the model points at the pause after it, or at the start of the next word", () => {
    const levels = sound([0.4, 1], [1.4, 1.7], [2, 3]);
    for (const word of [{ start: 1.74, end: 1.96 }, { start: 1.8, end: 2.2 }, { start: 1.05, end: 1.3 }]) {
      const cut = cutAroundWord(levels, word, -40, { low: 0.7, high: 2.5 });
      expect(cut.start).toBeCloseTo(1.1, 1);
      expect(cut.end).toBeCloseTo(1.9, 1);
    }
  });
  it("cuts a word that runs into the next one at the quietest point between them", () => {
    const levels = sound([0.4, 1], [1.4, 3]);
    levels.db[87] = -30;
    const cut = cutAroundWord(levels, { start: 1.4, end: 1.7 }, -40, { low: 0.7, high: 2.2 });
    expect(cut.start).toBeCloseTo(1.1, 1);
    expect(cut.end).toBeCloseTo(1.75, 2);
  });
  it("never reaches into the words around it", () => {
    const cut = cutAroundWord(sound([0, 4]), { start: 1.4, end: 1.7 }, -40, { low: 1.38, high: 1.75 });
    expect(cut.start).toBeGreaterThanOrEqual(1.38);
    expect(cut.end).toBeLessThanOrEqual(1.8);
  });
});
