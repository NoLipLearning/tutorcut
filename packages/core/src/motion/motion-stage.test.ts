import { describe, expect, it } from "vitest";
import type { MotionAsset } from "./types";
import { sceneHits, STAGE_CAMERA_MOVES } from "./motion-stage-cameras";
import { stageFoldAngles, stageFoldPage, stageLetters, stageLetterWidth, stagePulled, stageSwarmAt, stageVisitAt } from "./motion-stage-acts";
import { buildStage, createStageComposition, rebuildStage, stageAssetIds, STAGE_DETAIL_LOOKS, STAGE_LOOKS, STAGE_PRESETS, stageBend, stageCameraAt, stageDetailAt, stageHitAt, stageItemAt, stageLightAt, stageOf, stagePathAt, stagePick, stageRandom, stageTypeAt, type MotionStage, type StageIngredients, type StagePresetId } from "./motion-stage";

const asset = (id: string, width = 600, height = 900): MotionAsset => ({ id, type: "image", name: id, mediaId: id, width, height });
const given = (extra: Partial<StageIngredients> = {}): StageIngredients => ({ cast: [asset("a"), asset("b")], pictures: [asset("p", 1600, 900), asset("q", 1600, 900)], words: "late night show", seed: 7, duration: 4, width: 1920, height: 1080, ...extra });

describe("ready-made 3D scenes", () => {
  it("every look changes its scene, is remembered, and leaves nothing behind when it is taken off", () => {
    for (const [preset, looks] of Object.entries(STAGE_LOOKS) as [StagePresetId, readonly { id: string }[]][]) {
      const plain = buildStage(preset, given());
      for (const { id } of looks) {
        const stage = buildStage(preset, given({ look: id }));
        expect({ ...stage, recipe: null }, id).not.toEqual({ ...plain, recipe: null });
        expect(stage.recipe?.look).toBe(id);
        expect(JSON.stringify(stage)).not.toMatch(/NaN|null/);
      }
    }
    for (const { id } of STAGE_DETAIL_LOOKS) expect(stageDetailAt(buildStage("deep-collage", given({ detail: id })), 1)?.level).toBe(1);
    expect(stageDetailAt(buildStage("deep-collage", given()), 1)).toBeNull();
  });

  it("solid letters build themselves, stand still in time, and go", () => {
    const item = { id: "x", words: "NOW", position: [0, 0, 0], height: 1, bend: 120, depth: 0.4, type: { lines: 5, enter: 1, leave: 3 } } as const;
    expect(stageTypeAt(item, 0.5).now).toBeLessThan(0);
    expect(stageTypeAt(item, 2)).toMatchObject({ bend: 120, depth: 0.4, fall: 0, out: 0 });
    expect(stageTypeAt(item, 3.46).fall).toBe(1);
  });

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

  it("keeps the projector's wall below white, unless a stronger light is asked for", () => {
    const top = (extra: Partial<StageIngredients>) => stageDetailAt(buildStage("projector-stage", given(extra)), 0);
    expect(top({})).toMatchObject({ power: 0, top: 0.72 });
    expect(top({ look: "cinema", light: 2 })!.top).toBe(0.72);
    expect(top({ detail: "interrogation" })!.top).toBe(1);
    expect(buildStage("giant-and-watcher", given()).detail).toBeUndefined();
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

describe("scenes where the picture comes apart", () => {
  const still = (preset: StagePresetId, extra: Partial<StageIngredients> = {}) => ({ ...buildStage(preset, given(extra)), shake: 0 });

  it("folds paper from one page to the next, and changes a page only while it is hidden", () => {
    expect(stageFoldAngles(6, 0)).toEqual([0, 0, 0, 0, 0, 0]);
    stageFoldAngles(6, 1).forEach((angle) => expect(angle).toBeCloseTo(180));
    stageFoldAngles(6, 3).forEach((angle) => expect(angle).toBeCloseTo(540));
    const half = stageFoldAngles(6, 0.5);
    expect(half[0]).toBeGreaterThan(half[5]);
    for (const angle of stageFoldAngles(6, 0.12)) expect(angle).toBeGreaterThan(8);
    // Whole pages: an even one is seen from the front, an odd one from behind.
    for (const page of [0, 1, 2, 3, 4]) expect(stageFoldPage(page, (page % 2) as 0 | 1)).toBe(page);
    for (const page of [0.9, 1.1]) expect(stageFoldPage(page, 1)).toBe(1);
  });

  it("falls into the chosen point, near things first, and leaves nothing behind", () => {
    const { pull } = still("gravity-collapse", { pointX: 0.2, pointY: 0.8 });
    expect(pull!.to[0]).toBeLessThan(-1);
    const near = [pull!.to[0] + 1, pull!.to[1], pull!.to[2]] as const, far = [pull!.to[0] + 9, pull!.to[1], pull!.to[2]] as const, half = (pull!.start + pull!.end) / 2;
    expect(stagePulled(pull!, near, pull!.start)).toEqual({ at: near, fall: 0 });
    expect(stagePulled(pull!, near, half).fall).toBeGreaterThan(stagePulled(pull!, far, half).fall);
    for (const one of [near, far]) stagePulled(pull!, one, pull!.end).at.forEach((value, k) => expect(value).toBeCloseTo(pull!.to[k]));
  });

  it("sets letters as large as they fit, in the order they are read", () => {
    const rows = stageLetters("one two three", 6, 3, 1.7);
    expect(rows.map((one) => one.letter).join("")).toBe("ONETWOTHREE");
    for (const one of rows) expect(Math.abs(one.x)).toBeLessThan(3);
    expect(stageLetters("  ", 6, 3, 1.7)).toEqual([]);
  });

  it("turns one phrase into the other: same letters move over, and every letter arrives exactly", () => {
    const stage = still("magnetic-alphabet", { words: "listen / silent" }), letters = stage.items.filter((item) => item.id.startsWith("letter-")), roll = (a: number, b: number) => stageRandom(stage.seed, a, b);
    expect(letters.map((item) => item.words).join("")).toBe("SILENT");
    expect(stage.items.some((item) => item.id.startsWith("spare-"))).toBe(false);
    expect([...letters].sort((a, b) => a.position[0] - b.position[0]).map((item) => item.words).join("")).toBe("LISTEN");
    for (const item of letters) {
      expect(stageSwarmAt(stage, item, 0, roll).position).toEqual(item.position);
      expect(stageSwarmAt(stage, item, 4, roll).position).toEqual(item.swarm!.to);
      const before = stageSwarmAt(stage, item, item.swarm!.arrive - 0.001, roll).position;
      before.forEach((value, k) => expect(value).toBeCloseTo(item.swarm!.to[k], 1));
      // The same moment twice, also after another one, is the same place.
      const middle = stageSwarmAt(stage, item, 1.9, roll);
      stageSwarmAt(stage, item, 3, roll);
      expect(stageSwarmAt({ ...stage, items: [...stage.items] }, item, 1.9, roll)).toEqual(middle);
    }
  });

  it("ends the carousel on a photo that fills the frame and stays", () => {
    const stage = still("memory-carousel"), end = stage.items.map((item) => stageVisitAt(item, 4));
    expect(end.filter((value) => value === 1)).toHaveLength(1);
    expect(stage.items.map((item) => stageVisitAt(item, 0)).every((value) => value === 0)).toBe(true);
  });

  it("opens every wall before the camera gets there", () => {
    for (const duration of [1.5, 4, 12]) {
      const stage = still("impossible-room", { duration, cast: [] });
      for (const item of stage.items) {
        if (!item.keys) continue;
        const open = item.keys.at(-1)!.time;
        expect(stageCameraAt(stage, open).position[2]).toBeGreaterThan(item.position[2] - 0.6);
      }
    }
  });

  it("has fewer or more pieces when asked", () => {
    for (const preset of ["reality-accordion", "frame-anatomy", "gravity-collapse"] as const) {
      const parts = (pieces?: number) => still(preset, { pieces }).items.find((item) => item.sheet)!.sheet!.parts;
      expect(parts(0.5)).toBeLessThan(parts()); expect(parts(2)).toBeGreaterThan(parts());
    }
  });
});

describe("pictures and soft light of a scene", () => {
  it("names every picture a scene shows, once: on items, on folded pages and thrown by lights", () => {
    const item = { position: [0, 0, 0] as const, height: 1 };
    expect(stageAssetIds({
      items: [{ ...item, id: "a", assets: ["x", "y"] }, { ...item, id: "b", sheet: { kind: "fold", pages: ["p", "x"] } as never }, { ...item, id: "c" }],
      lights: [{ color: "#fff", strength: 1, position: [0, 1, 0], target: [0, 0, 0], assets: ["l"] }],
    })).toEqual(["x", "y", "p", "l"]);
  });
  it("keeps the soft light when the scene is built again, and leaves it out when it is not asked for", () => {
    const given = { cast: [], pictures: [], seed: 1, duration: 3, width: 1280, height: 720, frameRate: 30 };
    expect(stageOf(createStageComposition("projector-stage", given))?.wash).toBeUndefined();
    const soft = createStageComposition("projector-stage", { ...given, wash: 0.6 });
    expect(stageOf(rebuildStage(soft, { seed: 9 }))?.wash).toBe(0.6);
    expect(stageOf(rebuildStage(soft, { wash: 0 }))?.wash).toBeUndefined();
  });

  it("gives the room a new color at every hit: on the beats, or steadily without any", () => {
    const on = buildStage("mirror-stage", given({ beats: [0.4, 1, 1.6] })), colors = on.hits!.colors, at = (time: number) => stageHitAt(on, time)!;
    expect([0, 0.39, 0.4, 0.99, 1, 3].map((time) => colors.indexOf(at(time).color))).toEqual([0, 0, 1, 1, 2, 3]);
    expect([at(0.2).fresh, at(0.4).fresh, at(3.9).fresh].map((value) => Math.round(value * 10) / 10)).toEqual([0, 1, 0]);
    const steady = buildStage("mirror-stage", given({ beats: [0.4, 1, 1.6], tempo: 0.25 }));
    expect([0, 0.25, 0.5].map((time) => colors.indexOf(stageHitAt(steady, time)!.color))).toEqual([0, 1, 2]);
    expect(stageHitAt(buildStage("disco-title", given()), 1)).toBeNull();
    expect(sceneHits({ duration: 2, beats: [-1, 0.5, 5] })).toEqual([0.5]);
    expect(sceneHits({ duration: 1 })).toEqual([0, 0.5, 1]);
  });

  it.each(STAGE_CAMERA_MOVES.map((one) => one.id))("camera move %s fits a scene, stays above the floor, and is remembered", (camera) => {
    for (const some of [given(), given({ beats: [0, 0.03, 0.5, 1.2, 4] }), given({ duration: 0.2 }), given({ width: 1080, height: 1920 })]) {
      const own = buildStage("mirror-stage", some), stage = buildStage("mirror-stage", { ...some, camera }), times = stage.camera.map((key) => key.time);
      expect(stage.camera).not.toEqual(own.camera);
      expect(JSON.stringify(stage)).not.toMatch(/NaN|null/);
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect([times[0], Math.max(...times) >= some.duration]).toEqual([0, true]);
      for (const key of stage.camera) expect(key.position[1]).toBeGreaterThan(0.3);
      expect(stage.recipe?.camera).toBe(camera);
    }
    const made = createStageComposition("mirror-stage", { ...given({ camera, tempo: 0.7 }), frameRate: 30 });
    expect(stageOf(rebuildStage(made, { words: "other" }))?.recipe).toMatchObject({ camera, tempo: 0.7, words: "other" });
    expect(stageOf(rebuildStage(made, { camera: "" }))?.camera).toEqual(buildStage("mirror-stage", given({ tempo: 0.7 })).camera);
  });

  it("flies through one word after another, with one picture running across the letters of a word", () => {
    const stage = buildStage("letter-flight", given()), first = stage.items.filter((item) => item.id.startsWith("letter-0-")), second = stage.items.filter((item) => item.id.startsWith("letter-1-"));
    expect([first, second].map((items) => items.map((item) => item.name).join(""))).toEqual(["LATE", "NIGHT"]);
    expect([first[0].assets, second[0].assets]).toEqual([["p"], ["q"]]);
    expect(first[0].window![0]).toBeCloseTo(0);
    expect(first[3].window![1]).toBeCloseTo(1);
    for (let i = 1; i < 4; i++) expect(first[i].window![0]).toBeCloseTo(first[i - 1].window![1], 5);
    expect(stageLetterWidth("I")).toBeLessThan(stageLetterWidth("W"));
    // When the camera is at a word, no letter of it is in the way.
    const through = first[0].keys![1].time, camera = stageCameraAt({ ...stage, shake: 0 }, through);
    for (const item of first) { const [x, y] = item.keys![1].position!; expect(Math.hypot(x - camera.position[0], y + item.height / 2 - camera.position[1])).toBeGreaterThan(2.5); }
    expect(stage.items.filter((item) => item.id.startsWith("letter-2-")).every((item) => !item.keys)).toBe(true);
  });
});

describe("a camera path from another video", () => {
  const stage = { path: [{ time: 0 }, { time: 1, zoom: 2, x: 0.2, y: -0.1, turn: 30 }] } as unknown as MotionStage;
  it("glides between its keys and holds the last one", () => {
    expect(stagePathAt(stage, 0.5)).toEqual({ zoom: 1.5, x: 0.1, y: -0.05, turn: 15 });
    expect(stagePathAt(stage, 9)).toEqual({ zoom: 2, x: 0.2, y: -0.1, turn: 30 });
    expect(stagePathAt({ ...stage, path: [] }, 0.5)).toBeNull();
  });
});
