import { beforeEach, describe, expect, it } from "vitest";
import { createEmptyProject } from "../../stores/project/project-helpers";
import { flickThrough, soundLookOf } from "./quick-tools";
import type { Clip, MediaItem, Project } from "@openreel/core";

let project: Project;
beforeEach(() => {
  const made = createEmptyProject("Test"), item = (id: string, type: string) => ({ id, type, name: id, metadata: { duration: 3, width: 640, height: 360 } }) as unknown as MediaItem;
  project = { ...made, mediaLibrary: { ...made.mediaLibrary, items: [item("a", "image"), item("b", "video"), item("c", "image"), item("song", "audio")] },
    timeline: { ...made.timeline, tracks: [{ id: "v", type: "video", name: "Track 1", clips: [], transitions: [], locked: false, hidden: false, muted: false, solo: false }] } };
});

describe("flick through pictures", () => {
  it("puts each picture on screen for whole frames, one after another, and leaves sound files out", () => {
    const fps = project.settings.frameRate, next = flickThrough(project, ["a", "song", "b", "c"], 3, 1.0001)!;
    const clips = next.timeline.tracks.flatMap((track) => track.clips);
    expect(clips.map((clip) => clip.mediaId)).toEqual(["a", "b", "c"]);
    clips.forEach((clip, i) => { expect(clip.startTime * fps).toBeCloseTo(fps + i * 3); expect(clip.duration * fps).toBeCloseTo(3); expect(clip.volume).toBe(0); });
    expect(next.timeline.duration).toBeGreaterThanOrEqual(1 + 9 / fps - 1e-9);
  });

  it("goes on a new track above when the place is taken, without moving anything", () => {
    const full = flickThrough(project, ["a", "b"], 30, 0)!, again = flickThrough(full, ["b", "c"], 3, 0)!;
    expect(again.timeline.tracks).toHaveLength(2);
    expect(again.timeline.tracks[1].clips).toEqual(full.timeline.tracks[0].clips);
  });

  it("needs two pictures", () => expect(flickThrough(project, ["a", "song"], 3, 0)).toBeNull());
});

it("knows which sound look a clip wears", () => {
  const clip = (extra: Partial<Clip>) => ({ audioEffects: [], ...extra }) as unknown as Clip;
  expect(soundLookOf(clip({}))).toBeNull();
  expect(soundLookOf(clip({ audioEffects: [{ id: "sound-look:slowed:0:x", type: "reverb", params: {}, enabled: true }] as never }))).toBe("slowed");
  expect(soundLookOf(clip({ speed: 1.25, pitchCorrection: false }))).toBe("sped-up");
  expect(soundLookOf(clip({ speed: 1.25 }))).toBeNull();
});
