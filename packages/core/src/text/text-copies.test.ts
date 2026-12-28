import { describe, expect, it } from "vitest";
import { planTextCopies, wordVisibility } from "./text-copies";
import type { TextAnimation } from "./types";

const clip = (preset: TextAnimation["preset"], params: TextAnimation["params"] = {}, more: Partial<TextAnimation> = {}) =>
  ({ text: "one two  three", animation: { preset, params, inDuration: 0.2, outDuration: 0, stagger: 0.1, unit: "word" as const, ...more } });

describe("Hyperjumper word looks", () => {
  it("leaves every other text alone", () => {
    expect(planTextCopies({ text: "hi" }, 0)).toBeNull();
    expect(planTextCopies(clip("fade"), 0)).toBeNull();
  });
  it("Type Streak brings words one at a time, and ends as plain text", () => {
    const first = planTextCopies(clip("type-streak", { copies: 8 }), 0.05)!;
    expect(first.layers).toHaveLength(1);
    expect([...first.layers[0].words!]).toEqual([0]);
    expect(first.layers[0].copies).toHaveLength(8);
    const middle = planTextCopies(clip("type-streak"), 0.25)!;
    expect(middle.layers.map((l) => [...l.words!])).toEqual([[0], [1], [2]]);
    expect(middle.layers[0].copies).toHaveLength(1);
    expect(planTextCopies(clip("type-streak"), 0.41)).toBeNull();
  });
  it("Type Streak pulls together as the word arrives", () => {
    const spread = (time: number) => { const xs = planTextCopies(clip("type-streak"), time)!.layers[0].copies.map((c) => c.dx); return Math.max(...xs) - Math.min(...xs); };
    expect(spread(0.02)).toBeGreaterThan(spread(0.1));
    expect(spread(0.19)).toBeLessThan(0.01);
  });
  it("Word Swarm holds a layout for a step, then changes it, the same way every time", () => {
    const at = (time: number, seed = 1) => JSON.stringify(planTextCopies(clip("word-swarm", { stepSeconds: 0.1, seed }), time));
    expect(at(0.11)).toBe(at(0.19));
    expect(at(0.11)).not.toBe(at(0.21));
    expect(at(0.11)).not.toBe(at(0.11, 2));
  });
  it("Blink Card goes through its colors with black between", () => {
    const at = (beat: number) => planTextCopies(clip("blink-card", { stepSeconds: 0.1, colors: ["#111111", "#222222"] }), beat * 0.1 + 0.01)!;
    expect([0, 3, 4, 7, 8].map((beat) => at(beat).background)).toEqual(["#111111", "#000000", "#222222", "#000000", "#111111"]);
    expect(at(3).layers).toEqual([]);
  });
  it("finds the characters of a word", () => {
    expect(wordVisibility("ab  c\nd", new Set([0, 2]))).toEqual([1, 1, 0, 0, 0, 0, 1]);
  });
});
