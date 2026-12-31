// Edit, export a real MP4 with the app's own FFmpeg, close the app, start it again and find the project where it was left.
import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { desktop, expect, startApp } from "./lib/smoke-app.mjs";

const run = promisify(execFile);
const profile = await mkdtemp(path.join(tmpdir(), "tutorcut-export-smoke-"));
const file = path.join(profile, "My first export.mp4");
const clip = `!!document.querySelector('[aria-label^="Select clip practice-cells"]')`;
const helper = (resources) => path.join(resources, "bin", `${process.platform}-${process.arch}`, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");

/** Length in seconds and number of pictures, read by decoding every one of them. */
async function decoded(ffmpeg, name) {
  const { stderr } = await run(ffmpeg, ["-hide_banner", "-v", "info", "-xerror", "-i", name, "-map", "0:v:0", "-f", "null", "-"]);
  const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(stderr);
  return { seconds: h * 3600 + m * 60 + Number(s), frames: Number([...stderr.matchAll(/frame=\s*(\d+)/g)].at(-1)[1]) };
}

let session = await startApp(profile);
try {
  await session.newProjectWithClip();
  await expect.poll(() => session.inEditor(clip), { timeout: 25_000 }).toBe(true);
  await session.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
  }, file);
  await session.inEditor('window.dispatchEvent(new Event("openreel:menu:export"));true');
  await session.clickControl('[role="dialog"] button:not(:disabled)', "Export Video");
  // The file appears under its own name only when it is finished.
  await expect.poll(() => existsSync(file) && statSync(file).size > 10_000, { message: "Export the video", timeout: 240_000, intervals: [1000] }).toBe(true);
  const resources = await session.app.evaluate(({ app }) => (app.isPackaged ? process.resourcesPath : null)) ?? path.join(desktop, "resources");
  const ffmpeg = helper(resources);
  let result;
  await expect.poll(async () => (result = await decoded(ffmpeg, file).catch(() => null)) !== null, { timeout: 60_000, intervals: [1000] }).toBe(true);
  const source = await decoded(ffmpeg, path.join(desktop, "resources/samples/practice-cells.mp4"));
  expect(Math.abs(result.seconds - source.seconds)).toBeLessThan(0.15);
  expect(result.frames).toBeGreaterThan(20);
  console.log(`Exported ${result.seconds} s, ${result.frames} pictures, ${statSync(file).size} bytes.`);

  // The core for unusual formats is inside the app.
  const core = await session.inEditor('fetch("ffmpeg/ffmpeg-core.wasm").then((r) => r.arrayBuffer()).then((b) => b.byteLength)');
  expect(core).toBeGreaterThan(30_000_000);

  // Let the last change be saved, then close as a person would and start again.
  await new Promise((done) => setTimeout(done, 7000));
  await session.app.close();
  session = await startApp(profile);
  await session.clickControl("button,[role=tab]", "Recent projects");
  await session.clickControl("div.group > button", "Open ", true);
  await expect.poll(() => session.inEditor(clip), { message: "Find the clip again after a restart", timeout: 40_000 }).toBe(true);
  expect(await session.inEditor('/offline|missing media/i.test(document.body.innerText)')).toBe(false);
  console.log("The project came back after a restart.");

  // What the update banner does before it downloads anything.
  const backup = await session.inEditor(`window.openreel.backups.save({ projectId: "smoke-1234", projectName: "Kept", timestamp: Date.now(), data: '{"id":"smoke-1234"}', beforeUpdateTo: "99.0.0" })`);
  expect(backup.path).toContain("Before update to 99.0.0");
  expect(existsSync(backup.path)).toBe(true);
  console.log("Projects can be backed up before an update.");
} catch (error) {
  console.error("Renderer", await session.inEditor("document.body.innerText.slice(0,3500)").catch(String));
  throw error;
} finally {
  await session.app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.destroy(); }).catch(() => {});
  await session.app.close().catch(() => {});
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 }).catch(() => {});
}
