import { describe, expect, it } from "vitest";
import { buildHyperTimeline, listenToMusic, mergeHyperTimeline, planHyperEdit, type HyperMoment, type HyperMusic, type HyperOptions, type HyperPlan, type HyperSource } from "./hyper-auto-edit";
import { hyperSceneComposition } from "./hyper-scene-build";

const moment = (time: number, more: Partial<HyperMoment> = {}): HyperMoment => ({ time, score: 0.4 + ((time * 7) % 5) / 10, brightness: 0.35 + ((time * 13) % 4) / 10, ...more });
const person = { x: 0.5, y: 0.35, area: 0.3, clean: true };
const video = (id: string, duration: number, more: Partial<HyperMoment> = {}): HyperSource =>
  ({ mediaId: id, kind: "video", duration, width: 1920, height: 1080, moments: Array.from({ length: Math.floor(duration) }, (_, i) => moment(i + 0.5, more)) });
const photo = (id: string, i: number): HyperSource => ({ mediaId: id, kind: "image", duration: 0, width: 1200, height: 1600, moments: [moment(i)] });
const song: HyperMusic = { mediaId: "song", duration: 90, hits: Array.from({ length: 180 }, (_, i) => ({ time: i * 0.5, strength: i % 4 === 0 ? 0.9 : 0.4 })), bars: Array.from({ length: 45 }, (_, i) => i * 2), rise: 40 };
const options: HyperOptions = { width: 1920, height: 1080, fps: 30, seconds: 30, wildness: 4, seed: 5, words: ["one", "two words", "three", "the end"], music: "remix", softer: false };
const mixed = [...Array.from({ length: 5 }, (_, i) => video(`v${i}`, 6 + i, i % 2 ? { person } : { light: { x: 0.7, y: 0.2 } })), ...Array.from({ length: 5 }, (_, i) => photo(`p${i}`, i))];

/** Every frame is covered exactly once, and nothing is read from outside its file. */
function check(plan: HyperPlan, sources: readonly HyperSource[]) {
  let at = 0;
  for (const shot of plan.shots) {
    expect(shot.start).toBe(at);
    at += shot.frames;
    const main = shot.pieces.filter((piece) => piece.layer === "main");
    let inside = shot.start;
    for (const piece of main) {
      expect(piece.start).toBe(inside);
      expect(piece.frames).toBeGreaterThan(0);
      inside += piece.frames;
      const source = sources[piece.source];
      expect(piece.from).toBeGreaterThanOrEqual(0);
      if (source.kind === "video") expect(piece.from + (piece.frames / 30) * piece.speed).toBeLessThanOrEqual(source.duration + 1e-6);
    }
    if (main.length) expect(inside).toBe(shot.start + shot.frames);
  }
  expect(at).toBe(plan.frames);
}

const cases: [string, HyperSource[], HyperMusic | null][] = [
  ["one talking clip with its own sound", [video("talk", 60, { person })], { ...song, mediaId: "talk", duration: 60, bars: [], rise: null }],
  ["ten mixed clips and a song", mixed, song],
  ["photos only", mixed.slice(5), song],
  ["one photo and no sound", [photo("p", 1)], null],
  ["dark footage", [video("dark", 20, { brightness: 0.06, score: 0.1 })], song],
  ["nobody in the picture", mixed.filter((source) => !source.moments[0].person), song],
  ["a song with no clear beat", mixed, { ...song, hits: [], bars: [], rise: null }],
  ["a song shorter than asked for", mixed, { ...song, duration: 12, rise: 6 }],
  ["very short clips", [video("a", 1), video("b", 1.4)], song],
];

describe("planning a Hyperjumper edit", () => {
  it.each(cases)("fills the whole video: %s", (_name, sources, music) => {
    for (const wildness of [1, 3, 5]) for (const seed of [1, 2, 3]) for (const softer of [false, true]) {
      const plan = planHyperEdit(sources, music, { ...options, wildness, seed, softer });
      check(plan, sources);
      if (softer) expect(plan.flashesPerSecond).toBeLessThanOrEqual(3);
      const { timeline } = buildHyperTimeline(plan, sources, music?.mediaId ?? null, options);
      for (const track of timeline.tracks) for (const [i, clip] of track.clips.entries()) {
        if (i) expect(clip.startTime).toBeGreaterThanOrEqual(track.clips[i - 1].startTime + track.clips[i - 1].duration - 1e-6);
      }
      for (const track of timeline.tracks) for (const cut of track.transitions) {
        const a = track.clips.find((clip) => clip.id === cut.clipAId)!, b = track.clips.find((clip) => clip.id === cut.clipBId)!;
        expect(cut.duration / 2).toBeLessThanOrEqual(Math.min(a.duration, b.duration) + 1e-6);
        expect(a.startTime + a.duration).toBeCloseTo(b.startTime);
      }
    }
  });

  it("gives the same video for the same seed and another one for a new seed", () => {
    expect(planHyperEdit(mixed, song, options)).toEqual(planHyperEdit(mixed, song, options));
    expect(planHyperEdit(mixed, song, { ...options, seed: 6 })).not.toEqual(planHyperEdit(mixed, song, options));
  });

  it("changes one shot and keeps the timing of the rest", () => {
    const before = planHyperEdit(mixed, song, options), after = planHyperEdit(mixed, song, { ...options, shotSeeds: { 3: 999 } });
    expect(after.shots.map((shot) => [shot.start, shot.frames])).toEqual(before.shots.map((shot) => [shot.start, shot.frames]));
    expect(after.shots.slice(0, 3)).toEqual(before.shots.slice(0, 3));
    expect(after.shots[3]).not.toEqual(before.shots[3]);
  });

  it("is as fast as the videos it follows, and calm when asked", () => {
    const speed = (wildness: number) => [1, 2, 3, 4, 5, 6].reduce((sum, seed) => sum + planHyperEdit(mixed, song, { ...options, wildness, seed }).changesPerSecond, 0) / 6;
    expect(speed(5)).toBeGreaterThan(4);
    expect(speed(5)).toBeLessThan(7.5);
    expect(speed(1)).toBeGreaterThan(0.8);
    expect(speed(1)).toBeLessThan(2.4);
  });

  it("never puts the same look on two quick changes in a row, and keeps every main shot readable", () => {
    for (let seed = 1; seed < 20; seed++) for (const shot of planHyperEdit(mixed, song, { ...options, wildness: 5, seed }).shots) {
      if (shot.role !== "burst") {
        const longest = Math.max(0, ...shot.pieces.map((piece) => piece.frames));
        if (shot.pieces.length) expect(longest).toBeGreaterThanOrEqual(12);
        continue;
      }
      const looks = shot.pieces.filter((piece) => piece.layer === "main").map((piece) => piece.looks[0]?.type);
      looks.forEach((look, i) => { if (i && look && look !== "hyper-projector") expect(look).not.toBe(looks[i - 1]); });
    }
  });

  it("puts the drop on the song's rise and keeps every remixed slice in step with the picture", () => {
    const plan = planHyperEdit(mixed, song, options), full = plan.sounds.find((sound) => sound.sound === "blown")!;
    expect(full.start).toBeCloseTo(plan.dropFrame / 30, 1);
    expect(full.from).toBeCloseTo(40, 0);
    expect(plan.sounds.some((sound, i) => i && sound.start - plan.sounds[i - 1].start - plan.sounds[i - 1].duration > 0.1)).toBe(true);
    // Whatever repeats, the music is back where it belongs afterwards.
    const last = plan.sounds[plan.sounds.length - 1], offset = full.from - full.start * 1.25;
    expect(last.from - last.start * 1.25).toBeCloseTo(offset, 4);
  });

  it("keeps a talking clip in step with its own voice, and never repitches it", () => {
    const talk = [video("talk", 60, { person })], plan = planHyperEdit(talk, { ...song, mediaId: "talk", duration: 60 }, { ...options, music: "remix" });
    expect(plan.sounds).toHaveLength(1);
    const offset = plan.sounds[0].from;
    for (const shot of plan.shots) for (const piece of shot.pieces) expect(piece.from).toBeCloseTo(offset + piece.start / 30, 5);
  });
});

describe("3D scenes in an edit", () => {
  const figure = (id: string) => ({ mediaId: `${id}-cut`, width: 500, height: 1200 });
  const people = mixed.map((source, i) => (i % 3 ? source : { ...source, figure: figure(source.mediaId) }));
  const kinds: [string, HyperSource[]][] = [["people and pictures", people], ["nobody cut out", mixed], ["photos only", mixed.slice(5)], ["one person", [{ ...video("talk", 60, { person }), figure: figure("talk") }]]];

  it.each(kinds)("fills the whole video, with a few scenes that only use what is there: %s", (_name, sources) => {
    for (const seed of [1, 2, 3, 4, 5, 6]) for (const softer of [false, true]) for (const wildness of [1, 4]) {
      const plan = planHyperEdit(sources, song, { ...options, seed, softer, wildness, scenes: true }), scenes = plan.shots.filter((shot) => shot.scene);
      check(plan, sources);
      expect(scenes.length).toBeGreaterThan(1);
      expect(scenes.length).toBeLessThan(8);
      if (softer) expect(plan.flashesPerSecond).toBeLessThanOrEqual(3);
      for (const [i, shot] of plan.shots.entries()) {
        if (!shot.scene) continue;
        expect(shot.pieces).toHaveLength(0);
        expect(plan.shots[i + 1]?.scene).toBeUndefined();
        expect(plan.shots[i + 1]?.cut ?? null).toBeNull();
        expect(shot.frames).toBeGreaterThan(40);
        for (const one of shot.scene.cast) expect(sources[one].figure).toBeDefined();
        if (shot.scene.preset === "projector-stage") expect(shot.scene.cast.length && shot.scene.pictures.length).toBeTruthy();
        const made = hyperSceneComposition(shot.scene, sources, shot.frames / 30, options), here = new Set(sources.flatMap((source) => [source.mediaId, source.figure?.mediaId]));
        for (const asset of made.assets) expect(here.has(asset.mediaId)).toBe(true);
      }
      const built = buildHyperTimeline(plan, sources, "song", options), main = built.timeline.tracks.find((track) => track.name === "Hyperjumper pictures")!;
      expect(built.scenes).toHaveLength(scenes.length);
      main.clips.forEach((clip, i) => { if (i) expect(clip.startTime).toBeCloseTo(main.clips[i - 1].startTime + main.clips[i - 1].duration, 5); });
    }
  });

  it("has a scene in nearly every short edit too", () => {
    const count = (words: string[]) => Array.from({ length: 30 }, (_, seed) => planHyperEdit(people, song, { ...options, words, seconds: 10, seed: seed + 1, scenes: true })).filter((plan) => plan.shots.some((shot) => shot.scene)).length;
    expect(count(["hey", "the end"])).toBe(30);
    expect(count([])).toBeGreaterThan(20);
  });

  it("says every title, in the scene or over it", () => {
    for (let seed = 1; seed < 15; seed++) {
      const { shots } = planHyperEdit(people, song, { ...options, seed, scenes: true });
      expect(new Set(shots.flatMap((shot) => [shot.scene?.words, shot.words?.text]).filter(Boolean))).toEqual(new Set(options.words));
      for (const shot of shots) if (shot.scene?.words) expect(shot.words).toBeNull();
    }
  });

  it("does not change an edit without them, or one whose material makes none", () => {
    expect(planHyperEdit(people, song, { ...options, scenes: false })).toEqual(planHyperEdit(mixed, song, options));
    expect(planHyperEdit([], song, { ...options, scenes: true }).shots).toHaveLength(0);
  });

  it("keeps the scene of a locked shot and brings a new one for the others", () => {
    const make = (shotSeeds: Record<number, number>) => planHyperEdit(people, song, { ...options, scenes: true, shotSeeds }), old = make({}), at = old.shots.filter((shot) => shot.scene).map((shot) => shot.index);
    const fresh = buildHyperTimeline(make(Object.fromEntries(old.shots.map((shot) => [shot.index, 900 + shot.index]))), people, "song", options), before = buildHyperTimeline(old, people, "song", options);
    const merged = mergeHyperTimeline(before, fresh, new Set([at[0]]));
    expect(merged.scenes).toHaveLength(at.length - 1);
    const clips = merged.timeline.tracks.flatMap((track) => track.clips).map((clip) => clip.id);
    expect(clips).toContain(before.scenes![0].clipId);
  });
});

describe("a new version that keeps some shots", () => {
  it("swaps only the shots it should, and joins them up again", () => {
    const make = (seeds: Record<number, number>) => buildHyperTimeline(planHyperEdit(mixed, song, { ...options, shotSeeds: seeds }), mixed, "song", options);
    const old = make({}), fresh = make(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i, 500 + i]))), keep = new Set([0, 2, 5]);
    const { timeline, textClips } = mergeHyperTimeline(old, fresh, keep);
    const main = timeline.tracks.find((track) => track.name === "Hyperjumper pictures")!, before = old.timeline.tracks.find((track) => track.name === main.name)!;
    for (const shot of keep) expect(main.clips.filter((clip) => clip.metadata?.hyperShot === shot)).toEqual(before.clips.filter((clip) => clip.metadata?.hyperShot === shot));
    expect(main.clips).not.toEqual(before.clips);
    main.clips.forEach((clip, i) => {
      expect(clip.trackId).toBe(main.id);
      if (i) expect(clip.startTime).toBeCloseTo(main.clips[i - 1].startTime + main.clips[i - 1].duration, 5);
    });
    const ids = new Set(main.clips.map((clip) => clip.id));
    for (const cut of main.transitions) expect(ids.has(cut.clipAId) && ids.has(cut.clipBId!)).toBe(true);
    const tracks = new Set(timeline.tracks.map((track) => track.id));
    for (const text of textClips) expect(tracks.has(text.trackId)).toBe(true);
  });
});

describe("listening to a song", () => {
  const rate = 8000;
  const drums = (gain: (at: number) => number, seconds = 16) => Float32Array.from({ length: rate * seconds }, (_, i) => {
    const at = i / rate, since = at % 0.5;
    return gain(at) * Math.exp(-since * 25) * Math.sin(2 * Math.PI * 70 * since);
  });
  it("finds the hits and the biggest rise", () => {
    const { hits, rise } = listenToMusic(drums((at) => (at < 8 ? 0.12 : 0.9)), rate);
    const strong = hits.filter((hit) => hit.time > 7.9);
    expect(strong.length).toBeGreaterThan(12);
    for (const hit of strong) expect(Math.min(hit.time % 0.5, 0.5 - (hit.time % 0.5))).toBeLessThan(0.04);
    expect(rise).toBeCloseTo(8, 0);
  });
  it("does not make up a beat for silence or a steady tone", () => {
    expect(listenToMusic(new Float32Array(rate * 5), rate).hits).toHaveLength(0);
    const tone = Float32Array.from({ length: rate * 5 }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 220 * i) / rate));
    expect(listenToMusic(tone, rate).hits.length).toBeLessThan(3);
  });
});
