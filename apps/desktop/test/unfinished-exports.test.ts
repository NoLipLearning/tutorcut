import { mkdtempSync, promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { UnfinishedExport, isExportJobId, sweepUnfinished, unfinishedKey } from "../src/main/sidecar/unfinished-exports";
import { finishOutput, prepareOutput, workPathFor } from "../src/main/ipc/export-output";
import { SegmentSession } from "../src/main/sidecar/segment-session";
import type { ExportArgs } from "../src/main/sidecar/export-job";

// Every test works in a fresh folder of its own under the system temp folder.
let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "unfinished-"));
});
const JOB = "3f2b8c1e-0000-4000-8000-000000000001";
const put = async (dir: string, name: string, text: string): Promise<string> => {
  const file = join(dir, name);
  await fs.writeFile(file, text);
  return file;
};

describe("the kept pieces of a long export", () => {
  it("come back after a restart", async () => {
    const first = await UnfinishedExport.open(root, JOB, "k");
    await first.recordSegment(1, await put(first.dir, "segment-0001.ts", "one"));
    await first.recordSegment(0, await put(first.dir, "segment-0000.ts", "zero"));
    await put(first.dir, "audio.wav", "sound");
    await first.recordAudio();
    const again = await UnfinishedExport.open(root, JOB, "k");
    expect([...again.finishedSegments].sort()).toEqual([0, 1]);
    expect(again.audioFinished).toBe(true);
  });

  it("leave out a piece that was only half written, or changed", async () => {
    const first = await UnfinishedExport.open(root, JOB, "k");
    const file = await put(first.dir, "segment-0000.ts", "complete");
    await first.recordSegment(0, file);
    await put(first.dir, "segment-0001.ts", "never recorded");
    await fs.writeFile(file, "cut");
    expect((await UnfinishedExport.open(root, JOB, "k")).finishedSegments).toEqual([]);
  });

  it("are not reused by a different export", async () => {
    const first = await UnfinishedExport.open(root, JOB, unfinishedKey({ width: 1920 }));
    await first.recordSegment(0, await put(first.dir, "segment-0000.ts", "x"));
    expect((await UnfinishedExport.open(root, JOB, unfinishedKey({ width: 1280 }))).finishedSegments).toEqual([]);
  });

  it("survive a manifest that cannot be read", async () => {
    const first = await UnfinishedExport.open(root, JOB, "k");
    await put(first.dir, "manifest.json", "{ broken");
    expect((await UnfinishedExport.open(root, JOB, "k")).finishedSegments).toEqual([]);
  });

  it("are kept for two weeks", async () => {
    const { dir } = await UnfinishedExport.open(root, JOB, "k");
    expect(await sweepUnfinished(root, Date.now() + 24 * 3600_000)).toBe(0);
    expect((await fs.stat(dir)).isDirectory()).toBe(true);
    expect(await sweepUnfinished(root, Date.now() + 15 * 24 * 3600_000)).toBe(1);
  });

  it("only accept a plain job id as a folder name", () => {
    expect(isExportJobId(JOB)).toBe(true);
    for (const bad of ["", "..", "a/b", "a\\b", "with space", "short"]) expect(isExportJobId(bad)).toBe(false);
  });
});

describe("a segment session that continues", () => {
  const segments = [0, 1, 2].map((index) => ({ index, startFrame: index * 10, endFrame: (index + 1) * 10 }));
  const session = (finished?: number[]) => new SegmentSession({ args: { codec: "h264", totalFrames: 30 } as ExportArgs, segments, dir: root, finished });

  it("hands out only what is missing", () => {
    const run = session([0, 2]);
    expect(run.framesDone).toBe(20);
    expect(run.take()?.index).toBe(1);
    expect(run.take()).toBeNull();
    run.complete(1, 10);
    expect(run.allComplete).toBe(true);
  });

  it("hands a lost piece out again, once", () => {
    const run = session();
    expect(run.take()?.index).toBe(0);
    run.putBack(0);
    run.putBack(0);
    expect([run.take()?.index, run.take()?.index, run.take()?.index, run.take()]).toEqual([0, 1, 2, null]);
    run.complete(0, 10);
    run.putBack(0);
    expect(run.take()).toBeNull();
  });
});

describe("where a queued export goes", () => {
  it("takes the real name only when it is complete", async () => {
    const destination = await put(root, "movie.mp4", "the good old file");
    const out = await prepareOutput({ destination, fileName: "movie.mp4" }, root);
    expect(out.workPath).toBe(workPathFor(destination));
    await fs.writeFile(out.workPath, "new video");
    expect(await fs.readFile(destination, "utf8")).toBe("the good old file");
    expect(await finishOutput({ destination })).toEqual({ path: destination, bytes: 9 });
    expect(await fs.readFile(destination, "utf8")).toBe("new video");
  });

  it("uses the videos folder without overwriting an earlier export", async () => {
    const first = await prepareOutput({ fileName: "a.mp4" }, root);
    expect(first.destination).toBe(join(root, "TutorCut", "a.mp4"));
    await fs.writeFile(first.destination, "x");
    expect((await prepareOutput({ fileName: "a.mp4" }, root)).destination).toBe(join(root, "TutorCut", "a (2).mp4"));
  });

  it("says when the drive is gone", async () => {
    await expect(prepareOutput({ destination: join(root, "gone", "a.mp4"), fileName: "a.mp4" }, root)).rejects.toThrow("Reconnect the drive");
  });
});
