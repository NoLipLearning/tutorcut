/**
 * The second copy of every project (desktop): ordinary project files in a folder the user can see. Auto-save writes to
 * the app's own storage; each of those saves is also copied here, at most once a minute and always when the app closes.
 */
import type { Project } from "@openreel/core";
import type { AutoSaveManager, AutoSaveMetadata } from "./auto-save";
import { keepMediaBeside } from "./kept-media";

const BACKUP_PREFIX = "backup:";
export const BACKUP_INTERVAL_MS = 60_000;

export const isBackupId = (saveId: string): boolean => saveId.startsWith(BACKUP_PREFIX);

export async function readBackupProject(saveId: string): Promise<Project | null> {
  try {
    const text = await window.openreel!.fs.readFile(saveId.slice(BACKUP_PREFIX.length));
    const project = JSON.parse(text) as Project;
    return typeof project?.id === "string" && Array.isArray(project.mediaLibrary?.items) ? project : null;
  } catch (error) {
    console.warn("[Backup] Could not read the copy:", error);
    return null;
  }
}

/** Copies that hold something auto-save does not: a project it lost, or a newer version. */
export async function backupsBeyond(saves: readonly AutoSaveMetadata[]): Promise<AutoSaveMetadata[]> {
  const copies = await window.openreel?.backups?.list().catch(() => []);
  return (copies ?? [])
    // File names carry whole seconds, so the copy of a save looks up to a second older than it.
    .filter((copy) => !saves.some((save) => save.projectId === copy.projectId && save.timestamp >= copy.timestamp))
    .map((copy) => ({ id: BACKUP_PREFIX + copy.path, projectId: copy.projectId, projectName: copy.projectName, timestamp: copy.timestamp, slot: -1, isRecovery: true }));
}

/** Media made in the app lives only in the storage this copy is there to survive, so it goes beside the copy too. */
async function keepMediaOf(copy: Copy, path: string): Promise<void> {
  const project = JSON.parse(copy.data) as Project;
  const { loadMediaBlob } = await import("./media-storage");
  const kept = await keepMediaBeside(path, project, (item) => loadMediaBlob(item.id));
  if (kept.project !== project) await window.openreel!.fs.writeFile(path, JSON.stringify(kept.project));
  if (kept.failed.length) throw new Error(`Could not write ${kept.failed.slice(0, 3).join(", ")}`);
}

type Copy = { projectId: string; projectName: string; timestamp: number; data: string };

/**
 * Every project once more in a folder of its own, kept for good, before a new version of the app may open them. Rejects
 * when one of them could not be written, so that the update waits.
 */
export async function backupBeforeUpdate(version: string, manager: Pick<AutoSaveManager, "newestOfEach">): Promise<number> {
  const bridge = window.openreel?.backups;
  if (!bridge) return 0;
  const copies = await manager.newestOfEach();
  for (const copy of copies) {
    const saved = await bridge.save({ ...copy, beforeUpdateTo: version });
    if (!saved?.path) throw new Error(copy.projectName);
    await keepMediaOf(copy, saved.path);
  }
  return copies.length;
}

export class BackupCopies {
  private waiting: Copy | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private lastProject = "";
  private lastWrite = 0;
  private listeners = new Set<(problem: string | null) => void>();
  problem: string | null = null;

  start(manager: AutoSaveManager): () => void {
    const saved = (event?: unknown): void => {
      const copy = event as Partial<Copy> | undefined;
      if (!window.openreel?.backups || !copy?.data || !copy.projectId || !copy.timestamp) return;
      // Switching projects must not drop the last minute of the one before.
      if (this.waiting && this.waiting.projectId !== copy.projectId) void this.flush();
      this.waiting = { projectId: copy.projectId, projectName: copy.projectName ?? "", timestamp: copy.timestamp, data: copy.data };
      const due = copy.projectId === this.lastProject ? this.lastWrite + BACKUP_INTERVAL_MS - Date.now() : 0;
      if (due <= 0) void this.flush();
      else this.timer ??= setTimeout(() => void this.flush(), due);
    };
    manager.on("saved", saved);
    return () => {
      manager.off("saved", saved);
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
    };
  }

  /** Write the waiting copy now. Never rejects: a missing backup drive must not get in the way of saving or closing. */
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const copy = this.waiting;
    this.waiting = null;
    if (copy) {
      this.lastProject = copy.projectId;
      this.lastWrite = Date.now();
      this.writing = this.writing.then(async () => {
        try {
          const saved = await window.openreel?.backups?.save(copy);
          if (saved?.path) await keepMediaOf(copy, saved.path);
          this.report(null);
        } catch (error) {
          this.report(error instanceof Error ? error.message : String(error));
        }
      });
    }
    return this.writing;
  }

  onProblem(listener: (problem: string | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private report(problem: string | null): void {
    const changed = (problem === null) !== (this.problem === null);
    this.problem = problem;
    if (changed) for (const listener of this.listeners) listener(problem);
  }
}

export const backupCopies = new BackupCopies();
