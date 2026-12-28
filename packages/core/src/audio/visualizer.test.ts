import { describe, expect, it } from "vitest";
import type { Project } from "../types";
import { SoundAnalyzer, setSoundAnalysis, visualizerLevelsAt, VISUALIZER_BANDS } from "./visualizer";

const SR = 48000;
const tone = (hz: number, seconds: number, level = 0.5) =>
  Float32Array.from({ length: seconds * SR }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / SR));
const analyse = (...blocks: [Float32Array, number?][]) => {
  const analyzer = new SoundAnalyzer(SR);
  for (const [block, at] of blocks) analyzer.push([block], at);
  return analyzer.finish();
};
const loudest = (bands: Float32Array) => bands.indexOf(Math.max(...bands));

const clip = (extra = {}) => ({ id: "c", mediaId: "m", trackId: "t", startTime: 2, duration: 2, inPoint: 0, outPoint: 2, volume: 1,
  effects: [], audioEffects: [], keyframes: [], ...extra });
const project = (clipExtra = {}, trackExtra = {}) => ({
  timeline: { tracks: [{ id: "t", type: "audio", clips: [clip(clipExtra)], ...trackExtra }] },
  mediaLibrary: { items: [{ id: "m", blob }] },
}) as unknown as Project;
const blob = new Blob(["x"]);

describe("audio visualizer", () => {
  it("shows low notes on the left and high notes on the right", () => {
    const show = (hz: number) => {
      setSoundAnalysis({ id: "m", blob }, analyse([tone(hz, 2)]));
      return loudest(visualizerLevelsAt(project(), { kind: "bars" }, 3).bands);
    };
    const low = show(100), high = show(5000);
    expect(low).toBeLessThan(VISUALIZER_BANDS * 0.25);
    expect(high).toBeGreaterThan(VISUALIZER_BANDS * 0.7);
  });

  it("moves with the sound, not before or after it", () => {
    setSoundAnalysis({ id: "m", blob }, analyse([new Float32Array(SR)], [tone(400, 1)]));
    const level = (t: number) => Math.max(...visualizerLevelsAt(project(), { kind: "bars" }, t).bands);
    expect(level(2.9)).toBe(0);
    expect(level(3.05)).toBeGreaterThan(0.6);
    expect(level(1.5)).toBe(0);
    expect(level(4.5)).toBe(0);
  });

  it("keeps time through a gap in the file", () => {
    setSoundAnalysis({ id: "m", blob }, analyse([tone(400, 0.5), 0], [tone(400, 0.5), 1.5]));
    const level = (t: number) => Math.max(...visualizerLevelsAt(project(), { kind: "bars" }, t).bands);
    expect(level(3.3)).toBe(0);
    expect(level(3.7)).toBeGreaterThan(0.6);
  });

  it("follows volume, mute and the chosen track", () => {
    setSoundAnalysis({ id: "m", blob }, analyse([tone(400, 2)]));
    const level = (p: Project, trackId?: string) => Math.max(...visualizerLevelsAt(p, { kind: "bars", trackId }, 3).bands);
    expect(level(project({ volume: 0.1 }))).toBeLessThan(level(project()) - 0.2);
    expect(level(project({ volume: 0 }))).toBe(0);
    expect(level(project({}, { muted: true }))).toBe(0);
    expect(level(project(), "t")).toBeGreaterThan(0.6);
  });
});
