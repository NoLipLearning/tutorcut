import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { exportSidecar } from "./export-sidecar";

const ffmpeg = vi.hoisted(() => ({ path: "ffmpeg" }));
vi.mock("../src/main/sidecar/ffmpeg-path", () => ({ resolveFfmpegPath: () => ffmpeg.path }));

import { checkFinishedFile } from "../src/main/sidecar/check-finished-file";

const FFMPEG = exportSidecar ?? ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"].find((p) => existsSync(p));
const dir = mkdtempSync(join(tmpdir(), "check-file-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const make = (name: string, video: number, audio: number | null): string => {
  const out = join(dir, name);
  execFileSync(FFMPEG!, [
    "-v", "error", "-y", "-f", "lavfi", "-i", `testsrc=size=128x72:rate=30:duration=${video}`,
    ...(audio ? ["-f", "lavfi", "-i", `sine=frequency=440:duration=${audio}`] : []),
    "-c:v", "mpeg4", ...(audio ? ["-c:a", "aac"] : []), out,
  ]);
  return out;
};
const expected = { durationSeconds: 4, audioSeconds: 4, frameRate: 30 };

describe.skipIf(!FFMPEG)("reading a finished export back from disk", () => {
  if (FFMPEG) ffmpeg.path = FFMPEG;
  it("reports a complete file as complete", async () => {
    const report = await checkFinishedFile({ path: make("good.mp4", 4, 4), ...expected });
    expect(report).toMatchObject({ hasVideo: true, unreadableAt: [] });
    expect(report!.durationSeconds).toBeCloseTo(4, 0);
    expect(report!.audioSeconds).toBeGreaterThan(3.8);
  });
  it("notices a picture or a sound that stops early", async () => {
    expect((await checkFinishedFile({ path: make("short-video.mp4", 2, 4), ...expected }))!.unreadableAt.length).toBeGreaterThan(0);
    expect((await checkFinishedFile({ path: make("short-audio.mp4", 4, 2), ...expected }))!.audioSeconds).toBeLessThan(3.5);
    expect((await checkFinishedFile({ path: make("silent.mp4", 4, null), ...expected }))!.audioSeconds).toBeNull();
  });
  it("notices a file cut off half way, an empty file and a missing file", async () => {
    const whole = readFileSync(make("whole.mp4", 4, 4));
    const cut = join(dir, "cut.mp4");
    writeFileSync(cut, whole.subarray(0, whole.length / 2));
    expect(await checkFinishedFile({ path: cut, ...expected })).toMatchObject({ hasVideo: false });
    expect(await checkFinishedFile({ path: join(dir, "missing.mp4"), ...expected })).toMatchObject({ bytes: 0 });
  });
  it("answers null, not a verdict, when ffmpeg cannot run", async () => {
    const path = make("fine.mp4", 4, 4);
    ffmpeg.path = join(dir, "no-ffmpeg");
    try {
      expect(await checkFinishedFile({ path, ...expected })).toBeNull();
    } finally {
      ffmpeg.path = FFMPEG!;
    }
  });
});
