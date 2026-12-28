import { describe, expect, it } from "vitest";
import type { Clip, Project } from "../types";
import { applyTimelineToolEdits, prepareTimelineToolEdit } from "./timeline-tool-edit";
import { prepareClipSplit } from "./clip-fragments";
import { planExtendFrame, planFreezePhoto } from "./clip-hold";
import { planMagneticLayout } from "./magnetic-track";
import { planClipSpeedEdit } from "./clip-speed-edit";
import { getSpeedEngine } from "../video/speed-engine";

const clip = (id: string, trackId: string, startTime: number, duration: number, extra: Partial<Clip> = {}): Clip => ({
  id, mediaId: "m", trackId, startTime, duration, inPoint: 2, outPoint: 2 + duration, effects: [], audioEffects: [], keyframes: [], volume: 1,
  transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1 }, ...extra,
}) as Clip;
const project = (tracks: Array<{ id: string; clips: Clip[]; extra?: object }>): Project => ({
  id: "p", name: "p", settings: { width: 1920, height: 1080, frameRate: 30, sampleRate: 48000, channels: 2 },
  mediaLibrary: { items: [{ id: "m", name: "m", type: "video", metadata: { duration: 60, channels: 2 } }, { id: "s", name: "s", type: "audio", metadata: { duration: 60, channels: 2 } }] },
  timeline: { duration: 60, subtitles: [], markers: [], tracks: tracks.map((t) => ({ id: t.id, name: t.id, type: "video", mode: "standard", clips: t.clips, transitions: [], locked: false, hidden: false, muted: false, solo: false, ...t.extra })) },
}) as unknown as Project;
const clips = (p: Project, track = 0) => p.timeline.tracks[track].clips;
const brief = (p: Project, track = 0) => [...clips(p, track)].sort((a, b) => a.startTime - b.startTime).map((c) => [c.id, +c.startTime.toFixed(3), +c.duration.toFixed(3)]);

describe("extend frame", () => {
  it("holds the last frame without touching the footage, and pushes what follows when asked", () => {
    const p = project([{ id: "v", clips: [clip("a", "v", 0, 4), clip("b", "v", 6, 3)] }]);
    const next = applyTimelineToolEdits(p, planExtendFrame(p, { clipIds: ["a"], hold: 5 }).edits);
    expect(clips(next)[0]).toMatchObject({ duration: 6, holdTail: 2, inPoint: 2, outPoint: 6 }); // stops at the next clip
    const pushed = applyTimelineToolEdits(p, planExtendFrame(p, { clipIds: ["a"], hold: 5, push: true }).edits);
    expect(brief(pushed)).toEqual([["a", 0, 9], ["b", 11, 3]]);
    const undone = applyTimelineToolEdits(pushed, planExtendFrame(pushed, { clipIds: ["a"], hold: 0, push: true }).edits);
    expect(undone.timeline.tracks[0].clips).toEqual(p.timeline.tracks[0].clips);
  });

  it("splits in the footage and in the held part", () => {
    const p = project([{ id: "v", clips: [clip("a", "v", 0, 6, { outPoint: 6, holdTail: 2 })] }]);
    const early = applyTimelineToolEdits(p, prepareClipSplit(p, "a", 3, "op").edits);
    expect(clips(early)[0]).toMatchObject({ duration: 3, inPoint: 2, outPoint: 5 });
    expect(clips(early)[0].holdTail).toBeUndefined();
    expect(clips(early)[1]).toMatchObject({ startTime: 3, duration: 3, inPoint: 5, outPoint: 6, holdTail: 2 });
    const late = applyTimelineToolEdits(p, prepareClipSplit(p, "a", 5, "op").edits);
    expect(clips(late)[0]).toMatchObject({ duration: 5, inPoint: 2, outPoint: 6, holdTail: 1 });
    expect(clips(late)[1].duration).toBe(1);
    expect(clips(late)[1].inPoint).toBeCloseTo(5.999, 6);
    expect(clips(late)[1].outPoint).toBeCloseTo(6, 6);
    expect(clips(late)[1].holdTail).toBeCloseTo(0.999, 6);
  });

  it("ripple trims the held part first, then the footage", () => {
    const p = project([{ id: "v", clips: [clip("a", "v", 0, 6, { outPoint: 6, holdTail: 2 }), clip("b", "v", 6, 3)] }]);
    const trim = (delta: number) => applyTimelineToolEdits(p, prepareTimelineToolEdit(p, { mode: "ripple", itemId: "a", edge: "right" }).plan(delta).edits);
    expect(clips(trim(-1))[0]).toMatchObject({ duration: 5, holdTail: 1, outPoint: 6 });
    expect(clips(trim(-3))[0]).toMatchObject({ duration: 3, outPoint: 5 });
    expect(clips(trim(-3))[0].holdTail).toBeUndefined();
    expect(clips(trim(100))[0]).toMatchObject({ duration: 106, holdTail: 102, outPoint: 6 });
  });

  it("keeps the held time when the speed changes", () => {
    const p = project([{ id: "v", clips: [clip("a", "v", 0, 6, { outPoint: 6, holdTail: 2 })] }]);
    const fast = applyTimelineToolEdits(p, planClipSpeedEdit(p, ["a"], { speed: 2 }, { ripple: false }, "op").edits);
    expect(clips(fast)[0]).toMatchObject({ duration: 4, speed: 2, holdTail: 2 });
  });

  it("reads the last frame of the footage, not the one after the cut", () => {
    const engine = getSpeedEngine();
    engine.setClipSpeed("held", 1, 4);
    engine.getClipSpeedData("held")!.holdsLastFrame = true;
    expect(engine.getSourceTimeAtPlaybackTime("held", 3.5)).toBeCloseTo(3.5, 6);
    expect(engine.getSourceTimeAtPlaybackTime("held", 5)).toBeCloseTo(3.999, 6);
  });
});

describe("photo freeze", () => {
  const photo = { id: "fx", type: "look-photo", enabled: true, params: {} };
  const effects = (p: Project, track = 0) => [...clips(p, track)].sort((a, b) => a.startTime - b.startTime).map((c) => c.effects.length);

  it("puts the frame on the timeline as a clip of its own, and the video goes on after it", () => {
    const p = project([{ id: "v", clips: [clip("a", "v", 0, 6), clip("b", "v", 6, 3)] }, { id: "s", clips: [clip("as", "s", 0, 6, { mediaId: "s" })], extra: { type: "audio" } }]);
    const next = applyTimelineToolEdits(p, planFreezePhoto(p, ["a", "as"], 2, 1.5, "op", photo).edits);
    const [before, held, after, last] = [...clips(next)].sort((a, b) => a.startTime - b.startTime);
    expect([before, held, after, last].map((c) => [+c.startTime.toFixed(3), +c.duration.toFixed(3)])).toEqual([[0, 2.033], [2.033, 1.5], [3.533, 3.967], [7.5, 3]]);
    expect(effects(next)).toEqual([0, 1, 0, 0]);
    // The frame under the playhead, and the footage goes on right after it.
    expect(held.outPoint).toBeCloseTo(before.outPoint, 6);
    expect(after.inPoint).toBeCloseTo(before.outPoint, 6);
    expect(brief(next, 1).map(([, start, long]) => [start, long])).toEqual([[0, 2.033], [2.033, 1.5], [3.533, 3.967]]);
    expect(effects(next, 1)).toEqual([0, 0, 0]);
  });

  it("works on the last frame, and again in the same place", () => {
    const p = project([{ id: "v", clips: [clip("a", "v", 0, 4)] }]);
    const once = applyTimelineToolEdits(p, planFreezePhoto(p, ["a"], 3.999, 2, "op", photo).edits);
    expect(brief(once).map(([, start, long]) => [start, long])).toEqual([[0, 4], [4, 2]]);
    const twice = applyTimelineToolEdits(once, planFreezePhoto(once, ["a"], 1, 2, "op2", photo).edits);
    expect(effects(twice)).toEqual([0, 1, 0, 1]);
    expect(Math.max(...clips(twice).map((c) => c.startTime + c.duration))).toBeCloseTo(8, 5);
  });
});

describe("magnetic track", () => {
  const audio = (id: string, start: number, duration: number) => clip(id, "s", start, duration, { mediaId: "m" });
  const linked = () => project([
    { id: "v", clips: [clip("a", "v", 1, 4), clip("b", "v", 7, 3, { inPoint: 20, outPoint: 23 })] },
    { id: "s", clips: [audio("a2", 1, 4), { ...audio("b2", 7, 3), inPoint: 20, outPoint: 23 }], extra: { type: "audio" } },
    { id: "music", clips: [clip("tune", "music", 5, 20, { mediaId: "s" })], extra: { type: "audio" } },
  ]);

  it("closes every gap from the start, takes linked sound along and leaves the music", () => {
    const p = linked();
    const next = applyTimelineToolEdits(p, planMagneticLayout(p, "v").edits);
    expect(brief(next)).toEqual([["a", 0, 4], ["b", 4, 3]]);
    expect(brief(next, 1)).toEqual([["a2", 0, 4], ["b2", 4, 3]]);
    expect(brief(next, 2)).toEqual([["tune", 5, 20]]);
    expect(planMagneticLayout(next, "v").edits).toEqual([]);
  });

  it("makes room for a dropped clip", () => {
    const p = project([{ id: "v", clips: [clip("a", "v", 0, 4), clip("b", "v", 4, 4), clip("c", "v", 1, 2)] }]);
    const drop = (start: number) => {
      const at = { ...p, timeline: { ...p.timeline, tracks: [{ ...p.timeline.tracks[0], clips: clips(p).map((c) => (c.id === "c" ? { ...c, startTime: start } : c)) }] } };
      return brief(applyTimelineToolEdits(at, planMagneticLayout(at, "v", { movedIds: ["c"] }).edits)).map((b) => b[0]);
    };
    expect(drop(1)).toEqual(["c", "a", "b"]);
    expect(drop(3)).toEqual(["a", "c", "b"]);
    expect(drop(7)).toEqual(["a", "b", "c"]);
  });

  it("does nothing when linked sound has something in its way", () => {
    const p = linked();
    const blocked = { ...p, timeline: { ...p.timeline, tracks: p.timeline.tracks.map((t) => (t.id === "s" ? { ...t, clips: [clip("other", "s", 0, 1, { mediaId: "s" }), ...t.clips] } : t)) } } as Project;
    expect(() => planMagneticLayout(blocked, "v")).toThrow(/in the way/);
  });
});
