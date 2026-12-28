import { describe, expect, it } from "vitest";
import { traceLetters } from "./letter-outlines";

const W = 80, H = 60;
const draw = (cover: (x: number, y: number) => number) => Uint8Array.from({ length: W * H }, (_, i) => Math.round(255 * Math.min(1, Math.max(0, cover(i % W, Math.floor(i / W))))));
const disc = (cx: number, cy: number, r: number) => (x: number, y: number) => r + 0.5 - Math.hypot(x - cx, y - cy);
const size = (loop: readonly { x: number; y: number }[]) => Math.abs(loop.reduce((sum, p, i) => { const q = loop[(i + 1) % loop.length]; return sum + p.x * q.y - q.x * p.y; }, 0) / 2);

describe("traceLetters", () => {
  it("follows a round rim closely with few points", () => {
    const [shape, ...rest] = traceLetters(draw(disc(30, 30, 20)), W, H);
    expect(rest).toHaveLength(0);
    expect(shape.holes).toHaveLength(0);
    expect(size(shape.outer)).toBeGreaterThan(Math.PI * 400 * 0.97);
    expect(size(shape.outer)).toBeLessThan(Math.PI * 400 * 1.03);
    expect(shape.outer.length).toBeLessThan(40);
    for (const p of shape.outer) expect(Math.abs(Math.hypot(p.x - 30, p.y - 30) - 20)).toBeLessThan(0.6);
  });
  it("keeps the hole of an o, a dot inside that hole, and a letter beside it", () => {
    const o = disc(25, 30, 20), hole = disc(25, 30, 12), dot = disc(25, 30, 5), beside = disc(65, 30, 8);
    const shapes = traceLetters(draw((x, y) => Math.max(Math.min(o(x, y), 1 - Math.min(1, Math.max(0, hole(x, y)))), dot(x, y), beside(x, y))), W, H);
    expect(shapes.map((shape) => shape.holes.length)).toEqual([1, 0, 0]);
    expect(size(shapes[0].holes[0])).toBeGreaterThan(380);
  });
  it("gives a square its corners back", () => {
    const [shape] = traceLetters(draw((x, y) => (x >= 10 && x < 50 && y >= 10 && y < 40 ? 1 : 0)), W, H);
    expect(shape.outer).toHaveLength(4);
    expect(size(shape.outer)).toBeCloseTo(1200, -1);
  });
  it("closes a letter that touches the border and finds nothing in an empty picture", () => {
    const [shape] = traceLetters(draw((x, y) => (x < 10 && y < 12 ? 1 : 0)), W, H);
    expect(size(shape.outer)).toBeGreaterThan(110);
    expect(size(shape.outer)).toBeLessThan(145);
    expect(traceLetters(draw(() => 0), W, H)).toEqual([]);
  });
});
