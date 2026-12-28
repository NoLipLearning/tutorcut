import { describe, expect, it } from "vitest";
import { planHyperEdit } from "./hyper-auto-edit";
import { adaptHyperLook } from "./adapt-hyper-look";
import type { HyperMoment } from "./hyper-auto-edit";

const profile = { contrast: 0.12, detail: 0.06, motion: 0, chroma: 0.1 };
const shot: HyperMoment = { time: 0, score: 1, brightness: 0.16, profile };
const pull = { type: "hyper-pull", params: { long: 70, seed: 37, bulge: 45 } };
const person = { x: 0.28, y: 0.35, clean: true, area: 0.25 };

describe("fitting looks to footage", () => {
  it("keeps old recipes and avoids guessing a head on uncertain masks", () => {
    expect(adaptHyperLook(pull, { ...shot, profile: undefined, person })).toBe(pull);
    expect(adaptHyperLook(pull, shot)).toBe(pull);
    expect(adaptHyperLook(pull, { ...shot, person: { ...person, clean: false } })).toBe(pull);
  });
  it("anchors on the head, with less drag during movement", () => {
    const still = adaptHyperLook(pull, { ...shot, person });
    expect(still.params).toMatchObject({ centerX: 28, centerY: 35, focusSize: 33, seed: 37 });
    expect(adaptHyperLook(pull, { ...shot, person })).toEqual(still);
    expect(adaptHyperLook(pull, { ...shot, person, profile: { ...profile, motion: 0.2 } }).params.long).toBeLessThan(Number(still.params.long));
    expect(pull.params).not.toHaveProperty("focusSize");
  });
  it("moves the gray point and reduces clipping on high contrast, colorful material", () => {
    const look = { type: "hyper-one-color", params: { amount: 100, contrast: 60, glow: 70 } };
    const a = adaptHyperLook(look, shot).params;
    const b = adaptHyperLook(look, { ...shot, brightness: 0.7, profile: { ...profile, contrast: 0.32, chroma: 0.4 } }).params;
    expect(a.middle).toBeLessThan(Number(b.middle));
    for (const key of ["contrast", "amount", "glow"]) expect(b[key]).toBeLessThan(Number(a[key]));
  });
  it("backs off on busy, moving pictures", () => {
    const look = { type: "hyper-melt", params: { amount: 100, warp: 100 } };
    expect(adaptHyperLook(look, { ...shot, profile: { ...profile, motion: 0.15, detail: 0.3 } }).params.warp).toBe(35);
  });
});

it("saves the fitted settings in repeatable Auto-Edit plans", () => {
  const sources = [{ mediaId: "portrait", kind: "video" as const, duration: 40, width: 720, height: 1280, moments: [{ ...shot, person }] }];
  const plan = () => planHyperEdit(sources, null, {
    width: 720, height: 1280, fps: 30, seconds: 30, wildness: 4, seed: 5, words: [], music: "remix", softer: false,
  });
  const first = plan();
  expect(plan()).toEqual(first);
  const looks = first.shots.flatMap((s) => s.pieces.flatMap((p) => p.looks));
  expect(looks.some((look) => look.params.focusSize === 33 && look.params.centerX === 28)).toBe(true);
  expect(looks.some((look) => Number(look.params.middle) < 25)).toBe(true);
});
