import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * The finished pieces of a long export, kept outside the temp folder so a crash, a power cut or closing the app does
 * not throw them away. Each export owns one folder, named after its queue job:
 *
 *   manifest.json   what the pieces belong to, and which of them are known to be complete
 *   segment-*.ts    the encoded pieces
 *   audio.wav       the rendered sound
 *
 * A piece enters the manifest only after its bytes were flushed to the disk, so everything listed can be trusted.
 */
interface Manifest {
  /** Hash of everything that decides what the pieces look like. A different export never reuses them. */
  key: string;
  segments: Array<{ index: number; file: string; bytes: number }>;
  audioBytes: number | null;
}

/** An unfinished export nobody came back to is removed after this long. */
export const UNFINISHED_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const MANIFEST = "manifest.json";
export const isExportJobId = (id: string): boolean => JOB_ID.test(id);
const JOB_ID = /^[A-Za-z0-9-]{8,64}$/;

export const unfinishedKey = (parts: unknown): string => createHash("sha256").update(JSON.stringify(parts)).digest("hex");

function folderOf(root: string, jobId: string): string {
  if (!isExportJobId(jobId)) throw new Error("Invalid export job id.");
  return path.join(root, jobId);
}

async function flushFile(file: string): Promise<number> {
  const handle = await fs.open(file, "r+");
  try {
    await handle.sync();
    return (await handle.stat()).size;
  } finally {
    await handle.close();
  }
}

const sizeOf = (file: string): Promise<number> => fs.stat(file).then((stat) => stat.size, () => -1);

export class UnfinishedExport {
  private chain: Promise<void> = Promise.resolve();

  private constructor(readonly dir: string, private manifest: Manifest) {}

  /** Open the folder of a job. Pieces of a different export, or whose bytes do not match, are dropped. */
  static async open(root: string, jobId: string, key: string): Promise<UnfinishedExport> {
    const dir = folderOf(root, jobId);
    let manifest: Manifest | null = null;
    try {
      const read = JSON.parse(await fs.readFile(path.join(dir, MANIFEST), "utf8")) as Manifest;
      if (read.key === key && Array.isArray(read.segments)) manifest = read;
    } catch {
      /* first run, or a manifest that was never written */
    }
    if (!manifest) {
      await fs.rm(dir, { recursive: true, force: true });
      await fs.mkdir(dir, { recursive: true });
      return new UnfinishedExport(dir, { key, segments: [], audioBytes: null });
    }
    const segments: Manifest["segments"] = [];
    for (const piece of manifest.segments) {
      if (path.basename(piece.file) === piece.file && piece.bytes > 0 && (await sizeOf(path.join(dir, piece.file))) === piece.bytes) segments.push(piece);
    }
    const audioBytes = manifest.audioBytes !== null && (await sizeOf(path.join(dir, "audio.wav"))) === manifest.audioBytes ? manifest.audioBytes : null;
    return new UnfinishedExport(dir, { key, segments, audioBytes });
  }

  get audioPath(): string {
    return path.join(this.dir, "audio.wav");
  }

  get finishedSegments(): number[] {
    return this.manifest.segments.map((piece) => piece.index);
  }

  get audioFinished(): boolean {
    return this.manifest.audioBytes !== null;
  }

  recordSegment(index: number, file: string): Promise<void> {
    return this.update(async () => {
      const bytes = await flushFile(file);
      this.manifest.segments = [...this.manifest.segments.filter((piece) => piece.index !== index), { index, file: path.basename(file), bytes }];
    });
  }

  recordAudio(): Promise<void> {
    return this.update(async () => {
      this.manifest.audioBytes = await flushFile(this.audioPath);
    });
  }

  private update(change: () => Promise<void>): Promise<void> {
    const next = this.chain.then(async () => {
      await change();
      const file = path.join(this.dir, MANIFEST);
      await fs.writeFile(`${file}.new`, JSON.stringify(this.manifest), "utf8");
      await flushFile(`${file}.new`);
      await fs.rename(`${file}.new`, file);
    });
    // Losing a record only means that piece is rendered again.
    this.chain = next.catch(() => undefined);
    return this.chain;
  }

  settled(): Promise<void> {
    return this.chain;
  }
}

export async function discardUnfinished(root: string, jobId: string): Promise<void> {
  await fs.rm(folderOf(root, jobId), { recursive: true, force: true }).catch(() => undefined);
}

export async function sweepUnfinished(root: string, now: number = Date.now(), maxAgeMs: number = UNFINISHED_TTL_MS): Promise<number> {
  const names = await fs.readdir(root).catch(() => [] as string[]);
  let removed = 0;
  for (const name of names) {
    const dir = path.join(root, name);
    // The folder's own date changes whenever a piece or the manifest is added.
    const stat = await fs.lstat(dir).catch(() => null);
    if (!stat?.isDirectory() || now - stat.mtimeMs <= maxAgeMs) continue;
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    removed++;
  }
  return removed;
}
