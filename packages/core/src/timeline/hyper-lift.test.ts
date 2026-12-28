import { describe, expect, it } from "vitest";
import { applyExposure } from "../video/pro-effects";
import { calmFor, liftFor, measureLight } from "../video/clip-light";
import { hyperSceneComposition } from "./hyper-scene-build";
import { buildHyperTimeline, planHyperEdit, type HyperMoment, type HyperSource } from "./hyper-auto-edit";
import type { HyperScene } from "./hyper-scenes";

const flat = (...colors: (readonly number[])[]) => new Uint8ClampedArray(colors.flatMap((color) => Array.from({ length: 200 }, () => [...color, 255]).flat()));

describe("dark clips in an auto-edit", () => {
  it("takes back the color that brightening a very dark clip adds", () => {
    const night = flat([8, 8, 12], [20, 21, 24], [48, 14, 4], [30, 10, 6]), lift = liftFor(measureLight([night])!)!;
    applyExposure(night, lift.exposure, lift.offset, lift.gamma);
    expect(calmFor(night)).toBeLessThan(0.7);
    expect(calmFor(flat([200, 160, 140], [90, 90, 96]))).toBe(1);
    expect(calmFor(flat([0, 0, 0]))).toBe(1);
  });

  it("shows them just as bright inside a 3D scene", () => {
    const moment = (score: number, more: object = {}) => ({ time: score, score, brightness: 0.4, ...more }) as unknown as HyperMoment;
    const day = { exposure: 1, offset: 0, gamma: 1 }, night = { exposure: 3, offset: -0.05, gamma: 1.2, color: 0.5 };
    const sources = [
      { mediaId: "video", kind: "video", duration: 5, width: 1920, height: 1080, moments: [moment(0.9, { lift: day }), moment(0.5, { lift: night, person: { clean: true } })], figure: { mediaId: "figure", width: 300, height: 600 } },
      { mediaId: "photo", kind: "image", duration: 0, width: 800, height: 600, moments: [moment(1)] },
    ] as unknown as HyperSource[];
    const scene = { preset: "disco-title", cast: [0], pictures: [0, 1], words: "", seed: 1, beats: [] } as unknown as HyperScene;
    const assets = new Map(hyperSceneComposition(scene, sources, 2, { width: 1920, height: 1080, fps: 30 }).assets.map((asset) => [asset.id, asset.lift]));
    expect(assets.get("video")).toEqual(day);
    expect(assets.get("figure")).toEqual(night);
    expect(assets.get("photo")).toBeUndefined();
  });

  it("gives Match a Look what was measured already, so no clip is looked at a second time", () => {
    const film = (id: string, more: Partial<HyperMoment>): HyperSource => ({ mediaId: id, kind: "video", duration: 9, width: 1920, height: 1080, moments: Array.from({ length: 9 }, (_, i) => ({ time: i + 0.5, score: 0.5, brightness: 0.5, ...more })) });
    const sources = [film("day", { clipLook: "ab12" }), film("night", { lift: { exposure: 3, offset: 0, gamma: 1 } })], seen = new Set<string>();
    for (let seed = 1; seed < 12; seed++) {
      const options = { width: 1920, height: 1080, fps: 30, seconds: 30, wildness: 4, seed, words: [], music: "remix", softer: false } as const;
      const { timeline } = buildHyperTimeline(planHyperEdit(sources, null, options), sources, null, options);
      for (const clip of timeline.tracks.flatMap((track) => track.clips)) for (const [i, one] of clip.effects.entries()) if (one.type === "look-match") {
        const params = one.params as Record<string, unknown>;
        expect(params.fitOf).toContain(clip.mediaId);
        expect(params.clipLook).toBe(i === 0 ? "ab12" : undefined);
        seen.add(clip.mediaId);
      }
    }
    expect([...seen].sort()).toEqual(["day", "night"]);
  });
});
