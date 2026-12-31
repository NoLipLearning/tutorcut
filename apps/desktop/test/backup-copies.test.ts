import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { getPath: () => os.tmpdir() }, dialog: {}, shell: {}, BrowserWindow: {} }));

import { beforeUpdateFolder, copiesToRemove, copyName, copyTime, listBackupCopies, projectFolderName, readBackupSettings, saveBackupCopy, UPDATE_VERSION, writeBackupSettings } from "../src/main/ipc/backup-copies";

const at = (day: number, hour = 12, minute = 0): number => new Date(2026, 11, day, hour, minute, 5).getTime();
const project = (id: string, name: string, extra = {}): string => JSON.stringify({ id, name, ...extra });

describe("backup copies", () => {
  let folder = "";
  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "tutorcut-backups-"));
  });

  it("names round-trip and are valid on Windows", () => {
    expect(copyTime(copyName(at(27, 9, 4)))).toBe(at(27, 9, 4));
    expect(copyTime("my own notes.oreel")).toBeNull();
    expect(projectFolderName('Lesson 1: "intro" / part?.', "abcdefgh-1234")).toBe("Lesson 1 intro part (efgh1234)");
    expect(projectFolderName("???", "x")).toBe("Project (x)");
  });

  it("keeps the newest copies and the last one of each earlier day", () => {
    const today = Array.from({ length: 8 }, (_, i) => copyName(at(27, 10, i)));
    const yesterday = [copyName(at(26, 8)), copyName(at(26, 20))];
    expect(copiesToRemove([...today, ...yesterday, "holiday.oreel"]).sort()).toEqual([yesterday[0], ...today.slice(0, 3)].sort());
  });

  it("writes whole project files, keeps other people's files, and follows a rename", async () => {
    await saveBackupCopy(folder, { projectId: "p1", projectName: "First", timestamp: at(27, 10), data: project("p1", "First") });
    const dir = path.join(folder, "First (p1)");
    fs.writeFileSync(path.join(dir, "notes.txt"), "mine");
    for (let i = 0; i < 7; i++) await saveBackupCopy(folder, { projectId: "p1", projectName: "Renamed", timestamp: at(27, 11, i), data: project("p1", "Renamed", { i }) });
    expect(fs.readdirSync(folder)).toEqual(["First (p1)"]);
    expect(fs.readdirSync(dir).sort()).toEqual([...[2, 3, 4, 5, 6].map((i) => copyName(at(27, 11, i))), "notes.txt"].sort());
    expect(await listBackupCopies(folder)).toEqual([{ path: path.join(dir, copyName(at(27, 11, 6))), projectId: "p1", projectName: "Renamed", timestamp: at(27, 11, 6) }]);
  });

  it("passes over a damaged copy for the one before it", async () => {
    await saveBackupCopy(folder, { projectId: "p1", projectName: "A", timestamp: at(26), data: project("p1", "A") });
    await saveBackupCopy(folder, { projectId: "p1", projectName: "A", timestamp: at(27), data: '{"id":"p1","na' });
    expect((await listBackupCopies(folder)).map((c) => c.timestamp)).toEqual([at(26)]);
  });

  it("a missing folder is an empty list, and saving into an unplugged drive says so", async () => {
    expect(await listBackupCopies(path.join(folder, "gone"))).toEqual([]);
    const file = path.join(folder, "file");
    fs.writeFileSync(file, "");
    await expect(saveBackupCopy(file, { projectId: "p", projectName: "P", timestamp: at(27), data: "{}" })).rejects.toThrow();
  });

  it("is on by default and remembers the chosen folder", async () => {
    const settings = path.join(folder, "backup.json");
    expect(await readBackupSettings(settings, "/docs")).toEqual({ enabled: true, folder: "/docs" });
    await writeBackupSettings(settings, { enabled: false, folder });
    expect(await readBackupSettings(settings, "/docs")).toEqual({ enabled: false, folder });
  });

  it("keeps the copies made before an update apart: not offered at the start and not cleaned up", async () => {
    const before = path.join(folder, beforeUpdateFolder("2.1.0"));
    const { path: kept } = await saveBackupCopy(before, { projectId: "p1", projectName: "Old", timestamp: at(20), data: project("p1", "Old") });
    for (let i = 0; i < 9; i++) await saveBackupCopy(folder, { projectId: "p1", projectName: "Old", timestamp: at(27, 11, i), data: project("p1", "Old", { i }) });
    expect(JSON.parse(fs.readFileSync(kept, "utf8")).name).toBe("Old");
    expect((await listBackupCopies(folder)).map((copy) => copy.path)).toHaveLength(1);
    expect((await listBackupCopies(folder))[0].path).not.toContain("Before update");
    for (const version of ["../x", "2/1", "", "2.1.0 "]) expect(UPDATE_VERSION.test(version), version).toBe(false);
  });
});
