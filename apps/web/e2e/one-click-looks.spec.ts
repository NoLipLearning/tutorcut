import { expect, test, type Page } from "@playwright/test";
import { seek } from "./helpers";
import { compare, startWithVideo } from "./monitor-parity";

const undo = (page: Page) => page.evaluate(() => (window as any).__openreelE2E.project.getState().undo());
const clips = (page: Page) => page.evaluate(() => (window as any).__openreelE2E.project.getState().project.timeline.tracks.flatMap((track: any) => track.clips).map((clip: any) => ({ id: clip.id as string, start: clip.startTime as number, length: clip.duration as number, speed: clip.speed ?? 1, between: clip.timeInterpolation ?? null, effects: clip.effects.map((effect: any) => effect.type) as string[] })));

test("Freeze as Photo: looks the same in the preview and the export, and undoes in one step", async ({ page }) => {
  test.setTimeout(300_000);
  await startWithVideo(page);
  const [before] = await clips(page);
  await seek(page, 1.2);
  await page.locator(`[data-timeline-item-id="${before.id}"]`).first().click({ button: "right", position: { x: 20, y: 15 } });
  const item = page.getByTestId("freeze-photo");
  await item.waitFor();
  // A video without sound once left a "0" in its menu for every item that needs sound.
  expect(await item.locator("xpath=ancestor::*[@role='menu'][1]").innerText()).not.toMatch(/^0+$|0{3}/m);
  await item.click();
  await expect.poll(async () => (await clips(page)).length).toBeGreaterThan(1);
  const after = await clips(page), photo = after.find((clip) => clip.effects.includes("look-photo"))!;
  expect(photo.start).toBeCloseTo(1.2, 1);
  expect(photo.length).toBeCloseTo(2, 1);
  // The rest of the video waits for the photo.
  expect(after.some((clip) => Math.abs(clip.start - photo.start - photo.length) < 0.05)).toBe(true);
  for (const time of [38, 42, 47, 78, 108].map((frame) => frame / 30)) {
    await seek(page, time + 0.001);
    const { apart } = await compare(page);
    console.log(`[photo] at ${time.toFixed(2)} s: ${apart.toFixed(2)}`);
    expect.soft(apart, `at ${time} s`).toBeLessThan(3);
  }
  await undo(page);
  await expect.poll(() => clips(page)).toEqual([before]);
});

test("smooth slow motion and Clean up video: one move or click, one undo step", async ({ page }) => {
  test.setTimeout(300_000);
  await startWithVideo(page);
  const [before] = await clips(page);
  await page.locator(`[data-timeline-item-id="${before.id}"]`).first().click({ position: { x: 40, y: 15 } });

  const clean = page.getByTestId("clean-video");
  await expect(clean).toHaveAttribute("aria-pressed", "false");
  await seek(page, 1);
  await compare(page, true);
  await clean.click();
  await expect(clean).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await clips(page))[0].effects).toEqual(["look-clean"]);
  const { apart, acts } = await compare(page);
  console.log(`[clean] ${apart.toFixed(2)}, changes the picture by ${acts.toFixed(2)}`);
  expect(apart).toBeLessThan(3);
  if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/clean.png` });
  await clean.click();
  await expect.poll(() => clips(page)).toEqual([before]);

  await page.getByRole("tab", { name: "Speed" }).click();
  const slider = page.getByTestId("smooth-slow-motion").getByRole("slider");
  await slider.scrollIntoViewIfNeeded();
  // A whole drag is one change.
  const box = (await page.getByTestId("smooth-slow-motion").boundingBox())!, knob = (await slider.boundingBox())!;
  await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, knob.y + knob.height / 2, { steps: 4 });
  await page.mouse.move(box.x + box.width * 0.44, knob.y + knob.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await clips(page))[0].between).toBe("opticalFlow");
  const [slow] = await clips(page);
  expect(slow.speed).toBeGreaterThan(0.35);
  expect(slow.speed).toBeLessThan(0.65);
  expect(slow.length).toBeCloseTo(before.length / slow.speed, 1);
  if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/slow.png` });
  await undo(page);
  await expect.poll(() => clips(page)).toEqual([before]);
});

test("camera views look the same in the preview and the export, with their titles, and undo in one step", async ({ page }) => {
  test.setTimeout(300_000);
  await startWithVideo(page);
  const [before] = await clips(page);
  await seek(page, 1);
  await compare(page, true);
  await page.getByRole("button", { name: "Callouts", exact: true }).first().click();
  const titles = () => page.evaluate(() => ((window as any).__openreelE2E.project.getState().project.textClips ?? []).map((clip: any) => clip.duration as number));
  for (const name of ["Camcorder", "Security camera", "Night vision", "Heat camera"]) {
    await page.getByRole("button", { name: `Add camera view: ${name}` }).click();
    await expect.poll(async () => (await titles()).length, { timeout: 15_000 }).toBe(2);
    expect((await titles()).every((length) => Math.abs(length - before.length) < 0.01), name).toBe(true);
    const { apart, acts } = await compare(page);
    console.log(`[camera views] ${name}: ${apart.toFixed(2)}, changes the picture by ${acts.toFixed(2)}`);
    expect.soft(apart, name).toBeLessThan(3);
    expect.soft(acts, name).toBeGreaterThan(1);
    if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/${name.split(" ")[0]}.png` });
    await undo(page);
    await expect.poll(titles).toEqual([]);
    expect(await clips(page)).toEqual([before]);
  }
});
