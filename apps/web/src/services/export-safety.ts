import { translateNow } from "@openreel/i18n/translate";
import {
  diskSpaceProblem,
  estimateExportBytes,
  expectedExport,
  findExportProblem,
  FinishedExportError,
  readFinishedFile,
  type FinishedFileFacts,
  type Project,
  type VideoExportSettings,
} from "@openreel/core";

/**
 * The guard rails around every video export: refuse early when the disk is too full, and read the finished file
 * back before telling the person it is saved. A check that cannot run never fails an export; a check that finds
 * the file incomplete always does.
 */
type CheckSettings = Partial<VideoExportSettings>;

/** A destination that lets the export look at the finished file before it is handed over (downloaded or left in place). */
export type CheckedWritable = FileSystemWritableFileStream & { checkFinished?: (file: Blob) => Promise<void> };

/** A check on a file this browser is slow to open must not hold the export back forever. */
const CHECK_TIMEOUT_MS = 90_000;

function withTimeout<T>(work: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), CHECK_TIMEOUT_MS); })]).finally(() => clearTimeout(timer));
}

function judge(project: Project, settings: CheckSettings, facts: FinishedFileFacts): void {
  const problem = findExportProblem(expectedExport(project, { frameRate: settings.frameRate ?? 30, range: settings.range }), facts);
  if (!problem) return;
  console.error("[export] the finished file failed its check:", problem, facts);
  throw new FinishedExportError(problem);
}

/** Check a finished file held by the browser. Throws `FinishedExportError` when it is incomplete. */
export async function checkFinishedBlob(file: Blob, project: Project, settings: CheckSettings): Promise<void> {
  if (file.size === 0) throw new FinishedExportError("empty");
  // MXF is only written by the desktop app, and only ffmpeg reads it.
  if (settings.format === "mxf") return;
  let facts: FinishedFileFacts | null;
  try {
    facts = await withTimeout(readFinishedFile(file, settings.frameRate ?? 30));
  } catch (error) {
    // The file was written by the same library: if it cannot open it again, the file is broken.
    console.error("[export] the finished file could not be opened:", error);
    throw new FinishedExportError("unreadable");
  }
  if (facts) judge(project, settings, facts);
}

/** Check a finished file on disk (desktop app, through ffmpeg). */
export async function checkFinishedPath(path: string, project: Project, settings: CheckSettings): Promise<void> {
  const check = window.openreel?.export?.checkFile;
  if (!check || !path) return;
  const expected = expectedExport(project, { frameRate: settings.frameRate ?? 30, range: settings.range });
  let facts: FinishedFileFacts | null;
  try {
    facts = await check({ path, ...expected });
  } catch (error) {
    console.warn("[export] the finished file could not be checked:", error);
    return;
  }
  if (facts) judge(project, settings, facts);
}

export interface RoomArgs {
  /** Desktop: the file the export writes. */
  readonly path?: string;
  /** Desktop: how many copies of the video the export keeps in the working folder while it runs. */
  readonly scratchCopies?: number;
  /** Browser: the file is built in browser storage first (not written straight to a chosen file). */
  readonly inBrowserStorage?: boolean;
}

/** Names of the files on the timeline that can no longer be read: moved, deleted, or on a drive that is not connected. */
export async function unreadableMedia(project: Project): Promise<string[]> {
  const used = new Set(project.timeline.tracks.flatMap((track) => track.clips.map((clip) => clip.mediaId)));
  const names = await Promise.all(
    project.mediaLibrary.items
      .filter((item) => used.has(item.id) && item.blob instanceof Blob && item.blob.size > 0)
      .map(async (item) => {
        try {
          await item.blob!.slice(0, 1).arrayBuffer();
          return null;
        } catch {
          return item.name;
        }
      }),
  );
  return names.filter((name): name is string => name !== null);
}

/** Says which files are missing. Used before an export, and to explain one that failed halfway. */
export async function missingMediaError(project: Project): Promise<Error | null> {
  const missing = await unreadableMedia(project);
  if (missing.length === 0) return null;
  const files = missing.slice(0, 3).join(", ") + (missing.length > 3 ? ` (+${missing.length - 3})` : "");
  return new Error(translateNow("These files cannot be read: {files}. Connect the drive they are on, or put them back, then export again.", { files }));
}

/** Throws a plain message when a file is missing or the export would not fit on the disk. Unknown free space lets the export try. */
export async function assertReadyToExport(project: Project, settings: VideoExportSettings, args: RoomArgs): Promise<void> {
  const missing = await missingMediaError(project);
  if (missing) throw missing;
  const bytes = estimateExportBytes(settings, expectedExport(project, settings).durationSeconds);
  const complain = (freeBytes: number | null, neededBytes: number): void => {
    const problem = diskSpaceProblem({ freeBytes, neededBytes });
    if (problem) throw new Error(problem);
  };
  const free = window.openreel?.export?.freeSpace;
  if (free) {
    const space = await free(args.path).catch(() => null);
    if (!space) return;
    if (args.path) complain(space.destination, bytes);
    if (args.scratchCopies) complain(space.scratch, bytes * args.scratchCopies);
    return;
  }
  if (!args.inBrowserStorage || typeof navigator.storage?.estimate !== "function") return;
  const estimate = await navigator.storage.estimate().catch(() => null);
  if (estimate?.quota !== undefined) complain(estimate.quota - (estimate.usage ?? 0), bytes);
}
