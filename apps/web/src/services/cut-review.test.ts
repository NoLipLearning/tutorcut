import "../test/install-local-storage-mock";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, Track } from "@openreel/core";
import { LevelMeter, type SoundLevels } from "@openreel/core/audio/speech-pauses";
import { useCutReviewStore } from "../stores/cut-review-store";
import { useProjectStore } from "../stores/project-store";

const measure = vi.hoisted(() => vi.fn());
vi.mock("@openreel/core/audio/speech-pauses", async (original) => ({ ...(await original<object>()), measureSoundLevels: measure }));
import { applyReview, countPauses, openReview, retuneSilences, startSilenceReview } from "./cut-review";

/** Talking with a pause at 1–2 s and one at 3–3.4 s, in four seconds of file. */
const talk = (): SoundLevels => {
  const meter = new LevelMeter(), data = new Float32Array(4 * 8000);
  for (let i = 0; i < data.length; i++) {
    const at = i / 8000;
    data[i] = ((at >= 1 && at < 2) || (at >= 3 && at < 3.4) ? 0.002 : 0.3) * Math.sin(i * 1.3);
  }
  meter.add([data], 8000, 0);
  return meter.levels();
};
const makeClip = (id: string, trackId: string, extra: Partial<Clip> = {}): Clip => ({
  id, trackId, mediaId: "talk", startTime: 10, duration: 4, inPoint: 0, outPoint: 4, volume: 1, effects: [], audioEffects: [], keyframes: [],
  transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1 }, ...extra,
});
const makeTrack = (id: string, type: Track["type"], clips: Clip[]): Track => ({ id, type, name: id, clips, transitions: [], locked: false, hidden: false, muted: false, solo: false });
const project = () => useProjectStore.getState().project;
const lie = (trackId: string) => project().timeline.tracks.find((track) => track.id === trackId)!.clips.map((clip) => [clip.startTime, clip.duration].map((n) => Math.round(n * 100) / 100));
const cuts = () => useCutReviewStore.getState().review?.cuts.map((cut) => [cut.start, cut.end].map((n) => Math.round(n * 10) / 10));

beforeEach(() => {
  measure.mockReset().mockImplementation(async () => talk());
  useCutReviewStore.getState().close();
  useProjectStore.getState().createNewProject("Cut review");
  const base = project();
  useProjectStore.setState({
    hasOpenProject: true,
    project: {
      ...base,
      mediaLibrary: { items: ["talk", "song"].map((id) => ({ id, name: id, type: "audio", blob: new Blob([id]), metadata: { duration: 20, width: 0, height: 0, frameRate: 0, codec: "", sampleRate: 48000, channels: 2, fileSize: 1 } })) } as never,
      timeline: { ...base.timeline, duration: 20, tracks: [
        makeTrack("picture", "video", [makeClip("v", "picture")]),
        makeTrack("voice", "audio", [makeClip("a", "voice", { metadata: { separatedFromClipId: "v" } })]),
        makeTrack("music", "audio", [makeClip("m", "music", { mediaId: "song", startTime: 0, duration: 20, outPoint: 20 })]),
      ] },
    },
  });
});

describe("cut review", () => {
  it("proposes the silences and changes nothing until they are cut, then in one undo step", async () => {
    const before = JSON.stringify(project().timeline.tracks);
    await startSilenceReview("a");
    expect(cuts()).toEqual([[11.1, 11.9]]);
    expect(JSON.stringify(project().timeline.tracks)).toBe(before);
    expect(useProjectStore.getState().canUndo()).toBe(false);

    const outcome = applyReview();
    expect(outcome.message).toBeUndefined();
    expect(outcome.removed).toBeCloseTo(0.8, 1);
    expect(lie("voice")).toEqual(lie("picture"));
    expect(lie("voice")).toEqual([[10, 1.1], [11.1, 2.1]]);
    // Music under the talking plays on.
    expect(lie("music")).toEqual([[0, 20]]);
    expect(useCutReviewStore.getState()).toMatchObject({ review: null, ended: "cut" });
    await useProjectStore.getState().undo();
    expect(JSON.stringify(project().timeline.tracks)).toBe(before);
  });

  it("finds the cuts again when a setting moves, and keeps what was kept by hand", async () => {
    await startSilenceReview("a");
    useCutReviewStore.getState().change(useCutReviewStore.getState().review!.cuts[0].id, { on: false });
    retuneSilences({ minSilenceDuration: 0.3 });
    expect(useCutReviewStore.getState().review!.cuts.map((cut) => cut.on)).toEqual([false, true]);
    applyReview();
    expect(lie("voice")).toEqual([[10, 3.1], [13.1, 0.7]]);
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it("cuts music too when asked", async () => {
    await startSilenceReview("a");
    expect(useCutReviewStore.getState().review!.leaveTrackIds).toEqual(["music"]);
    useCutReviewStore.getState().toggleTrack("music");
    applyReview();
    expect(lie("music")).toEqual([[0, 11.1], [11.1, 8.1]]);
  });

  it("refuses to cut a timeline that changed since", async () => {
    await startSilenceReview("a");
    const moved = project();
    useProjectStore.setState({ project: { ...moved, timeline: { ...moved.timeline, tracks: moved.timeline.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => ({ ...clip, startTime: clip.startTime + 1 })) })) } } });
    const before = JSON.stringify(project().timeline.tracks);
    expect(applyReview()).toMatchObject({ success: false, message: "The timeline changed. Look for the cuts again." });
    expect(JSON.stringify(project().timeline.tracks)).toBe(before);
  });

  it("never lets two cuts overlap or turn inside out", () => {
    openReview("fillers", [{ id: "b", start: 13, end: 13.5, on: true }, { id: "a", start: 11, end: 11.5, on: true }]);
    const { change } = useCutReviewStore.getState();
    change("a", { end: 20 });
    change("b", { start: 5 });
    change("b", { end: 1 });
    expect(cuts()).toEqual([[11, 13], [13, 13]]);
    expect(useCutReviewStore.getState().review!.cuts[1].end).toBeGreaterThan(13);
  });

  it("stops listening when cancelled, even if the sound arrives later", async () => {
    let finish!: (levels: SoundLevels) => void;
    measure.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const work = startSilenceReview("a");
    await vi.waitFor(() => expect(useCutReviewStore.getState().listening?.clipId).toBe("a"));
    useCutReviewStore.getState().close();
    finish(talk());
    await work;
    expect(useCutReviewStore.getState().review).toBeNull();
  });

  it("measures a clip that plays twice as fast as it is heard", async () => {
    const base = project();
    useProjectStore.setState({ project: { ...base, timeline: { ...base.timeline, tracks: [makeTrack("voice", "audio", [makeClip("a", "voice", { speed: 2, duration: 2 })])] } } });
    await startSilenceReview("a");
    retuneSilences({ minSilenceDuration: 0.4 });
    expect(cuts()).toEqual([[10.6, 10.9]]);
  });

  it("counts pauses for the recipe card without opening anything", async () => {
    expect(await countPauses("a")).toBe(1);
    expect(useCutReviewStore.getState().review).toBeNull();
  });
});
