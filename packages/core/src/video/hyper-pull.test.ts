import { describe, expect, it } from "vitest";
import { applyProEffect } from "./pro-effects";
import { hyperEffectUniforms } from "./hyper-effects";

const W = 160, H = 90;
/** Every column has its own color, so a pull sideways shows. */
const columns = () => { const data = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) data.set([(i % W) + 40, 120, 200 - (i % W), 255], i * 4); return data; };
const run = (type: string, params: Record<string, unknown>, data = columns()) => { const out = data.slice(); applyProEffect(type, params, out, W, H); return out; };
const pull = (params: Record<string, unknown>) => run("hyper-pull", { amount: 100, often: 100, bulge: 0, ...params });

describe("Liquid Pull", () => {
  it("changes nothing at strength 0 or between bursts", () => {
    expect(pull({ amount: 0 })).toEqual(columns());
    expect(pull({ often: 0 })).toEqual(columns());
  });
  it("draws one slice out sideways: many neighbors in a row become alike", () => {
    const out = pull({ seed: 3, streaks: 0, long: 60, rate: 0 });
    let longest = 0;
    for (let y = 0; y < H; y++) for (let x = 1, held = 0; x < W; x++) { held = Math.abs(out[(y * W + x) * 4] - out[(y * W + x - 1) * 4]) < 1 ? held + 1 : 0; longest = Math.max(longest, held); }
    expect(longest).toBeGreaterThan(20);
  });
  it("goes one way when told to, and another way with every seed", () => {
    // To the right, nothing comes from further right than where it now is.
    const right = pull({ way: "right", seed: 4 });
    for (let i = 0; i < W * H; i++) expect(right[i * 4]).toBeLessThanOrEqual((i % W) + 41);
    expect(pull({ seed: 5 })).not.toEqual(pull({ seed: 6 }));
    expect(pull({ seed: 5 })).toEqual(pull({ seed: 5 }));
  });
  it("keeps sliding while one burst holds", () => {
    const at = (time: number) => hyperEffectUniforms("hyper-pull", { amount: 100, long: 60, streaks: 0, bulge: 0, often: 100, way: "mixed", rate: 10, time, seed: 1 }).pull;
    expect(at(0.09)).toBeGreaterThan(at(0.01));
  });
});

describe("Light Flicker", () => {
  const flat = (v: number) => { const data = new Uint8ClampedArray(W * H * 4).fill(v); for (let i = 3; i < data.length; i += 4) data[i] = 255; return data; };
  it("keeps near-white white through a whole burst", () => {
    for (let time = 0; time < 1; time += 1 / 30) expect(run("hyper-flicker", { amount: 100, pattern: "burst", rate: 30, dark: 12, bright: 550, lines: 80, time }, flat(225))[0]).toBeGreaterThanOrEqual(224);
  });
});

describe("Lens Flare", () => {
  const dark = () => { const data = new Uint8ClampedArray(W * H * 4); for (let i = 3; i < data.length; i += 4) data[i] = 255; return data; };
  it("looks as before in a project that has no streaks or rainbow set", () => {
    const old = { centerX: 50, centerY: 50, brightness: 100, size: 100 };
    expect(run("lens-flare", old, dark())).toEqual(run("lens-flare", { ...old, streaks: 0, rainbow: 0 }, dark()));
    expect(run("lens-flare", old, dark())).not.toEqual(run("lens-flare", { ...old, streaks: 70, rainbow: 80 }, dark()));
  });
});
