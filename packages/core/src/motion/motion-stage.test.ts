import { describe, expect, it } from "vitest";
import type { MotionAsset } from "./types";
import { buildStage, createStageComposition, rebuildStage, STAGE_PRESETS, stageBend, stageCameraAt, stageItemAt, stageLightAt, stageOf, stagePick, type StageIngredients } from "./motion-stage";

const asset = (id: string, width = 600, height = 900): MotionAsset => ({ id, type: "image", name: id, mediaId: id, width, height });
const given = (extra: Partial<StageIngredients> = {}): StageIngredients => ({ cast: [asset("a"), asset("b")], pictures: [asset("p", 1600, 900), asset("q", 1600, 900)], words: "late night show", seed: 7, duration: 4, width: 1920, height: 1080, ...extra });

describe("ready-made 3D scenes", () => {
  it.each(STAGE_PRESETS.map((one) => one.id))("%s is the same for the same seed, and is built from whatever there is", (preset) => {
    expect(buildStage(preset, given())).toEqual(buildStage(preset, given()));
    for (const some of [given({ cast: [], pictures: [], words: "" }), given({ cast: [asset("a")], pictures: [] }), given({ width: 1080, height: 1920 })]) {
      const stage = buildStage(preset, some), ids = new Set([...some.cast, ...some.pictures].map((one) => one.id));
      expect(stage.camera.length).toBeGreaterThan(1);
      expect(new Set(stage.items.map((item) => item.id)).size).toBe(stage.items.length);
      expect(JSON.stringify(stage)).not.toMatch(/NaN|null/);
      for (const used of [...stage.items, ...stage.lights].flatMap((one) => one.assets ?? [])) expect(ids.has(used)).toBe(true);
    }
  });

  it("moves the camera and the items between their keys and then holds still", () => {
    const stage = { ...buildStage("deep-collage", given()), shake: 0, camera: [
      { time: 0, position: [0, 0, 10], target: [0, 0, 0], fov: 40 }, { time: 2, position: [4, 0, 10], target: [0, 0, 0], fov: 60, ease: "linear" },
    ] } as const;
    expect(stageCameraAt(stage, 1).position[0]).toBeCloseTo(2);
    expect(stageCameraAt(stage, 1).fov).toBeCloseTo(50);
    expect(stageCameraAt(stage, 99)).toEqual(stageCameraAt(stage, 2));
    const item = { id: "x", position: [0, 0, 0], height: 1, move: { to: [0, 2, 0], start: 1, end: 2, ease: "linear" } } as const;
    expect([0, 1.5, 9].map((time) => stageItemAt(stage, item, time).position[1])).toEqual([0, 1, 2]);
  });

  it("bends words into an arc without making them longer, and waves them over time", () => {
    const item = { id: "x", position: [0, 0, 0], height: 1, bend: 180, arch: 0.5 } as const, at = (u: number, time = 0) => stageBend(item, u, time);
    let long = 0;
    for (let i = 0; i < 100; i++) { const a = at(i / 100 - 0.5), b = at((i + 1) / 100 - 0.5); long += Math.hypot(b[0] - a[0], b[2] - a[2]); }
    expect(long).toBeCloseTo(1, 3);
    expect(at(0)).toEqual([0, 0.5, 0]);
    expect(at(0.5)[2]).toBeGreaterThan(0.3);
    expect(at(0.5)[1]).toBeCloseTo(0);
    const waving = { ...item, wave: 0.1 };
    expect(stageBend(waving, 0.2, 0)[1]).not.toBeCloseTo(stageBend(waving, 0.2, 0.3)[1]);
  });

  it("puts every word on a few rows", () => {
    const rows = (words: string, width = 1920) => buildStage("bent-words", given({ words, width })).items.flatMap((one) => one.words ?? []);
    expect(rows("please stop watching that right now")).toEqual(["please stop", "watching that", "right now"]);
    expect(rows("wake up", 600)).toEqual(["wake", "up"]);
    const long = "one two three four five six seven eight nine ten eleven twelve thirteen";
    expect(rows(long)).toHaveLength(3);
    expect(rows(long).join(" ")).toBe(long);
  });

  it("splits bent words into the lines asked for, and gives the letters a color", () => {
    const rows = (lines: number) => buildStage("bent-words", given({ words: "one two three four five six", lines })).items.filter((one) => one.words !== undefined);
    expect(rows(1).map((one) => one.words)).toEqual(["one two three four five six"]);
    expect(rows(2)).toHaveLength(2);
    expect(rows(6)).toHaveLength(6);
    expect(buildStage("bent-words", given({ words: "hi", letters: "#ff00aa" })).items.find((one) => one.words)?.color).toBe("#ff00aa");
    expect(rows(1)[0].color).toBe("#ffffff");
  });

  it("lets a strong flicker go nearly dark and far too bright", () => {
    const stage = buildStage("projector-stage", given({ every: 1 })), full = { ...stage, lights: [{ ...stage.lights[0], strength: 1, flicker: 1, flickerEvery: 1 }] };
    const levels = Array.from({ length: 200 }, (_, frame) => stageLightAt(full, 0, frame));
    expect(Math.min(...levels)).toBeLessThan(0.1);
    expect(Math.max(...levels)).toBeGreaterThan(2);
  });

  it("goes through every picture before one comes back, never twice in a row", () => {
    const shown = Array.from({ length: 12 }, (_, step) => stagePick(4, step, 5));
    expect(new Set(shown.slice(0, 4)).size).toBe(4);
    shown.forEach((one, i) => { if (i) expect(one).not.toBe(shown[i - 1]); });
  });

  it("flickers a light by frame, not by time of day", () => {
    const stage = buildStage("projector-stage", given()), run = () => Array.from({ length: 20 }, (_, frame) => stageLightAt(stage, 0, frame));
    expect(run()).toEqual(run());
    expect(new Set(run()).size).toBeGreaterThan(3);
  });

  it("is built again from its own recipe with one thing changed", () => {
    const made = createStageComposition("disco-title", { ...given(), frameRate: 30 }), stage = stageOf(made)!;
    expect(stageOf(rebuildStage(made, {}))).toEqual(stage);
    const said = rebuildStage(made, { words: "hello" });
    expect(stageOf(said)!.items.filter((item) => item.words).map((item) => item.words)).toEqual(["HELLO"]);
    expect(stageOf(said)!.seed).toBe(stage.seed);
    const moved = rebuildStage(made, { preset: "projector-stage", pictures: [asset("z")], light: 0.5, duration: 9 }), next = stageOf(moved)!;
    expect(moved.assets.map((one) => one.id).sort()).toEqual(["a", "b", "z"]);
    expect(next.lights[0].assets).toEqual(["z"]);
    expect(next.lights[0].strength).toBe(buildStage("projector-stage", given()).lights[0].strength / 2);
    expect([moved.duration, next.camera.at(-1)!.time]).toEqual([9, 9]);
  });
});
