import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { settle, waitForPresentedPlayhead } from "./helpers";

export const PROGRAM = 'canvas[aria-label^="Program frame"]';
export const W = 160, H = 90;

/** A new project on the simple screen. */
export async function start(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click();
  await page.locator(PROGRAM).waitFor({ timeout: 90_000 });
}
export async function startWithVideo(page: Page): Promise<void> {
  page.setDefaultTimeout(30_000);
  await page.addInitScript(() => { localStorage.setItem("tutorcut-screen", "simple"); localStorage.setItem("openreel-onboarding-complete", "true"); });
  await start(page);
  await page.locator('[data-tour="assets"] input[type="file"]').first().setInputFiles(fileURLToPath(new URL("./fixtures/real-interview.mp4", import.meta.url)));
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.filter((item: any) => item.metadata && !item.isPending).length === 1, undefined, { timeout: 60_000 });
  await page.evaluate(async () => {
    const store = (window as any).__openreelE2E.project, { timeline, mediaLibrary } = store.getState().project;
    await store.getState().addClip(timeline.tracks.find((track: any) => track.type === "video").id, mediaLibrary.items[0].id, 0);
  });
}
/** The monitor against what the exporter draws for the same moment, and how much the picture differs from the one kept as "plain". */
export async function compare(page: Page, keep = false): Promise<{ apart: number; acts: number }> {
  await settle(page, 700);
  await waitForPresentedPlayhead(page);
  return page.evaluate(async ([sel, w, h, plain]) => {
    const e = (window as any).__openreelE2E, project = e.project.getState().getFullProject(), { width, height } = project.settings;
    const read = (source: CanvasImageSource) => { const g = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!; g.imageSmoothingQuality = "high"; g.drawImage(source, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
    const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { let sum = 0; for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return sum / ((a.length / 4) * 3); };
    const exported = read((await e.engine.getState().videoEngine.renderFrame(project, e.timeline.getState().playheadPosition, width, height)).image);
    let apart = Infinity;
    for (let i = 0; i < 15 && apart > 1; i++) { apart = Math.min(apart, diff(read(document.querySelector(sel) as HTMLCanvasElement), exported)); await new Promise((done) => setTimeout(done, 150)); }
    if (plain) (window as any).__plain = exported;
    return { apart, acts: (window as any).__plain ? diff(exported, (window as any).__plain) : 0 };
  }, [PROGRAM, W, H, keep] as const);
}
