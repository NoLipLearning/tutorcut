/**
 * "Eric loses nothing": the BUILT desktop app is force-closed (SIGKILL: no quit handlers, no flush) again and again.
 *
 * Needs a build with the test hook:  VITE_OPENREEL_E2E=1 pnpm --filter @openreel/desktop build
 * Opt in:  OPENREEL_DESKTOP_CRASH=1 FFMPEG=... FFPROBE=... npx vitest run test/crash-electron.test.ts
 * OPENREEL_ELECTRON_ARGS adds launch flags (a machine without a GPU, or running as root, needs some).
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const FFPROBE = process.env.FFPROBE ?? "ffprobe";
const enabled = process.env.OPENREEL_DESKTOP_CRASH === "1" && fs.existsSync(path.join(root, "apps/desktop/dist/main/index.js"));
const d = enabled ? describe : describe.skip;
const EXTRA = process.env.OPENREEL_ELECTRON_ARGS?.split(/\s+/).filter(Boolean) ?? [];

const require = createRequire(path.join(root, "package.json"));
function loadPlaywright(): { _electron: any } {
  const pnpmDir = path.join(root, "node_modules/.pnpm");
  return require(path.join(pnpmDir, fs.readdirSync(pnpmDir).find((name) => name.startsWith("playwright@"))!, "node_modules/playwright"));
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Session { app: any; page: any }
const sessions: Session[] = [];
let work = "";
let media = "";

async function launch(profile: string): Promise<Session> {
  const app = await loadPlaywright()._electron.launch({
    args: [...EXTRA, path.join(root, "apps/desktop"), `--user-data-dir=${profile}`],
    env: { ...process.env, OPENREEL_FFMPEG_PATH: FFMPEG, OPENREEL_SKIP_ONBOARDING: "1" },
    timeout: 120_000,
  });
  const page = await app.firstWindow();
  await page.addInitScript(() => {
    localStorage.setItem("openreel-onboarding-complete", "true");
    localStorage.setItem("openreel-mograph-tour-complete", "true");
  });
  await page.reload();
  await page.waitForFunction(() => Boolean((window as any).__openreelE2E?.exportQueue), undefined, { timeout: 90_000 });
  const session = { app, page };
  sessions.push(session);
  return session;
}

async function forceClose(session: Session): Promise<void> {
  sessions.splice(sessions.indexOf(session), 1);
  const proc = session.app.process();
  const gone = new Promise((r) => proc.once("exit", r));
  proc.kill("SIGKILL");
  await gone;
}

async function newProject(page: any): Promise<void> {
  await page.getByRole("button", { name: /Horizontal/ }).click({ timeout: 60_000 });
  await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 60_000 });
}

async function importClip(page: any): Promise<string> {
  await page.locator('[data-tour="assets"] input[type="file"]').setInputFiles([media]);
  return page.waitForFunction(
    () => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.find((i: any) => i.name === "clip.mp4" && i.metadata?.duration > 0)?.id,
    undefined,
    { timeout: 60_000 },
  ).then((handle: any) => handle.jsonValue());
}

/** `count` copies of the 10 s clip, picture and sound, one after the other. */
async function fillTimeline(page: any, mediaId: string, count: number): Promise<void> {
  await page.evaluate(
    async ({ mediaId, count }: { mediaId: string; count: number }) => {
      const st = () => (window as any).__openreelE2E.project.getState();
      await st().addTrack("video", undefined, { name: "V" });
      await st().addTrack("audio", undefined, { name: "A" });
      for (const name of ["V", "A"]) {
        const trackId = st().project.timeline.tracks.find((t: any) => t.name === name).id;
        for (let i = 0; i < count; i++) await st().executeAction({ type: "clip/add", params: { trackId, mediaId, startTime: i * 10, clipId: crypto.randomUUID(), duration: 10, inPoint: 0, outPoint: 10 } });
      }
    },
    { mediaId, count },
  );
}

const job = (page: any, id: string): Promise<any> =>
  page.evaluate((jobId: string) => (window as any).__openreelE2E.exportQueue.getState().queue.jobs.find((j: any) => j.id === jobId) ?? null, id);

async function startExport(page: any, destination: string): Promise<string> {
  return page.evaluate((file: string) => {
    const store = (window as any).__openreelE2E.exportQueue.getState();
    const settings = { width: 640, height: 360, frameRate: 30, format: "mp4", codec: "h264", bitrate: 1500, encodeMode: "balanced" };
    const created = store.enqueue({ settings, presetLabel: "Crash test", usePreviews: false, destination: file });
    store.start();
    return created.id as string;
  }, destination);
}

async function waitJob(page: any, id: string, ok: (j: any) => boolean, ms: number): Promise<any> {
  const deadline = Date.now() + ms;
  for (;;) {
    const j = await job(page, id);
    if (j && ok(j)) return j;
    if (j?.status === "failed") throw new Error(`export failed: ${j.error}`);
    if (Date.now() > deadline) throw new Error(`export is stuck: ${JSON.stringify(j)}`);
    await sleep(200);
  }
}

const probe = (file: string): { duration: number; frames: number; audio: boolean } => {
  const out = JSON.parse(execFileSync(FFPROBE, ["-v", "error", "-count_packets", "-show_entries", "stream=codec_type,nb_read_packets:format=duration", "-of", "json", file]).toString());
  const video = out.streams.find((s: any) => s.codec_type === "video");
  return { duration: Number(out.format.duration), frames: Number(video?.nb_read_packets), audio: out.streams.some((s: any) => s.codec_type === "audio") };
};
const frameHashes = (file: string): string[] =>
  execFileSync(FFMPEG, ["-v", "error", "-i", file, "-map", "0:v:0", "-f", "framemd5", "-"], { maxBuffer: 1 << 28 }).toString().split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split(",").pop()!.trim());

const pieces = (profile: string, id: string): number[] => {
  try {
    return JSON.parse(fs.readFileSync(path.join(profile, "unfinished-exports", id, "manifest.json"), "utf8")).segments.map((s: any) => s.index).sort((a: number, b: number) => a - b);
  } catch {
    return [];
  }
};

d("force-closing the desktop app", () => {
  beforeAll(() => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), "tutorcut-crash-"));
    media = path.join(work, "clip.mp4");
    execFileSync(FFMPEG, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=10", "-f", "lavfi", "-i", "sine=frequency=330:duration=10:sample_rate=48000", "-c:v", "libx264", "-preset", "veryfast", "-g", "60", "-pix_fmt", "yuv420p", "-c:a", "aac", media]);
  });
  afterAll(async () => {
    for (const s of [...sessions]) await forceClose(s);
  });

  it("a long export continues from its finished pieces, and equals an uninterrupted one", async () => {
    const profile = path.join(work, "profile-export");
    const destination = path.join(work, "movie.mp4");
    let session = await launch(profile);
    await newProject(session.page);
    await fillTimeline(session.page, await importClip(session.page), 13);
    // Let the project's media reach storage before the first crash.
    await sleep(4000);
    const straight = path.join(work, "straight.mp4");
    const uninterrupted = await startExport(session.page, straight);
    await waitJob(session.page, uninterrupted, (j) => j.status === "completed", 600_000);

    const id = await startExport(session.page, destination);
    expect((await job(session.page, id)).resumable).toBe(true);

    let kept: number[] = [];
    for (let crash = 1; crash <= 3; crash++) {
      const deadline = Date.now() + 240_000;
      while (pieces(profile, id).length < kept.length + 2) {
        if (Date.now() > deadline) throw new Error(`no new pieces: ${JSON.stringify(await job(session.page, id))}`);
        await sleep(100);
      }
      await forceClose(session);
      const before = pieces(profile, id);
      expect(before.length).toBeGreaterThan(kept.length);
      kept = before;
      // Nothing half-made may carry the real name.
      expect(fs.existsSync(destination)).toBe(false);
      const stamps = kept.map((index) => fs.statSync(path.join(profile, "unfinished-exports", id, `segment-${String(index).padStart(4, "0")}.ts`)).mtimeMs);

      session = await launch(profile);
      await session.page.evaluate(() => (window as any).__openreelE2E.exportQueue.getState().hydrate());
      expect((await job(session.page, id)).status).toBe("interrupted");
      await session.page.evaluate((jobId: string) => (window as any).__openreelE2E.exportQueue.getState().resume(jobId), id);
      await waitJob(session.page, id, (j) => j.status === "running" && j.progress > 0, 90_000);
      // The finished pieces are used as they are, not rendered again.
      expect(kept.map((index) => fs.statSync(path.join(profile, "unfinished-exports", id, `segment-${String(index).padStart(4, "0")}.ts`)).mtimeMs)).toEqual(stamps);
      console.log(`[crash ${crash}] kept ${kept.length} pieces, continued at ${Math.round((await job(session.page, id)).progress * 100)}%`);
    }
    const done = await waitJob(session.page, id, (j) => j.status === "completed", 600_000);
    expect(done.output.path).toBe(destination);
    expect(probe(destination)).toMatchObject({ frames: 3900, audio: true });
    expect(probe(destination).duration).toBeCloseTo(130, 0);
    expect(fs.existsSync(path.join(profile, "unfinished-exports", id))).toBe(false);
    expect(frameHashes(destination)).toEqual(frameHashes(straight));
    await forceClose(session);
  }, 30 * 60_000);

  it("a render worker that dies is replaced without losing the export", async () => {
    const profile = path.join(work, "profile-worker");
    const destination = path.join(work, "worker.mp4");
    const session = await launch(profile);
    await newProject(session.page);
    await fillTimeline(session.page, await importClip(session.page), 13);
    await sleep(4000);
    const id = await startExport(session.page, destination);
    await waitJob(session.page, id, (j) => j.progress > 0.15, 240_000);
    const crashed = await session.app.evaluate(({ webContents }: any) => {
      const worker = webContents.getAllWebContents().find((w: any) => /export-segment-worker\/.*\/video/.test(w.getURL()));
      worker?.forcefullyCrashRenderer();
      return Boolean(worker);
    });
    expect(crashed).toBe(true);
    await waitJob(session.page, id, (j) => j.status === "completed", 600_000);
    expect(probe(destination)).toMatchObject({ frames: 3900, audio: true });
    const other = path.join(work, "movie.mp4");
    if (fs.existsSync(other)) expect(frameHashes(destination)).toEqual(frameHashes(other));
    await forceClose(session);
  }, 30 * 60_000);
});
