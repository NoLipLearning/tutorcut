import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_VIDEO_SETTINGS, type Project } from "@openreel/core";
import { assertReadyToExport, checkFinishedBlob, checkFinishedPath } from "./export-safety";

const project = { timeline: { duration: 600, tracks: [{ id: "t", clips: [{ id: "c", mediaId: "m", trackId: "t", startTime: 0, duration: 600, effects: [] }] }] }, mediaLibrary: { items: [] } } as unknown as Project;
const settings = { ...DEFAULT_VIDEO_SETTINGS, codec: "h264" as const, bitrate: 20_000, range: undefined };
const w = window as unknown as { openreel?: unknown };
const facts = { bytes: 10, durationSeconds: 600, hasVideo: true, audioSeconds: null, unreadableAt: [] };

afterEach(() => { delete w.openreel; vi.restoreAllMocks(); });

describe("room for an export on the desktop", () => {
  const withSpace = (destination: number | null, scratch: number | null) => { w.openreel = { export: { freeSpace: async () => ({ destination, scratch }) } }; };
  it("refuses a destination or a working folder that is too full", async () => {
    withSpace(1e8, 1e12);
    await expect(assertReadyToExport(project, settings, { path: "/x/a.mp4" })).rejects.toThrow("Not enough disk space");
    withSpace(1e12, 3e9);
    await expect(assertReadyToExport(project, settings, { scratchCopies: 3 })).rejects.toThrow("Not enough disk space");
    await expect(assertReadyToExport(project, settings, { scratchCopies: 1 })).resolves.toBeUndefined();
  });
  it("lets the export try when the free space is unknown", async () => {
    withSpace(null, null);
    await expect(assertReadyToExport(project, settings, { path: "/x/a.mp4", scratchCopies: 3 })).resolves.toBeUndefined();
  });
});

describe("media that cannot be read", () => {
  it("names the files on the timeline, and only those", async () => {
    const file = (id: string, readable: boolean) => {
      const blob = new Blob(["x"]);
      blob.slice = () => ({ arrayBuffer: async () => { if (!readable) throw new DOMException("gone", "NotReadableError"); return new ArrayBuffer(1); } }) as Blob;
      return { id, name: `${id}.mp4`, type: "video", metadata: {}, blob };
    };
    const withMedia = (readable: boolean) => ({ ...project, mediaLibrary: { items: [file("m", readable), file("unused", false)] } }) as unknown as Project;
    await expect(assertReadyToExport(withMedia(false), settings, {})).rejects.toThrow(/cannot be read: m\.mp4\. Connect the drive/);
    await expect(assertReadyToExport(withMedia(true), settings, {})).resolves.toBeUndefined();
  });
});

describe("checking the finished file", () => {
  it("refuses an incomplete file and accepts a complete one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    w.openreel = { export: { checkFile: async () => ({ ...facts, durationSeconds: 300 }) } };
    await expect(checkFinishedPath("/x/a.mp4", project, settings)).rejects.toThrow("Your project is safe");
    w.openreel = { export: { checkFile: async () => facts } };
    await expect(checkFinishedPath("/x/a.mp4", project, settings)).resolves.toBeUndefined();
  });
  it("does not fail an export because the check could not run", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    w.openreel = { export: { checkFile: async () => null } };
    await expect(checkFinishedPath("/x/a.mp4", project, settings)).resolves.toBeUndefined();
    w.openreel = { export: { checkFile: async () => { throw new Error("ipc"); } } };
    await expect(checkFinishedPath("/x/a.mp4", project, settings)).resolves.toBeUndefined();
  });
  it("refuses an empty download", async () => {
    await expect(checkFinishedBlob(new Blob([]), project, settings)).rejects.toThrow("empty");
  });
});
