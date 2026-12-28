import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_FFMPEG } from "./env";
import { importInput, openEditor, settle, undo } from "./helpers";
import { DURATION, SAID, TALK } from "./speech-fixture";

/** Cutting silences and filler words: shown first, heard, changed, cut in one step, and gone from the finished file. */
const RATE = 16_000;
const dir = mkdtempSync(join(tmpdir(), "tutorcut-cuts-"));

/** Levels in dB, 20 ms at a time. */
function levels(path: string): number[] {
  const run = spawnSync(E2E_FFMPEG, ["-nostdin", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", String(RATE), "pipe:1"], { maxBuffer: 256 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(String(run.stderr));
  const samples = new Float32Array(run.stdout.buffer.slice(run.stdout.byteOffset, run.stdout.byteOffset + run.stdout.length)), out: number[] = [];
  for (let at = 0; at + 320 <= samples.length; at += 320) {
    let power = 0;
    for (let i = at; i < at + 320; i++) power += samples[i] ** 2;
    out.push(10 * Math.log10(power / 320 + 1e-10));
  }
  return out;
}
const longestQuiet = (db: number[]) => {
  let longest = 0, run = 0;
  for (const level of db) { run = level < -38 ? run + 0.02 : 0; longest = Math.max(longest, run); }
  return longest;
};

async function openTalk(page: Page): Promise<string> {
  await page.addInitScript((said) => {
    localStorage.setItem("tutorcut-screen", "simple");
    // A stand-in for the speech model: it knows the words, but is a tenth of a second off, as the real one is.
    const Real = window.Worker;
    window.Worker = class extends EventTarget {
      constructor(url: string | URL, options?: WorkerOptions) {
        super();
        if (!String(url).includes("whisper-worker")) return new Real(url, options) as never;
      }
      postMessage({ requestId }: { requestId: string }) {
        const chunks = said.map(([text, start, end]) => {
          const words = text.split(" "), long = (end - start) / words.length;
          return { text, timestamp: [start, end], words: words.map((word, i) => ({ text: word, start: start + i * long + 0.1, end: start + (i + 1) * long + 0.1 })) };
        });
        setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data: { requestId, type: "result", text: "", chunks } })), 50);
      }
      terminate() {}
    } as unknown as typeof Worker;
  }, SAID as unknown as [string, number, number][]);
  await openEditor(page);
  await importInput(page).setInputFiles(TALK);
  await page.getByLabel("Select media talk-with-fillers.mp4").waitFor({ timeout: 60_000 });
  const id = await page.evaluate(async () => {
    const state = () => (window as any).__openreelE2E.project.getState();
    for (const track of state().project.timeline.tracks) for (const clip of [...track.clips]) await state().removeClip(clip.id);
    const track = state().project.timeline.tracks.find((one: any) => one.name === "Main");
    await state().addClip(track.id, state().project.mediaLibrary.items.find((one: any) => one.name === "talk-with-fillers.mp4").id, 0);
    return state().project.timeline.tracks.find((one: any) => one.id === track.id).clips[0].id;
  });
  await settle(page, 300);
  return id;
}

const fromMenu = async (page: Page, clip: string, item: "cut-silences" | "cut-fillers") => {
  await page.locator(`[data-timeline-item-id="${clip}"]`).first().click({ button: "right", position: { x: 40, y: 15 } });
  await page.getByTestId(item).click();
  await page.getByTestId("cut-review-sum").waitFor({ timeout: 60_000 });
};
const total = (page: Page) => page.evaluate(() => {
  const main = (window as any).__openreelE2E.project.getState().project.timeline.tracks.find((track: any) => track.name === "Main");
  return main.clips.reduce((sum: number, clip: any) => sum + clip.duration, 0) as number;
});
const zones = (page: Page) => page.locator(".cut-zone-body");

async function saveSound(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Export", exact: true }).first().click();
  const button = page.getByRole("button", { name: "Export sound as WAV" });
  await button.waitFor();
  const download = page.waitForEvent("download", { timeout: 120_000 });
  await button.click();
  const path = join(dir, `${Date.now()}.wav`);
  await (await download).saveAs(path);
  return path;
}

test("silences are shown first, can be kept or moved, and are gone from the file after one step", async ({ page }) => {
  test.setTimeout(240_000);
  const clip = await openTalk(page);
  const before = await total(page);
  expect(before).toBeCloseTo(DURATION, 1);
  await fromMenu(page, clip, "cut-silences");
  // The long pause at 8.86-10.26 s is among them.
  await expect(page.getByRole("button", { name: /^Silence at [89]\.\d s, 1\.\d+ s$/ })).toBeVisible();
  expect(await total(page)).toBe(before);

  // A click keeps a part, another cuts it again.
  const first = zones(page).first(), sum = page.getByTestId("cut-review-sum"), all = await sum.innerText();
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(sum).not.toHaveText(all);
  await first.click();
  await expect(sum).toHaveText(all);

  // Playing goes around the red parts.
  const seen = await page.evaluate(async () => {
    const timeline = (window as any).__openreelE2E.timeline, times: number[] = [];
    timeline.getState().seekTo(8.3);
    await new Promise((done) => setTimeout(done, 200));
    timeline.getState().play();
    for (let i = 0; i < 60; i++) { await new Promise((done) => setTimeout(done, 25)); times.push(timeline.getState().playheadPosition); }
    timeline.getState().pause();
    return times;
  });
  expect(Math.max(...seen)).toBeGreaterThan(10.2);
  expect(seen.filter((time) => time > 9.15 && time < 10).length).toBeLessThanOrEqual(1);

  await page.getByRole("button", { name: "Make the cuts" }).click();
  await expect(page.getByTestId("cut-review-sum")).toHaveCount(0);
  const after = await total(page);
  expect(after).toBeLessThan(before - 1.5);
  const db = levels(await saveSound(page));
  expect(db.length * 0.02).toBeCloseTo(after, 0);
  expect(longestQuiet(db)).toBeLessThan(0.55);
  await page.keyboard.press("Escape");
  await undo(page);
  expect(await total(page)).toBeCloseTo(before, 3);
});

test("filler words are cut out whole, words that can be meant are kept, and the text cuts the video", async ({ page }) => {
  test.setTimeout(240_000);
  const clip = await openTalk(page);
  const before = await total(page);
  await fromMenu(page, clip, "cut-fillers");
  await expect(zones(page)).toHaveCount(4);
  await expect(page.getByRole("button", { name: /“you know,” at/ })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("cut-review-sum")).toContainText("Cuts: 3 of 4");
  await page.getByRole("button", { name: "Make the cuts" }).click();
  await expect(page.getByTestId("cut-review-sum")).toHaveCount(0);

  // What is left of the file holds every sentence and none of the hesitations.
  const kept = await page.evaluate(() => (window as any).__openreelE2E.project.getState().project.timeline.tracks.find((track: any) => track.name === "Main").clips.map((one: any) => [one.inPoint, one.outPoint]) as [number, number][]);
  const left = (start: number, end: number) => kept.reduce((sum, [from, to]) => sum + Math.max(0, Math.min(to, end) - Math.max(from, start)), 0);
  for (const [text, start, end] of SAID) {
    if (/^U[mh]/.test(text)) expect(left(start, end), text).toBeLessThan(0.03);
    else expect(left(start, end), text).toBeGreaterThan(end - start - 0.03);
  }
  await undo(page);
  expect(await total(page)).toBeCloseTo(before, 3);

  // The same words as text: deleting a sentence cuts it out of the video.
  await page.getByRole("button", { name: "Captions", exact: true }).first().click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page.getByRole("button", { name: "Write down what is said" }).click();
  await expect(page.locator("[data-word-index]")).toHaveCount(SAID.reduce((sum, [text]) => sum + text.split(" ").length, 0));
  await page.locator("[data-word-index]", { hasText: "first" }).click();
  await page.locator("[data-word-index]", { hasText: "menu." }).click({ modifiers: ["Shift"] });
  await page.keyboard.press("Delete");
  await expect.poll(() => total(page)).toBeLessThan(before - 1.5);
  await undo(page);
  expect(await total(page)).toBeCloseTo(before, 3);
});
