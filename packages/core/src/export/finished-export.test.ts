import { describe, expect, it } from "vitest";
import type { Project } from "../types/project";
import { checkTimes, diskSpaceProblem, estimateExportBytes, expectedExport, findExportProblem, type FinishedFileFacts } from "./finished-export";
import { DEFAULT_VIDEO_SETTINGS } from "./types";

const project = (muted = false, extra: Partial<Project> = {}): Project =>
  ({
    timeline: { duration: 10, tracks: [{ id: "t", type: "video", muted, clips: [{ id: "c", mediaId: "m", trackId: "t", startTime: 0, duration: 10, effects: [] }] }] },
    mediaLibrary: { items: [{ id: "m", type: "video", metadata: { hasVideo: true, hasAudio: true, channels: 2, sampleRate: 48000 } }] },
    ...extra,
  }) as unknown as Project;

const good: FinishedFileFacts = { bytes: 1000, durationSeconds: 10, hasVideo: true, audioSeconds: 10, unreadableAt: [] };
const expected = { durationSeconds: 10, frameRate: 30, audioSeconds: 10 };

describe("what a finished export must hold", () => {
  it("follows the range, and never past the end of the timeline", () => {
    expect(expectedExport(project(), { frameRate: 30 })).toEqual(expected);
    expect(expectedExport(project(), { frameRate: 30, range: { startTime: 8, endTime: 60 } })).toMatchObject({ durationSeconds: 2, audioSeconds: 2 });
  });
  it("expects no sound from a muted track, and none under a title after the last clip", () => {
    expect(expectedExport(project(true), { frameRate: 30 }).audioSeconds).toBe(0);
    const titled = project(false, { textClips: [{ trackId: "t", startTime: 10, duration: 5 }] } as unknown as Partial<Project>);
    expect(expectedExport(titled, { frameRate: 30 })).toMatchObject({ durationSeconds: 15, audioSeconds: 10 });
  });
});

describe("findExportProblem", () => {
  it("accepts a complete file and small rounding", () => {
    expect(findExportProblem(expected, good)).toBeNull();
    expect(findExportProblem(expected, { ...good, durationSeconds: 9.97, audioSeconds: 9.9 })).toBeNull();
  });
  it.each([
    ["empty", { bytes: 0 }],
    ["no-video", { hasVideo: false }],
    ["short", { durationSeconds: 8 }],
    ["long", { durationSeconds: 14 }],
    ["unreadable", { unreadableAt: [5] }],
    ["no-audio", { audioSeconds: null }],
    ["short-audio", { audioSeconds: 4 }],
    ["unreadable-audio", { audioReadable: false }],
  ] as const)("finds a file that is %s", (problem, patch) => {
    expect(findExportProblem(expected, { ...good, ...patch })).toBe(problem);
  });
  it("does not ask a silent project for sound", () => {
    expect(findExportProblem({ ...expected, audioSeconds: 0 }, { ...good, audioSeconds: null })).toBeNull();
  });
});

describe("disk space", () => {
  it("sizes by bitrate, and by profile for ProRes", () => {
    const base = { ...DEFAULT_VIDEO_SETTINGS, width: 1920, height: 1080, frameRate: 30, bitrate: 8000 };
    expect(estimateExportBytes({ ...base, codec: "h264" }, 60) / 1e6).toBeCloseTo(62, -1);
    expect(estimateExportBytes({ ...base, codec: "prores", proresProfile: "hq" }, 60) / 1e9).toBeCloseTo(1.67, 1);
  });
  it("complains only when the space is known to be too small", () => {
    expect(diskSpaceProblem({ freeBytes: 1e9, neededBytes: 2e9 })).toContain("1.0 GB is free");
    expect(diskSpaceProblem({ freeBytes: 5e9, neededBytes: 2e9 })).toBeNull();
    expect(diskSpaceProblem({ freeBytes: null, neededBytes: 2e9 })).toBeNull();
  });
});

it("samples the first, middle and last frame", () => {
  expect(checkTimes(10, 30)).toEqual([0, 5, 9.95]);
});
