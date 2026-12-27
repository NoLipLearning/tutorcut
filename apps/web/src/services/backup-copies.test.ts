import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BACKUP_INTERVAL_MS, BackupCopies, backupsBeyond, readBackupProject } from "./backup-copies";
import type { AutoSaveManager, AutoSaveMetadata } from "./auto-save";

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
