import { describe, expect, it } from "vitest";
// @ts-expect-error a command line script without types
import { applyLight, readLight, shrink } from "../../scripts/match-light.mjs";

const W = 480, H = 270;
/** `color` says what is at a place, from 0 to 1 across and down. */
const frame = (color: (x: number, y: number) => readonly number[], w = W, h = H) => {
  const out = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) color(x / (w - 1), y / (h - 1)).forEach((v, c) => { out[(y * w + x) * 3 + c] = Math.round(Math.min(1, Math.max(0, v)) * 255); });
  return out;
};
const small = (one: Buffer, w = W, h = H) => shrink(one, w, h) as Float32Array;
const mean = (one: Buffer, w: number, from: number, to: number, c: number) => { let sum = 0, many = 0; for (let i = 0; i < one.length / 3; i++) { const x = (i % w) / (w - 1); if (x >= from && x <= to) { sum += one[i * 3 + c]; many++; } } return sum / many; };
const checks = (x: number, y: number) => ((Math.floor(x * 60) + Math.floor(y * 34)) % 2 ? 0.08 : -0.08);

describe("matching the light of a reference", () => {
  const light = readLight(small(frame((x) => [x < 0.5 ? 0.9 : 0.1, 0.1, x < 0.5 ? 0.1 : 0.8])));
  it("puts light and color where the reference has them, at any size of video", () => {
    for (const [w, h] of [[W, H], [640, 360], [320, 180]]) {
      const mine = frame((x, y) => [0.5, 0.5, 0.5].map((v) => v + checks(x, y)), w, h);
      applyLight(mine, w, h, small(mine, w, h), light);
      expect(mean(mine, w, 0, 0.3, 0)).toBeGreaterThan(mean(mine, w, 0.7, 1, 0) + 90);
      expect(mean(mine, w, 0.7, 1, 2)).toBeGreaterThan(mean(mine, w, 0, 0.3, 2) + 90);
    }
  });
  it("leaves a frame alone that has this light already, and at strength 0", () => {
    const picture = (x: number, y: number) => [0.2 + 0.6 * x, 0.5, 0.7 - 0.4 * y].map((v) => v + checks(x, y)), same = frame(picture), off = frame(picture), before = frame(picture);
    applyLight(same, W, H, small(same), readLight(small(before)));
    applyLight(off, W, H, small(off), light, { strength: 0 });
    let most = 0; for (let i = 0; i < same.length; i++) most = Math.max(most, Math.abs(same[i] - before[i]));
    expect(most).toBeLessThanOrEqual(6);
    expect(off.equals(before)).toBe(true);
  });
  it("never goes past 0.8, and survives black, white and flat frames", () => {
    const full = frame(() => [0.5, 0.5, 0.5]), most = frame(() => [0.5, 0.5, 0.5]);
    applyLight(full, W, H, small(full), light, { strength: 1 });
    applyLight(most, W, H, small(most), light, { strength: 0.8 });
    expect(full.equals(most)).toBe(true);
    for (const v of [0, 1]) { const flat = frame(() => [v, v, v]), own = readLight(small(flat)); expect(own.field.every(Number.isFinite)).toBe(true); applyLight(flat, W, H, small(flat), own); expect(Math.abs(flat[1000] - v * 255)).toBeLessThanOrEqual(1); }
  });
});
