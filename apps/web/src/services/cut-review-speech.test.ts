import "../test/install-local-storage-mock";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, Subtitle, Track } from "@openreel/core";
import { LevelMeter, type SoundLevels } from "@openreel/core/audio/speech-pauses";
import { useCutReviewStore } from "../stores/cut-review-store";
import { useProjectStore } from "../stores/project-store";
import { getSpeechSettings, saveSpeechSettings } from "./speech-settings";

const { measure, transcribe } = vi.hoisted(() => ({ measure: vi.fn(), transcribe: vi.fn() }));
vi.mock("@openreel/core/audio/speech-pauses", async (original) => ({ ...(await original<object>()), measureSoundLevels: measure }));
vi.mock("./source-transcripts/transcribe", () => ({ transcribeMediaTracked: transcribe }));
vi.mock("../stores/source-transcript-store", () => ({ getSourceTranscriptStore: () => ({ getState: () => ({ refresh: async () => ({ record: null }), adopt: async () => undefined }) }) }));
import { applyReview, onTimeline, startFillerReview, writeTranscript } from "./cut-review";
import { linesFromWords } from "../components/editor/inspector/useAutoCaptions";

/** Words at 0–1 s, "Um" at 2–3 s, words from 3.4 s; quiet in between. */
const talk = (): SoundLevels => {
  const meter = new LevelMeter(), data = new Float32Array(5 * 8000);
  for (let i = 0; i < data.length; i++) {
    const at = i / 8000;
    data[i] = ((at >= 1 && at < 2) || (at >= 3 && at < 3.4) ? 0.002 : 0.3) * Math.sin(i * 1.3);
  }
  meter.add([data], 8000, 0);
  return meter.levels();
};
const WORDS: [string, number, number][] = [["Hello", 0.1, 0.5], ["there.", 0.5, 1], ["Um,", 2.2, 2.7], ["I", 3.4, 3.6], ["like", 3.6, 4], ["it.", 4, 4.6]];
const cues = (words = WORDS): Subtitle[] => [{ id: "c", text: words.map(([text]) => text).join(" "), startTime: words[0][1], endTime: words[words.length - 1][2], words: words.map(([text, startTime, endTime]) => ({ text, startTime, endTime })) } as Subtitle];
const makeClip = (extra: Partial<Clip> = {}): Clip => ({
  id: "v", trackId: "picture", mediaId: "talk", startTime: 10, duration: 5, inPoint: 0, outPoint: 5, volume: 1, effects: [], audioEffects: [], keyframes: [],
  transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1 }, ...extra,
});
const project = () => useProjectStore.getState().project;
const load = (clip = makeClip()) => {
  const base = project();
  useProjectStore.setState({ hasOpenProject: true, project: {
    ...base,
    mediaLibrary: { items: [{ id: "talk", name: "talk", type: "video", blob: new Blob(["talk"]), metadata: { duration: 5, width: 640, height: 360, frameRate: 30, codec: "", sampleRate: 48000, channels: 2, fileSize: 1 } }] } as never,
    timeline: { ...base.timeline, duration: 15, tracks: [{ id: "picture", type: "video", name: "picture", clips: [clip], transitions: [], locked: false, hidden: false, muted: false, solo: false } as Track] },
  } });
};

beforeEach(() => {
  localStorage.clear();
  measure.mockReset().mockImplementation(async () => talk());
  transcribe.mockReset().mockImplementation(async () => cues());
  useCutReviewStore.getState().close();
  useProjectStore.getState().createNewProject("Speech");
  load();
});

describe("filler words", () => {
  it("cuts a hesitation from pause to pause, and leaves a word that can be meant for the person to decide", async () => {
    await startFillerReview("v");
    const { cuts, kind } = useCutReviewStore.getState().review!;
    expect(kind).toBe("fillers");
    expect(cuts.map((cut) => [cut.text, cut.on])).toEqual([["Um,", true], ["like", false]]);
    // The model said 2.2–2.7; the sound itself lasts from 2 to 3.
    expect(cuts[0].start).toBeLessThanOrEqual(12.01);
    expect(cuts[0].start).toBeGreaterThan(11);
    expect(cuts[0].end).toBeGreaterThanOrEqual(12.99);
    expect(cuts[0].end).toBeLessThan(13.41);
    expect(applyReview().success).toBe(true);
    expect(project().timeline.tracks[0].clips).toHaveLength(2);
    await useProjectStore.getState().undo();
    expect(project().timeline.tracks[0].clips).toHaveLength(1);
  });

  it("listens to a clip once, and again in another language", async () => {
    await startFillerReview("v");
    await startFillerReview("v");
    expect(transcribe).toHaveBeenCalledTimes(1);
    saveSpeechSettings({ language: "de" });
    await startFillerReview("v");
    expect(transcribe).toHaveBeenCalledTimes(2);
    expect(transcribe.mock.lastCall![1]).toMatchObject({ language: "de" });
  });

  it("opens no review when there is nothing to cut", async () => {
    transcribe.mockResolvedValue(cues(WORDS.slice(0, 2)));
    await startFillerReview("v");
    expect(useCutReviewStore.getState().review).toBeNull();
  });
});

describe("writing down what is said", () => {
  it("keeps every word with its own time on the timeline, out of the picture, as one undo step", async () => {
    load(makeClip({ inPoint: 2, duration: 3 }));
    expect(await writeTranscript()).toEqual({ success: true });
    const said = project().timeline.subtitles;
    expect(said.every((cue) => cue.hidden && cue.captionTrackId === "Speech")).toBe(true);
    const words = said.flatMap((cue) => cue.words!);
    // The clip starts two seconds into its file.
    expect(words.map((word) => word.text)).toEqual(["Um,", "I", "like", "it."]);
    expect(words[1].startTime).toBeCloseTo(11.4, 1);
    // A second time replaces the first.
    await writeTranscript();
    expect(project().timeline.subtitles).toHaveLength(said.length);
    await useProjectStore.getState().undo();
    await useProjectStore.getState().undo();
    expect(project().timeline.subtitles).toHaveLength(0);
  });

  it("says so when nobody speaks", async () => {
    transcribe.mockResolvedValue([]);
    expect(await writeTranscript()).toMatchObject({ success: false, message: "No speech was heard in this clip." });
  });
});

describe("parts of a file on the timeline", () => {
  it("follows the speed of the clip and leaves out what it does not play", () => {
    const [before, inside] = onTimeline(makeClip({ inPoint: 1, outPoint: 5, duration: 2, speed: 2 } as Partial<Clip>), [{ start: 0, end: 0.5 }, { start: 2, end: 3 }]);
    expect(before).toBeNull();
    expect(inside!.start).toBeCloseTo(10.5, 1);
    expect(inside!.end).toBeCloseTo(11, 1);
  });
});

describe("speech settings and caption lines", () => {
  it("remembers the choice and falls back on anything unknown", () => {
    const { model } = getSpeechSettings();
    expect(getSpeechSettings().language).toBe("en");
    saveSpeechSettings({ language: "fr" });
    expect(getSpeechSettings()).toEqual({ model, language: "fr" });
    localStorage.setItem("tutorcut-speech", '{"model":"nope","language":7}');
    expect(getSpeechSettings()).toEqual({ model, language: "en" });
  });

  it("starts each line with its first word and ends it with its last, unless the next follows at once", () => {
    const words = WORDS.map(([text, start, end]) => ({ text, start, end }));
    expect(linesFromWords(words, 2)).toEqual([
      { text: "Hello there.", startTime: 0.1, endTime: 1 },
      { text: "Um, I", startTime: 2.2, endTime: 3.6 },
      { text: "like it.", startTime: 3.6, endTime: 4.6 },
    ]);
  });
});
