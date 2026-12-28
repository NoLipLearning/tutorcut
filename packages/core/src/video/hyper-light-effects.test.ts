import { describe, expect, it } from "vitest";
import { applyProEffect } from "./pro-effects";

const W = 160, H = 90;
/** Fine lines on a light gray, the kind of drawing a strong light burns away. */
const drawing = (base = 150, step = 18) => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = base + ((x >> 1) % 2 ? step : -step), o = (y * W + x) * 4; data[o] = v; data[o + 1] = v - 4; data[o + 2] = v - 10; data[o + 3] = x < 8 ? 90 : 255; }
  return data;
};
const run = (type: string, params: Record<string, unknown>, data: Uint8ClampedArray) => { const out = data.slice(); applyProEffect(type, params, out, W, H); return out; };
/** The average step between neighboring lines in the middle, in stops. */
const contrast = (data: Uint8ClampedArray) => { let sum = 0, all = 0; for (let y = 30; y < 50; y++) for (let x = 60; x < 100; x += 2) { const a = data[(y * W + x) * 4 + 1], b = data[(y * W + x + 2) * 4 + 1]; sum += Math.abs(Math.log2(((a + 1) / (b + 1)) ** 2.2)); all++; } return sum / all; };

describe("Detail Light", () => {
  it("keeps the drawing and does not clip under a light of three stops", () => {
    const from = drawing(), lit = run("hyper-detail-light", { amount: 100, power: 3 }, from);
    expect(contrast(lit) / contrast(from)).toBeGreaterThan(0.6);
    let burnt = 0;
    for (let i = 0; i < lit.length; i += 4) if (Math.min(lit[i], lit[i + 1], lit[i + 2]) >= 254) burnt++;
    expect(burnt / (W * H)).toBeLessThan(0.02);
  });
});
describe.each(["hyper-detail-light", "hyper-plaster", "hyper-gem", "hyper-threads", "hyper-word-glow"])("%s", (type) => {
  it("changes nothing at strength 0", () => { const from = drawing(); expect(run(type, { amount: 0 }, from)).toEqual(from); });
  it("changes the picture at full strength", () => { const from = drawing(); expect(run(type, { amount: 100 }, from)).not.toEqual(from); });
});
it("Detail Light leaves the transparency alone", () => {
  const from = drawing(), lit = run("hyper-detail-light", { amount: 100 }, from);
  expect(lit.filter((_, i) => i % 4 === 3)).toEqual(from.filter((_, i) => i % 4 === 3));
});
it("Broken Shutter keeps black black", () => {
  const out = run("hyper-projector", { amount: 100, unstable: 100, warmth: 0, dust: 0, time: 1.3 }, drawing(0, 0).fill(255, 0, 0).map((_, i) => (i % 4 === 3 ? 255 : 0)));
  expect(Math.max(...out.filter((_, i) => i % 4 !== 3))).toBeLessThanOrEqual(8);
});
