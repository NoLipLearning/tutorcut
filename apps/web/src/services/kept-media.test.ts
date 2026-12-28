import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaItem, Project } from "@openreel/core";
import { createEmptyProject } from "../stores/project/project-helpers";
import { keepMediaBeside, keptFileName } from "./kept-media";
import { projectManager } from "./project-manager";

// jsdom's Blob cannot be read directly.
Blob.prototype.arrayBuffer ??= function (this: Blob) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(this);
  });
};

const files = new Map<string, Uint8Array | string>();
const open = new Map<string, { path: string; bytes: number[] }>();
let full = false;
const closeWrite = vi.fn(async (id: string) => { const one = open.get(id)!; files.set(one.path, new Uint8Array(one.bytes)); });
beforeEach(() => {
  files.clear(); open.clear(); full = false; closeWrite.mockClear();
  (window as unknown as { openreel: unknown }).openreel = {
    platform: "desktop",
    fs: {
      openWrite: async (path: string) => { if (full) throw new Error("ENOSPC"); open.set(path, { path, bytes: [] }); return path; },
      writeChunk: async (id: string, data: ArrayBuffer) => { open.get(id)!.bytes.push(...new Uint8Array(data)); },
      closeWrite, abortWrite: async () => undefined,
      writeFile: async (path: string, data: string) => { files.set(path, data); },
      readFile: async (path: string) => files.get(path),
      showSaveDialog: async () => "C:\\Videos\\Trip.oreel",
      showOpenDialog: async () => "C:\\Videos\\Trip.oreel",
    },
    ingest: { stat: async (paths: string[]) => Object.fromEntries(paths.map((path) => [path, { exists: files.has(path), size: files.get(path)?.length ?? 0 }])) },
  };
});
afterEach(() => { delete (window as { openreel?: unknown }).openreel; });

const media = (id: string, name: string, blob: Blob | null, extra: Partial<MediaItem> = {}): MediaItem => ({
  id, name, type: "image", blob, fileHandle: null, thumbnailUrl: null, waveformData: null,
  metadata: { duration: 0, width: 4, height: 4, frameRate: 0, codec: "png", fileSize: blob?.size ?? 0, sampleRate: 0, channels: 0 },
  sourceFile: { name, size: blob?.size ?? 0, lastModified: 5 }, ...extra,
} as MediaItem);
const projectWith = (...items: MediaItem[]): Project => ({ ...createEmptyProject("Trip"), mediaLibrary: { items } });
const cutOut = () => media("cut", "photo1 cut-out.png", new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }));

describe("media made in the app is saved with the project", () => {
  it("writes it into the Media folder and names the place in the project file, leaving the open project alone", async () => {
    const onDisk = media("disk", "photo1.png", new Blob(["x"]), { sourceFile: { name: "photo1.png", size: 1, lastModified: 1, path: "D:\\photo1.png" } });
    const project = projectWith(onDisk, cutOut());
    expect(await projectManager.saveProjectAs(project)).toBe(true);
    const saved = JSON.parse(files.get("C:\\Videos\\Trip.oreel") as string) as Project;
    const [first, second] = saved.mediaLibrary.items;
    expect(first.sourceFile?.path).toBe("D:\\photo1.png");
    expect(second.sourceFile?.path).toMatch(/^C:\\Videos\\Media\\photo1 cut-out \([a-z0-9]+\)\.png$/);
    expect(files.get(second.sourceFile!.path!)).toEqual(new Uint8Array([1, 2, 3]));
    expect(project.mediaLibrary.items[1].sourceFile?.path).toBeUndefined();
    const opened = await projectManager.openProject();
    expect(opened?.mediaLibrary.items[1]).toMatchObject({ isPlaceholder: true, sourceFile: { path: second.sourceFile!.path, name: "photo1 cut-out.png" } });
  });
  it("does not write the same file again on the next save", async () => {
    const project = projectWith(cutOut());
    await keepMediaBeside("/v/a.oreel", project);
    const again = await keepMediaBeside("/v/a.oreel", project);
    expect(closeWrite).toHaveBeenCalledTimes(1);
    expect(again.project.mediaLibrary.items[0].sourceFile?.path).toMatch(/^\/v\/Media\//);
  });
  it("takes it along when the project is saved in another folder", async () => {
    const first = await keepMediaBeside("/v/a.oreel", projectWith(cutOut()));
    const second = await keepMediaBeside("/w/b.oreel", first.project);
    expect(second.project.mediaLibrary.items[0].sourceFile?.path).toMatch(/^\/w\/Media\//);
    expect(files.size).toBe(2);
    const own = media("x", "Trip.png", new Blob(["x"]), { sourceFile: { name: "Trip.png", size: 1, lastModified: 1, path: "/pictures/Media/Trip (1).png" } });
    expect((await keepMediaBeside("/w/b.oreel", projectWith(own))).project.mediaLibrary.items[0].sourceFile?.path).toBe("/pictures/Media/Trip (1).png");
  });
  it("keeps two files with the same name apart, and the new picture after a replacement", () => {
    const blob = new Blob(["abc"], { type: "image/png" });
    const names = [media("a", "x.png", blob), media("b", "x.png", blob), media("a", "x.png", blob, { sourceFile: { name: "x.png", size: 3, lastModified: 6 } })].map((item) => keptFileName(item, blob));
    expect(new Set(names).size).toBe(3);
  });
  it("gives a nameless kind its extension and drops characters Windows refuses", () => {
    const blob = new Blob(["abc"], { type: "audio/webm;codecs=opus" });
    expect(keptFileName(media("a", "Voice 12:30?", blob, { sourceFile: undefined }), blob)).toMatch(/^Voice 12 30 \([a-z0-9]+\)\.webm$/);
  });
  it("still saves the project when the drive is full", async () => {
    full = true;
    const kept = await keepMediaBeside("/v/a.oreel", projectWith(cutOut()));
    expect(kept.failed).toEqual(["photo1 cut-out.png"]);
    expect(await projectManager.saveProjectAs(projectWith(cutOut()))).toBe(true);
    expect(files.has("C:\\Videos\\Trip.oreel")).toBe(true);
  });
});
