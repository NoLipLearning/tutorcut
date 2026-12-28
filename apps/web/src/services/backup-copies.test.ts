import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backupBeforeUpdate, BACKUP_INTERVAL_MS, BackupCopies, backupsBeyond, readBackupProject } from "./backup-copies";
import type { AutoSaveManager, AutoSaveMetadata } from "./auto-save";

// jsdom's Blob cannot be read directly.
Blob.prototype.arrayBuffer ??= function (this: Blob) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(this);
  });
};
const stored = new Map<string, Blob>();
vi.mock("./media-storage", () => ({ loadMediaBlob: async (id: string) => stored.get(id) ?? null }));

let saved!: (event: unknown) => void;
const manager = { on: (_: string, cb: typeof saved) => { saved = cb; }, off: vi.fn() } as unknown as AutoSaveManager;
const save = vi.fn(async (_copy: { projectId: string; data: string }) => ({ path: "x" }));
const files = new Map<string, string>();
let listed: unknown[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  save.mockReset().mockResolvedValue({ path: "x" });
  files.clear();
  listed = [];
  (window as unknown as { openreel: unknown }).openreel = {
    backups: { save, list: async () => listed },
    fs: { readFile: async (p: string) => { if (!files.has(p)) throw new Error("gone"); return files.get(p); } },
  };
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as { openreel?: unknown }).openreel;
});
const event = (projectId: string, data: string) => ({ projectId, projectName: "P", timestamp: Date.now(), data });
const written = () => save.mock.calls.map(([copy]) => copy.data);

describe("BackupCopies", () => {
  it("puts media made in the app beside the copy", async () => {
    const written = new Map<string, number>();
    stored.set("cut", new Blob(["12345"], { type: "image/png" }));
    save.mockResolvedValue({ path: "/b/P (a)/2026-12-27 15.04.05.oreel" });
    Object.assign((window as unknown as { openreel: { fs: object } }).openreel.fs, {
      openWrite: async (path: string) => path,
      writeChunk: async (path: string, data: ArrayBuffer) => { written.set(path, data.byteLength); },
      closeWrite: async () => undefined, abortWrite: async () => undefined,
      writeFile: async (path: string, data: string) => { files.set(path, data); },
    });
    const copies = new BackupCopies();
    copies.start(manager);
    saved(event("a", JSON.stringify({ id: "a", name: "P", mediaLibrary: { items: [{ id: "cut", name: "cut-out.png", type: "image" }] } })));
    await vi.waitFor(() => expect(files.size).toBe(1));
    const [copy] = files.values();
    const place = JSON.parse(copy).mediaLibrary.items[0].sourceFile.path as string;
    expect(place).toMatch(/^\/b\/P \(a\)\/Media\/cut-out \(\w+\)\.png$/);
    expect(written.get(place)).toBe(5);
    expect(copies.problem).toBeNull();
  });
  it("copies at once, then at most once a minute, always the newest save", async () => {
    const copies = new BackupCopies();
    copies.start(manager);
    saved(event("a", "1"));
    saved(event("a", "2"));
    saved(event("a", "3"));
    await vi.advanceTimersByTimeAsync(BACKUP_INTERVAL_MS - 1);
    expect(written()).toEqual(["1"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(written()).toEqual(["1", "3"]);
  });

  it("writes what is waiting when the app closes or another project opens", async () => {
    const copies = new BackupCopies();
    copies.start(manager);
    saved(event("a", "1"));
    saved(event("a", "2"));
    saved(event("b", "1b"));
    saved(event("b", "2b"));
    await copies.flush();
    expect(written()).toEqual(["1", "2", "1b", "2b"]);
  });

  it("reports an unplugged drive once, and that it works again, without failing the save", async () => {
    const copies = new BackupCopies();
    const problems: Array<string | null> = [];
    copies.start(manager);
    copies.onProblem((problem) => problems.push(problem));
    save.mockRejectedValue(new Error("no such drive"));
    saved(event("a", "1"));
    await copies.flush();
    saved(event("a", "2"));
    await copies.flush();
    save.mockResolvedValue({ path: "x" });
    saved(event("a", "3"));
    await copies.flush();
    expect(problems).toEqual(["no such drive", null]);
  });
});

describe("recovering from the folder", () => {
  it("lists only what auto-save does not have", async () => {
    listed = [
      { path: "/same", projectId: "a", projectName: "A", timestamp: 5000 },
      { path: "/newer", projectId: "b", projectName: "B", timestamp: 9000 },
      { path: "/lost", projectId: "c", projectName: "C", timestamp: 1000 },
    ];
    const own = [{ projectId: "a", timestamp: 5400 }, { projectId: "b", timestamp: 8000 }] as AutoSaveMetadata[];
    expect((await backupsBeyond(own)).map((s) => s.id)).toEqual(["backup:/newer", "backup:/lost"]);
  });

  it("refuses a damaged copy", async () => {
    files.set("/good", '{"id":"a","mediaLibrary":{"items":[]}}');
    files.set("/bad", '{"id":"a","med');
    expect((await readBackupProject("backup:/good"))?.id).toBe("a");
    expect(await readBackupProject("backup:/bad")).toBeNull();
    expect(await readBackupProject("backup:/missing")).toBeNull();
  });
});

describe("backupBeforeUpdate", () => {
  const project = (id: string) => ({ projectId: id, projectName: id.toUpperCase(), timestamp: 5, data: JSON.stringify({ id, name: id, mediaLibrary: { items: [] } }) });
  it("copies every project and says for which version", async () => {
    expect(await backupBeforeUpdate("2.1.0", { newestOfEach: async () => [project("a"), project("b")] })).toBe(2);
    expect(save.mock.calls.map(([copy]) => [copy.projectId, (copy as { beforeUpdateTo?: string }).beforeUpdateTo])).toEqual([["a", "2.1.0"], ["b", "2.1.0"]]);
  });
  it("fails when a project can't be written or storage can't be read, so the update waits", async () => {
    save.mockRejectedValueOnce(new Error("disk full"));
    await expect(backupBeforeUpdate("2.1.0", { newestOfEach: async () => [project("a")] })).rejects.toThrow("disk full");
    save.mockResolvedValueOnce(null as never);
    await expect(backupBeforeUpdate("2.1.0", { newestOfEach: async () => [project("a")] })).rejects.toThrow("A");
    await expect(backupBeforeUpdate("2.1.0", { newestOfEach: async () => { throw new Error("no storage"); } })).rejects.toThrow("no storage");
  });
});
