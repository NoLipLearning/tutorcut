import { expect, test } from "@playwright/test";
import { openEditor } from "./helpers";

/** A real export is read back and accepted; the same file cut short, or held against a longer project, is refused. */
test("a finished export is checked before it counts as saved", async ({ page }) => {
  test.setTimeout(240_000);
  await openEditor(page);
  const result = await page.evaluate(async () => {
    const e = (window as any).__openreelE2E;
    const project = e.project.getState().getFullProject();
    const settings = {
      format: "mp4", codec: "h264", width: 640, height: 360, frameRate: 30, bitrate: 2000, bitrateMode: "vbr", quality: 80, keyframeInterval: 30,
      range: { startTime: 0, endTime: 2 }, smartRender: false,
      audioSettings: { format: "aac", sampleRate: 48000, bitDepth: 16, bitrate: 128, channels: 2 },
    };
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle("check.mp4", { create: true });
    const writable = await handle.createWritable();
    const run = e.audio.getExportEngine().exportVideo(project, settings, writable);
    let step = await run.next();
    while (!step.done) step = await run.next();
    if (!step.value.success) throw new Error(step.value.error?.message);
    const file: File = await handle.getFile();
    const verdict = (blob: Blob, s: unknown): Promise<string> =>
      e.exportSafety.checkFinishedBlob(blob, project, s).then(() => "ok", (error: { problem?: string }) => error.problem ?? String(error));
    const bytes = new Uint8Array(await file.arrayBuffer());
    const holed = bytes.slice();
    // Wipe the media data and leave the index intact: the file opens, but its pictures are gone.
    holed.fill(0, Math.floor(bytes.length * 0.3), Math.floor(bytes.length * 0.8));
    return {
      good: await verdict(file, settings),
      longer: await verdict(file, { ...settings, range: { startTime: 0, endTime: 3.5 } }),
      cut: await verdict(file.slice(0, file.size / 2), settings),
      holed: await verdict(new Blob([holed]), settings),
      empty: await verdict(new Blob([]), settings),
    };
  });
  expect(result.good).toBe("ok");
  expect(result.longer).toBe("short");
  expect(result.empty).toBe("empty");
  expect(result.cut).not.toBe("ok");
  expect(result.holed).not.toBe("ok");
});
