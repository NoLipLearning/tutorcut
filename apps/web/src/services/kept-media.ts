/**
 * Media made inside the app (a cut-out, a voice-over, separated audio, a freeze frame, a downloaded or pasted picture)
 * has no file of its own on disk: a project file saved without it would open with that media missing. On desktop every
 * save therefore writes such media into the `Media` folder beside the project file and records where it is. Opening the
 * project finds it there, also after the whole folder has moved (`reconnectKnownPaths`).
 */
import type { MediaItem, Project } from "@openreel/core";

const CHUNK = 8 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif", "image/bmp": "bmp",
  "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/ogg": "ogg", "audio/flac": "flac", "audio/webm": "webm",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/x-matroska": "mkv",
};

export interface KeptMedia {
  /** The project to write: the same edit, with the place of each kept file filled in. */
  project: Project;
  /** Names of media that could not be written. */
  failed: string[];
}

/** Same media, same name: saving again finds the file already there. */
export function keptFileName(item: MediaItem, blob: Blob): string {
  const full = item.sourceFile?.name || item.name || "Media";
  const dot = full.lastIndexOf(".");
  const known = dot > 0 && /^[a-z0-9]{2,5}$/i.test(full.slice(dot + 1));
  const extension = known ? full.slice(dot + 1) : EXTENSIONS[blob.type.split(";")[0].trim().toLowerCase()] ?? "";
  // Characters Windows refuses, control characters, and trailing dots or spaces.
  // eslint-disable-next-line no-control-regex
  const cleaned = (known ? full.slice(0, dot) : full).replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).replace(/[. ]+$/, "") || "Media";
  let hash = 5381;
  for (const char of `${item.id}|${blob.size}|${item.sourceFile?.lastModified ?? 0}`) hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  const mark = ` (${hash.toString(36)})`;
  return `${cleaned.endsWith(mark) ? cleaned : cleaned + mark}${extension ? `.${extension}` : ""}`;
}

async function writeBlob(path: string, blob: Blob): Promise<void> {
  const fs = window.openreel!.fs;
  const handle = await fs.openWrite(path);
  try {
    for (let at = 0; at < blob.size; at += CHUNK) await fs.writeChunk(handle, await blob.slice(at, at + CHUNK).arrayBuffer(), at);
    await fs.closeWrite(handle);
  } catch (error) {
    await fs.abortWrite(handle).catch(() => undefined);
    throw error;
  }
}

async function exists(path: string, blob: Blob): Promise<boolean> {
  const there = (await window.openreel!.ingest?.stat([path]).catch(() => null))?.[path];
  return !!there?.exists && there.size === blob.size;
}

/** `Media/<name> (<mark>).<extension>`, as `keptFileName` makes them. */
const KEPT = /[\\/]Media[\\/][^\\/]* \([a-z0-9]+\)(\.[a-z0-9]{2,5})?$/i;

let queue: Promise<unknown> = Promise.resolve();

/** Never rejects: a full or read-only drive must not stop the project file itself from being saved. */
export function keepMediaBeside(projectFile: string, project: Project, blobOf: (item: MediaItem) => Blob | null | Promise<Blob | null> = (item) => item.blob ?? null): Promise<KeptMedia> {
  const run = queue.then(() => keep(projectFile, project, blobOf));
  queue = run;
  return run;
}

async function keep(projectFile: string, project: Project, blobOf: (item: MediaItem) => Blob | null | Promise<Blob | null>): Promise<KeptMedia> {
  const failed: string[] = [];
  // Without a file of its own, or kept beside a project before (this folder may be another one, or have lost it).
  const loose = (project.mediaLibrary?.items ?? []).filter((item) => !item.isPending && !item.nativeSource?.path && (!item.sourceFile?.path || KEPT.test(item.sourceFile.path)));
  if (!loose.length || !window.openreel?.fs.openWrite) return { project, failed };
  const sep = projectFile.includes("\\") && !projectFile.includes("/") ? "\\" : "/";
  const folder = `${projectFile.slice(0, projectFile.lastIndexOf(sep))}${sep}Media${sep}`;
  const sources = new Map<string, MediaItem["sourceFile"]>();
  for (const item of loose) {
    try {
      const blob = await blobOf(item);
      if (!(blob instanceof Blob) || !blob.size) continue;
      const name = keptFileName(item, blob), path = folder + name, before = item.sourceFile?.path;
      // Somebody's own file that only looks like one of ours stays where it is.
      if (before && before.split(/[\\/]/).pop() !== name) continue;
      if (!(await exists(path, blob))) await writeBlob(path, blob);
      // The recorded name keeps its extension, which is what tells the importer the kind of file.
      const recorded = item.sourceFile?.name;
      sources.set(item.id, {
        ...item.sourceFile,
        name: recorded && /\.[a-z0-9]{2,5}$/i.test(recorded) ? recorded : name,
        size: blob.size,
        lastModified: item.sourceFile?.lastModified ?? 0,
        path,
      });
    } catch (error) {
      console.warn(`[KeptMedia] Could not write ${item.name}:`, error);
      failed.push(item.name);
    }
  }
  if (!sources.size) return { project, failed };
  return {
    project: { ...project, mediaLibrary: { ...project.mediaLibrary, items: project.mediaLibrary.items.map((item) => (sources.has(item.id) ? { ...item, sourceFile: sources.get(item.id) } : item)) } },
    failed,
  };
}
