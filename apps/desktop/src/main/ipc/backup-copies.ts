/**
 * A second copy of every project, as ordinary project files in a folder the user can see (Documents, or another
 * drive they choose). Auto-save lives inside the browser's storage; this is what is left when that storage is lost.
 *
 *   <folder>/<project name> (<last 8 characters of the id>)/2026-12-27 15.04.05.oreel
 *
 * Only files with exactly that name shape are ever removed, so anything else in the folder is safe.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { writeTextFile } from "./fs";

const COPY_NAME = /^(\d{4})-(\d\d)-(\d\d) (\d\d)\.(\d\d)\.(\d\d)\.oreel$/;
/** The newest copies, then the last one of each earlier day. */
export const NEWEST_KEPT = 5;
export const DAYS_KEPT = 14;
const MAX_LISTED = 20;

export interface BackupSettings {
  enabled: boolean;
  folder: string;
}
export interface BackupCopy {
  path: string;
  projectId: string;
  projectName: string;
  timestamp: number;
}

const two = (n: number): string => String(n).padStart(2, "0");

export function copyName(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.oreel`;
}

export function copyTime(name: string): number | null {
  const m = COPY_NAME.exec(name);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null;
}

export function projectFolderName(projectName: string, projectId: string): string {
  // Characters Windows refuses, control characters, and trailing dots or spaces.
  // eslint-disable-next-line no-control-regex
  const safe = projectName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60).replace(/[. ]+$/, "");
  return `${safe || "Project"} (${idTag(projectId)})`;
}
const idTag = (projectId: string): string => projectId.replace(/[^a-zA-Z0-9]/g, "").slice(-8) || "project";

/** Which of a project's copies are no longer needed. */
export function copiesToRemove(names: readonly string[]): string[] {
  const copies = names.filter((name) => copyTime(name) !== null).sort().reverse();
  const days = new Set<string>();
  return copies.filter((name, index) => {
    const day = name.slice(0, 10);
    const lastOfDay = !days.has(day);
    if (lastOfDay) days.add(day);
    return index >= NEWEST_KEPT && !(lastOfDay && days.size <= DAYS_KEPT);
  });
}

export async function readBackupSettings(file: string, defaultFolder: string): Promise<BackupSettings> {
  try {
    const raw = JSON.parse(await fs.readFile(file, "utf8")) as Partial<BackupSettings>;
    return { enabled: raw.enabled !== false, folder: typeof raw.folder === "string" && path.isAbsolute(raw.folder) ? raw.folder : defaultFolder };
  } catch {
    return { enabled: true, folder: defaultFolder };
  }
}

export async function writeBackupSettings(file: string, settings: BackupSettings): Promise<BackupSettings> {
  await writeTextFile({ path: file, data: JSON.stringify(settings, null, 2) });
  return settings;
}

export const UPDATE_VERSION = /^\d[\w.+-]{0,39}$/;
/** `<folder>/Before update to 2.1.0/<project>/…`: never offered on the start screen, never cleaned up. */
export const beforeUpdateFolder = (version: string): string => `Before update to ${version}`;

const writing = new Set<Promise<unknown>>();

/** The app closes only once the copies it was asked for are written (or after `limitMs`, for a drive that hangs). */
export async function backupsWritten(limitMs = 4000): Promise<void> {
  if (writing.size === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.allSettled([...writing]), new Promise((resolve) => (timer = setTimeout(resolve, limitMs)))]);
  clearTimeout(timer);
}

export function trackBackup<T>(write: Promise<T>): Promise<T> {
  writing.add(write);
  void write.catch(() => undefined).finally(() => writing.delete(write));
  return write;
}

async function names(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

export async function saveBackupCopy(
  folder: string,
  copy: { projectId: string; projectName: string; timestamp: number; data: string },
): Promise<{ path: string }> {
  // A renamed project keeps its folder: the id at the end is what identifies it.
  const tag = `(${idTag(copy.projectId)})`;
  const dir = path.join(folder, (await names(folder)).find((name) => name.endsWith(tag)) ?? projectFolderName(copy.projectName, copy.projectId));
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, copyName(copy.timestamp));
  await writeTextFile({ path: file, data: copy.data });
  for (const old of copiesToRemove(await names(dir))) await fs.rm(path.join(dir, old), { force: true }).catch(() => undefined);
  return { path: file };
}

/** The newest readable copy of each project, newest first. A damaged copy is passed over for the one before it. */
export async function listBackupCopies(folder: string): Promise<BackupCopy[]> {
  const projects = await Promise.all(
    (await names(folder)).map(async (project) => {
      const dir = path.join(folder, project);
      const copies = (await names(dir)).filter((name) => copyTime(name) !== null).sort().reverse();
      return { dir, copies };
    }),
  );
  const newest = projects.filter((p) => p.copies.length > 0).sort((a, b) => (a.copies[0] < b.copies[0] ? 1 : -1)).slice(0, MAX_LISTED);
  const found: BackupCopy[] = [];
  for (const { dir, copies } of newest) {
    for (const name of copies) {
      try {
        const project = JSON.parse(await fs.readFile(path.join(dir, name), "utf8")) as { id?: unknown; name?: unknown };
        if (typeof project.id !== "string" || typeof project.name !== "string") continue;
        found.push({ path: path.join(dir, name), projectId: project.id, projectName: project.name, timestamp: copyTime(name)! });
        break;
      } catch {
        /* damaged or unreadable: try the copy before it */
      }
    }
  }
  return found;
}
