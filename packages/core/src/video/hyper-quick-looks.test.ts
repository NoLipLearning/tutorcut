import { describe, expect, it } from "vitest";
import { hyperEffectFlashes, hyperEffectUniforms } from "./hyper-effects";
import { hyperQuickLook, hyperQuickLookAt, hyperRandom, SECTION_COLORS } from "./hyper-quick-looks";
import { withProEffectTime } from "./pro-effects";

const settings = { rate: 10, burst: 1, rest: 1, seed: 4, softer: false };
const quick = (params: Record<string, unknown> = {}) => ({ id: "q", type: "hyper-quick", params, enabled: true });

describe("Quick Changes", () => {
  it("holds a look for its frames, changes it, and rests on the plain picture", () => {
    const looks = Array.from({ length: 60 }, (_, frame) => hyperQuickLookAt(frame / 30, settings));
    expect(looks.slice(30).every((look) => look === null)).toBe(true);
    const names = looks.slice(0, 30).map((look) => look?.type ?? "plain");
    for (let i = 0; i < 10; i++) expect(new Set(names.slice(i * 3, i * 3 + 3)).size).toBe(1);
    expect(names[0]).not.toBe("plain");
    for (let i = 1; i < 10; i++) expect(names[i * 3]).not.toBe(names[i * 3 - 1]);
  });

  it("gives the same looks every time and others for another seed, and a second burst is new", () => {
    const run = (seed: number, from = 0) => Array.from({ length: 10 }, (_, i) => JSON.stringify(hyperQuickLookAt(from + i / 10, { ...settings, seed })));
    expect(run(4)).toEqual(run(4));
    expect(run(4)).not.toEqual(run(5));
    expect(run(4, 2)).not.toEqual(run(4));
  });

  it("never rests when the rest is 0, and stays off hard flashes when softer", () => {
    const looks = Array.from({ length: 2000 }, (_, i) => hyperQuickLookAt(i / 10, { ...settings, rest: 0, softer: true }));
    expect(looks.filter((look) => look === null)).toHaveLength(500);
    expect(looks.some((look) => look?.type === "hyper-invert" || look?.type === "hyper-light-burst")).toBe(false);
  });

  it("becomes the look of the moment in the preview and the export, with its own strength and person setting", () => {
    const [shown] = withProEffectTime([quick({ amount: 50, seed: 4, onlyOn: "background" })], 0);
    const look = hyperQuickLookAt(0, settings)!;
    expect(shown).toMatchObject({ id: "q", type: look.type, params: { amount: Number(look.params.amount) / 2, onlyOn: "background", time: 0 } });
    expect(withProEffectTime([quick()], 1.5)[0]).toMatchObject({ type: "hyper-quick", params: { amount: 0 } });
  });

  it("counts its flashes for the warning at export", () => {
    expect(hyperEffectFlashes(quick({ seed: 4 }))).toBeGreaterThan(0);
    expect(hyperEffectFlashes(quick({ seed: 4, softer: true }))).toBe(0);
    expect(hyperEffectFlashes({ type: "hyper-flicker", params: { pattern: "blink", rate: 10 } })).toBe(5);
    expect(hyperEffectFlashes({ type: "hyper-melt", params: {} })).toBe(0);
  });
});

describe("Light Flicker, burst", () => {
  const levels = (more: Record<string, unknown> = {}) => Array.from({ length: 300 }, (_, i) => hyperEffectUniforms("hyper-flicker", { amount: 100, pattern: "burst", rate: 30, dark: 12, bright: 500, whites: true, seed: 3, time: (i + 0.5) / 30, ...more } as never).gain);

  it("jumps between nearly dark and very bright, and stays at most two steps", () => {
    const all = levels();
    expect(Math.min(...all)).toBeGreaterThanOrEqual(0.12 - 1e-9);
    expect(Math.max(...all)).toBeLessThanOrEqual(5 + 1e-9);
    expect(all.filter((level) => level < 0.35).length).toBeGreaterThan(75);
    expect(all.filter((level) => level > 1.8).length).toBeGreaterThan(75);
    const same = all.map((level, i) => i > 0 && level === all[i - 1]), held = same.filter(Boolean).length;
    expect(held).toBeGreaterThan(30);
    expect(held).toBeLessThan(110);
    expect(same.some((one, i) => one && same[i - 1])).toBe(false);
  });

  it("is the same every time, and other for another seed", () => {
    expect(levels()).toEqual(levels());
    expect(levels()).not.toEqual(levels({ seed: 4 }));
  });
});

describe("quick looks suit the moment", () => {
  const seen = (moment: Parameters<typeof hyperQuickLook>[0]) => {
    const random = hyperRandom(7);
    return new Set(Array.from({ length: 400 }, () => hyperQuickLook(moment, random, SECTION_COLORS[0], "", false).type));
  };
  it("adds no light to a page that is nearly white", () => {
    expect(seen({ brightness: 0.9 }).has("hyper-light-burst")).toBe(false);
    expect(seen({ brightness: 0.4 }).has("hyper-light-burst")).toBe(true);
  });
  it("does not turn an empty picture into one flat color", () => {
    expect(seen({ brightness: 0.4, plain: true }).has("hyper-melt")).toBe(false);
  });
});
