import { describe, expect, it } from "vitest";
import type { Clip, Project } from "../types";
import { applyTimelineToolEdits } from "./timeline-tool-edit";
import { prepareClipSplit } from "./clip-fragments";
import { planStitch } from "./stitch";
import { captureProperties, planPasteProperties } from "./clip-properties";
import { planHoldFrameAt } from "./clip-hold";

const clip = (id: string, startTime: number, duration: number, extra: Partial<Clip> = {}): Clip => ({
  id, mediaId: "m", trackId: "v", startTime, duration, inPoint: 2, outPoint: 2 + duration, effects: [], audioEffects: [], keyframes: [], volume: 1,
  transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1 }, ...extra,
}) as Clip;
const project = (clips: Clip[], extra: object = {}): Project => ({
  id: "p", name: "p", settings: { width: 1920, height: 1080, frameRate: 30, sampleRate: 48000, channels: 2 },
  mediaLibrary: { items: [{ id: "m", name: "m", type: "video", metadata: { duration: 60, channels: 2 } }] },
  timeline: { duration: 60, subtitles: [], markers: [], tracks: [{ id: "v", name: "v", type: "video", mode: "standard", clips, transitions: [], locked: false, hidden: false, muted: false, solo: false }] }, ...extra,
}) as unknown as Project;
const clips = (p: Project) => [...p.timeline.tracks[0].clips].sort((a, b) => a.startTime - b.startTime);
const split = (p: Project, id: string, time: number) => applyTimelineToolEdits(p, prepareClipSplit(p, id, time, `op${time}`).edits);
const stitch = (p: Project) => applyTimelineToolEdits(p, planStitch(p, clips(p).map((c) => c.id), "g").edits);

describe("stitch", () => {
  for (const [name, extra] of [
    ["plain", {}],
    ["fast", { speed: 2, outPoint: 22 }],
    ["backwards", { reversed: true }],
    ["with fades, keys, effects and volume points", {
      fade: { fadeIn: 1, fadeOut: 2 },
      keyframes: [{ id: "k1", property: "opacity", time: 1, value: 0, easing: "linear" }, { id: "k2", property: "opacity", time: 9, value: 1, easing: "linear" }],
      effects: [{ id: "e", type: "blur", enabled: true, params: { radius: 3 } }],
    }],
    ["with a held frame", { duration: 12, outPoint: 12, holdTail: 2 }],
  ] as Array<[string, Partial<Clip>]>) {
    it(`a clip cut twice comes back as it was: ${name}`, () => {
      const p = project([clip("a", 5, 10, extra)]);
      const cut = split(split(p, "a", 8), "a", 6);
      expect(clips(cut)).toHaveLength(3);
      const [back, ...rest] = clips(stitch(cut));
      expect(rest).toHaveLength(0);
      const { metadata: _m, ...plain } = back;
      const { metadata: _o, ...original } = clips(p)[0];
      expect({ ...plain, inPoint: +plain.inPoint.toFixed(6), outPoint: +plain.outPoint.toFixed(6), duration: +plain.duration.toFixed(6) }).toEqual(original);
    });
  }

  it("groups pieces that no longer continue each other", () => {
    const cut = split(split(project([clip("a", 0, 10)]), "a", 6), "a", 3);
    const gap = project(clips(cut).filter((_, i) => i !== 1));
    const plan = planStitch(gap, clips(gap).map((c) => c.id), "g");
    expect(plan).toMatchObject({ joined: 0, grouped: 2 });
    expect(clips(applyTimelineToolEdits(gap, plan.edits)).map((c) => c.groupId)).toEqual(["g", "g"]);
  });

  it("does not throw away a piece's own look", () => {
    const cut = split(project([clip("a", 0, 10)]), "a", 6);
    const changed = project(clips(cut).map((c, i) => (i ? { ...c, volume: 0.5 } : c)));
    expect(clips(stitch(changed)).map((c) => c.volume)).toEqual([1, 0.5]);
  });
});

describe("hold the frame under the playhead", () => {
  it("splits just after the frame, holds it, and moves the rest along", () => {
    const p = project([clip("a", 0, 10), clip("b", 10, 5)]);
    const next = clips(applyTimelineToolEdits(p, planHoldFrameAt(p, ["a"], 4, 1, "op").edits));
    expect(next.map((c) => [+c.startTime.toFixed(3), +c.duration.toFixed(3), c.holdTail ?? 0])).toEqual([[0, 5.033, 1], [5.033, 5.967, 0], [11, 5, 0]]);
  });
});

describe("copy and paste properties", () => {
  it("copies size, look and sound, and leaves timing and animation alone", () => {
    const styled = clip("a", 0, 4, {
      transform: { position: { x: 10, y: 20 }, scale: { x: 0.5, y: 0.5 }, rotation: 5, anchor: { x: 0.5, y: 0.5 }, opacity: 0.8 },
      volume: 0.3, fade: { fadeIn: 1, fadeOut: 0 }, blendMode: "screen",
      effects: [{ id: "e", type: "blur", enabled: true, params: { radius: 3 } }],
    });
    const p = project([styled, clip("b", 4, 6, { chromaKey: { enabled: true } as never })]);
    const next = clips(applyTimelineToolEdits(p, planPasteProperties(p, captureProperties(p, ["a"])!, ["b"], () => "new").edits))[1];
    expect(next).toMatchObject({ id: "b", startTime: 4, duration: 6, volume: 0.3, blendMode: "screen", fade: { fadeIn: 1 }, transform: styled.transform });
    expect(next.effects).toEqual([{ ...styled.effects[0], id: "new" }]);
    expect(next.chromaKey).toBeUndefined();
  });

  it("gives text its size, place and style", () => {
    const text = (id: string, size: number) => ({ id, trackId: "v", startTime: 0, duration: 2, text: id, style: { fontSize: size }, keyframes: [], transform: { position: { x: size, y: 0 } } });
    const p = project([], { textClips: [text("one", 80), text("two", 20)] });
    const next = applyTimelineToolEdits(p, planPasteProperties(p, captureProperties(p, ["one"])!, ["two"], () => "n").edits);
    expect(next.textClips![1]).toMatchObject({ text: "two", style: { fontSize: 80 }, transform: { position: { x: 80, y: 0 } } });
  });
});
