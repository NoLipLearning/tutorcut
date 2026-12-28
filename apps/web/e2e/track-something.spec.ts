import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_FFMPEG } from "./env";
import { readState, settle } from "./helpers";
import { FPS, SIZE, SPRITE, exportedCentroids, generateTrackClip, targetAt, type Centroid } from "./motion-track-lib";
import { exportTo, seekFrame } from "./motion-track-flow";
import { dragTo, openSimpleEditorWith, openTrackPanel } from "./track-panel-lib";

/**
 * The simple "Track something" panel: put the box on a thing, press Track, and let things follow it.
 * The clip's path is known, so the preview and the exported file are both measured against the truth.
 */
/** A soft edge around the cover is fine: 900 of the 9,216 pixels of the thing at most. */
const FRAMES = [4, 30, 47, 72, 110];

/** The preview, read by the same rules as an exported frame. */
async function previewCentroids(page: Page, frame: number, dir: string): Promise<ReturnType<typeof exportedCentroids>> {
  await seekFrame(page, frame);
  await settle(page, 900);
  await page.addStyleTag({ content: '[data-testid="motion-tracking-overlay"]{display:none!important}' });
  const path = join(dir, `preview-${frame}.png`);
  await page.locator('canvas[aria-label^="Program frame"]').screenshot({ path });
  return exportedCentroids(path, 0);
}
/** ffmpeg shows the first frame at or after the time. */
const at = (frame: number) => (frame - 0.5) / FPS;
const near = (found: Centroid | null, want: { x: number; y: number }, pixels: number, what: string) => {
  expect(found, what).not.toBeNull();
  expect(Math.hypot(found!.x - want.x, found!.y - want.y), what).toBeLessThanOrEqual(pixels);
};

test("track a thing, cover it, follow it with the camera and hide it; preview and export agree", async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  const dir = mkdtempSync(join(tmpdir(), "openreel-follow-")), red = join(dir, "red.png");
  execFileSync(E2E_FFMPEG, ["-y", "-f", "lavfi", "-i", "color=c=red:s=200x200", "-frames:v", "1", red], { stdio: "ignore" });
  await openSimpleEditorWith(page, generateTrackClip("clean"), red);
  await openTrackPanel(page);

  // Start in the middle of the clip: the track has to run both ways.
  const start = 30, truth = targetAt(start);
  await seekFrame(page, start);
  await settle(page, 500);
  const canvas = (await page.locator('canvas[aria-label^="Program frame"]').boundingBox())!, scale = canvas.width / SIZE.width;
  const target = page.getByTestId("motion-tracking-target");
  let box = (await target.boundingBox())!;
  await dragTo(page, { x: box.x + box.width, y: box.y + box.height }, { x: box.x + SPRITE * scale, y: box.y + SPRITE * scale });
  box = (await target.boundingBox())!;
  await dragTo(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: canvas.x + truth.x * scale, y: canvas.y + truth.y * scale });
  const steps = (await readState(page)).historyLength;
  await page.getByRole("button", { name: "Track it", exact: true }).click();
  await expect(page.getByTestId("track-quality")).toBeVisible({ timeout: 120_000 });
  expect((await readState(page)).historyLength, "tracking both ways is one undo step").toBe(steps + 1);
  await expect(page.getByText("Followed from start to end.")).toBeVisible();

  // A picture over the thing.
  await page.getByRole("combobox", { name: "Cover it with a picture or clip" }).click();
  await page.getByRole("option", { name: "red.png" }).click();
  const cover = page.getByTestId("track-follow").getByRole("group", { name: "red.png" });
  await expect(cover).toBeVisible({ timeout: 30_000 });
  for (const frame of FRAMES) {
    const seen = await previewCentroids(page, frame, dir);
    near(seen.red, targetAt(frame), 4, `the picture is on the thing in preview frame ${frame}`);
    expect(seen.sprite?.count ?? 0, `the thing is covered in preview frame ${frame}`).toBeLessThan(900);
  }
  const covered = testInfo.outputPath("covered.mp4");
  await exportTo(page, covered);
  for (const frame of FRAMES) near(exportedCentroids(covered, at(frame)).red, targetAt(frame), 4, `the picture is on the thing in exported frame ${frame}`);

  // The camera keeps it in the middle, and what follows stays on it.
  await page.getByTestId("track-follow").getByRole("button", { name: "Camera", exact: true }).click();
  await expect(page.getByRole("group", { name: "Camera" })).toBeVisible({ timeout: 30_000 });
  const followed = testInfo.outputPath("camera.mp4");
  const live: Record<number, Centroid | null> = {};
  for (const frame of FRAMES) live[frame] = (await previewCentroids(page, frame, dir)).red;
  await exportTo(page, followed);
  for (const frame of FRAMES) {
    expect(live[frame], `preview frame ${frame}`).not.toBeNull();
    near(exportedCentroids(followed, at(frame)).red, live[frame]!, 4, `preview and export agree on the camera at frame ${frame}`);
  }
  const travelled = (x: (frame: number) => number) => Math.max(...FRAMES.map(x)) - Math.min(...FRAMES.map(x));
  expect(travelled((frame) => live[frame]!.x), "the thing moves less in the picture than it did").toBeLessThan(travelled((frame) => targetAt(frame).x) * 0.8);

  // Take both away, then hide the thing under a black spot.
  await page.getByRole("button", { name: "Stop following: Camera" }).click();
  await page.evaluate(async () => {
    const store = (window as any).__openreelE2E.project.getState(), image = store.project.mediaLibrary.items.find((item: any) => item.type === "image"); // eslint-disable-line @typescript-eslint/no-explicit-any
    await store.removeClip(store.project.timeline.tracks.flatMap((track: any) => track.clips).find((clip: any) => clip.mediaId === image.id).id); // eslint-disable-line @typescript-eslint/no-explicit-any
  });
  await expect(cover).toBeHidden();
  await page.getByRole("button", { name: "Hide it" }).click();
  await page.getByRole("radio", { name: "Black" }).click();
  await settle(page, 500);
  for (const frame of FRAMES) expect((await previewCentroids(page, frame, dir)).sprite?.count ?? 0, `hidden in preview frame ${frame}`).toBeLessThan(900);
  const hidden = testInfo.outputPath("hidden.mp4");
  await exportTo(page, hidden);
  for (const frame of FRAMES) expect(exportedCentroids(hidden, at(frame)).sprite?.count ?? 0, `hidden in exported frame ${frame}`).toBeLessThan(900);
});
