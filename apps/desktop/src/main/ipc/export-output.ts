import path from "node:path";
import { promises as fs } from "node:fs";

/**
 * Where a queued export is written. The video is built beside its destination under a working name and takes the
 * final name only once it is complete and checked, so a crash never leaves a broken file under the real name and
 * never destroys a good one that was already there.
 */
const WORK_MARK = ".unfinished";

export function workPathFor(destination: string): string {
  const { dir, name, ext } = path.parse(destination);
  return path.join(dir, `${name}${WORK_MARK}${ext}`);
}

const exists = (file: string): Promise<boolean> => fs.access(file).then(() => true, () => false);

/** "movie.mp4", then "movie (2).mp4"...: a default location never overwrites an earlier export. */
async function freeName(file: string): Promise<string> {
  const { dir, name, ext } = path.parse(file);
  let candidate = file;
  for (let n = 2; (await exists(candidate)) || (await exists(workPathFor(candidate))); n++) candidate = path.join(dir, `${name} (${n})${ext}`);
  return candidate;
}

/** The destination the person chose, or a free name in the videos folder. */
export async function prepareOutput(args: { destination?: string; fileName: string }, videosDir: string): Promise<{ destination: string; workPath: string }> {
  let destination = args.destination;
  if (destination) {
    if (!path.isAbsolute(destination) || destination.includes("\0")) throw new Error("The export needs a full file path.");
    const folder = path.dirname(destination);
    if (!(await exists(folder))) throw new Error(`The folder for this export cannot be found: ${folder}. Reconnect the drive or export to another folder.`);
  } else {
    const folder = path.join(videosDir, "TutorCut");
    await fs.mkdir(folder, { recursive: true });
    destination = await freeName(path.join(folder, path.basename(args.fileName)));
  }
  return { destination, workPath: workPathFor(destination) };
}

/** Give the finished video its real name. */
export async function finishOutput(args: { destination: string }): Promise<{ path: string; bytes: number }> {
  await fs.rename(workPathFor(args.destination), args.destination);
  return { path: args.destination, bytes: (await fs.stat(args.destination)).size };
}

export async function discardOutput(destination: string): Promise<void> {
  if (path.isAbsolute(destination)) await fs.rm(workPathFor(destination), { force: true }).catch(() => undefined);
}
