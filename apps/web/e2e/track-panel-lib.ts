import type { Page } from "@playwright/test";
import type { Hook } from "./motion-track-lib";

/** The simple screen with the first file on the timeline and the others in the media bin. */
export async function openSimpleEditorWith(page: Page, first: string, ...others: string[]): Promise<void> {
  await page.addInitScript(() => { localStorage.setItem("tutorcut-screen", "simple"); localStorage.setItem("openreel-onboarding-complete", "true"); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click();
  await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 60_000 });
  await page.locator('[data-tour="assets"] input[type="file"]').setInputFiles([first, ...others]);
  await page.waitForFunction((count) => {
    const items = (window as unknown as { __openreelE2E: Hook }).__openreelE2E.project.getState().project.mediaLibrary.items;
    return items.length === count && items.every((item: any) => item.metadata && !item.isPending);
  }, others.length + 1, { timeout: 60_000 });
  await page.evaluate(async (name) => {
    const store = (window as unknown as { __openreelE2E: Hook }).__openreelE2E.project.getState(), { project } = store;
    await store.addClip(project.timeline.tracks.find((track: any) => track.type === "video").id, project.mediaLibrary.items.find((item: any) => item.name === name).id, 0);
  }, first.split("/").pop()!);
}

/** Right-click the clip, "Track something…". */
export async function openTrackPanel(page: Page): Promise<void> {
  await page.locator("[data-timeline-item-id]").first().click({ button: "right" });
  await page.getByTestId("track-something").last().click();
  await page.getByTestId("track-panel").waitFor({ timeout: 30_000 });
}

export async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
}
