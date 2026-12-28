import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { seek, settle } from "./helpers";
import { compare, H, PROGRAM, start, startWithVideo, W } from "./monitor-parity";
import { exportTo } from "./motion-track-flow";

const CALLOUTS = ["arrow", "bubble", "box", "circle", "highlight", "spotlight", "blur", "pixels", "magnify"];

const openShapes = async (page: Page) => {
  await page.getByRole("button", { name: "Callouts", exact: true }).first().click();
  await page.getByRole("button", { name: "Shapes", exact: true }).first().click();
};
const has = (page: Page) => page.evaluate(() => {
  const { project } = (window as any).__openreelE2E.project.getState(), spot = (clip: any) => [clip.transform.position.x, clip.transform.position.y].map((value: number) => Number(value.toFixed(3)));
  return { titles: (project.textClips ?? []).map((clip: any) => ({ text: clip.text, at: spot(clip), color: clip.style.color, font: clip.style.fontFamily, box: clip.style.backgroundBox?.color ?? null })), shapes: (project.shapeClips ?? []).map((clip: any) => ({ at: spot(clip), color: clip.style.fill.color })), clips: project.timeline.tracks.flatMap((track: any) => track.clips).map((clip: any) => ({ at: spot(clip), start: clip.startTime })), media: project.mediaLibrary.items.length };
});

test("every callout looks the same in the preview and the export, at rest and while it comes in", async ({ page }) => {
  test.setTimeout(600_000);
  await startWithVideo(page);
  await seek(page, 1);
  const plain = await compare(page, true);
  expect(plain.apart, "with no callout").toBeLessThan(3);
  await openShapes(page);
  for (const id of CALLOUTS) {
    await seek(page, 0);
    await page.locator(`[data-callout="${id}"]`).click();
    await expect.poll(async () => { const { titles, shapes } = await has(page); return titles.length + shapes.length; }).toBe(1);
    await seek(page, 1);
    const rest = await compare(page);
    await page.getByRole("button", { name: "Animations", exact: true }).first().click();
    await page.locator('[data-in-and-out="grow"]').first().click();
    await seek(page, 0.2);
    const coming = await compare(page);
    console.log(`[callouts] ${id}: at rest ${rest.apart.toFixed(2)}, coming in ${coming.apart.toFixed(2)}, changes the picture by ${rest.acts.toFixed(2)}`);
    expect.soft(rest.apart, `${id} at rest`).toBeLessThan(3);
    expect.soft(coming.apart, `${id} coming in`).toBeLessThan(3);
    expect.soft(rest.acts, `${id} does something`).toBeGreaterThan(0.15);
    // The animation, the callout.
    for (let i = 0; i < 2; i++) await page.evaluate(() => (window as any).__openreelE2E.project.getState().undo());
    await expect.poll(async () => { const { titles, shapes } = await has(page); return titles.length + shapes.length; }).toBe(0);
    await openShapes(page);
  }
});

test("things in the picture are picked up where they are", async ({ page }) => {
  test.setTimeout(240_000);
  await startWithVideo(page);
  await openShapes(page);
  await seek(page, 0);
  await page.locator('[data-callout="arrow"]').click();
  await expect.poll(async () => (await has(page)).shapes.length).toBe(1);
  await seek(page, 1);
  await page.keyboard.press("Escape");
  const frame = (await page.locator(PROGRAM).boundingBox())!, selected = () => page.evaluate(() => (window as any).__openreelE2E.ui.getState().selectedItems.map((item: any) => item.type).join());
  const spot = (x: number, y: number): [number, number] => [frame.x + frame.width * x, frame.y + frame.height * y];
  const drag = async (x: number, y: number) => { const [left, top] = spot(x, y); await page.mouse.move(left, top); await page.mouse.down(); await page.mouse.move(left + 20, top + 10, { steps: 4 }); await page.mouse.move(left + frame.width * 0.13, top + frame.height * 0.11, { steps: 6 }); await page.mouse.up(); await settle(page, 600); };
  await page.mouse.click(...spot(0.05, 0.9));
  expect(await selected()).toBe("clip");
  await page.mouse.click(...spot(0.5, 0.5));
  expect(await selected()).toBe("shape-clip");
  expect((await has(page)).shapes[0].at, "a click moves nothing").toEqual([0.5, 0.5]);
  await drag(0.5, 0.5);
  const [x, y] = (await has(page)).shapes[0].at;
  expect(x).toBeCloseTo(0.63, 1);
  expect(y).toBeCloseTo(0.61, 1);
  expect((await has(page)).clips[0].at).toEqual([0, 0]);
  await page.evaluate(() => (window as any).__openreelE2E.project.getState().undo());
  expect((await has(page)).shapes[0].at).toEqual([0.5, 0.5]);
  // The video under it, without selecting it first.
  await drag(0.05, 0.9);
  expect(await selected()).toBe("clip");
  expect((await has(page)).clips[0].at[0]).toBeGreaterThan(150);
});

test("an intro and a theme saved in one project are used in another, and come back out of a file", async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  await startWithVideo(page);
  const library = () => page.getByRole("button", { name: "Library", exact: true }).first().click();
  await library();
  await page.getByRole("tab", { name: "Themes" }).click();
  await page.getByRole("button", { name: "New theme" }).click();
  await openShapes(page);
  for (const id of ["bubble", "arrow"]) { await seek(page, 0); await page.locator(`[data-callout="${id}"]`).click(); await settle(page, 800); }
  const made = await has(page);
  expect(made.titles).toHaveLength(1);
  expect(made.shapes).toEqual([{ at: [0.5, 0.5], color: "#34D399" }]);
  await page.evaluate(() => {
    const e = (window as any).__openreelE2E, { project } = e.project.getState();
    e.ui.getState().selectMultiple([...project.timeline.tracks.flatMap((track: any) => track.clips.map((clip: any) => ({ type: "clip", id: clip.id, trackId: track.id }))), ...project.textClips.map((clip: any) => ({ type: "text-clip", id: clip.id, trackId: clip.trackId })), ...project.shapeClips.map((clip: any) => ({ type: "shape-clip", id: clip.id, trackId: clip.trackId }))]);
  });
  await library();
  await page.getByRole("tab", { name: "Mine" }).click();
  await page.getByRole("button", { name: "Add selected clips" }).click();
  await expect(page.locator(".my-library-tile")).toHaveCount(1, { timeout: 60_000 });
  await page.keyboard.type("My intro");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Add My intro" })).toBeVisible();

  // Another project, after the app was closed. It may offer the last one again.
  const offer = page.getByRole("dialog", { name: "We saved your work" });
  await page.addLocatorHandler(offer, () => offer.getByRole("button", { name: "Close dialog" }).click());
  await start(page);
  await library();
  await page.getByRole("button", { name: "Add My intro" }).click();
  await expect.poll(async () => (await has(page)).clips.length, { timeout: 60_000 }).toBe(1);
  const placed = await has(page);
  expect(placed).toEqual(made);
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.every((item: any) => item.metadata && !item.isPending), undefined, { timeout: 60_000 });

  await page.evaluate(() => { const saved = JSON.parse(localStorage.getItem("tutorcut-themes")!); if (saved.state.themes.length !== 1) throw new Error("the theme is gone"); });
  await page.getByRole("tab", { name: "Themes" }).click();
  await page.getByRole("button", { name: "Main", exact: true }).click();
  await page.keyboard.press("Escape");
  await page.evaluate(() => { const e = (window as any).__openreelE2E.project.getState(), [shape] = e.project.shapeClips; e.updateShapeStyle(shape.id, { fill: { ...shape.style.fill, color: "#ff0000" } }); });
  expect((await has(page)).shapes[0].color).toBe("#ff0000");
  await page.getByRole("button", { name: "Use on the whole video" }).click();
  await expect.poll(async () => (await has(page)).shapes[0].color).toBe("#34D399");
  await page.evaluate(() => (window as any).__openreelE2E.project.getState().undo());
  expect((await has(page)).shapes[0].color).toBe("#ff0000");

  // The whole library in one file, for the other computer.
  await page.getByRole("tab", { name: "Mine" }).click();
  const [saving] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save all to a file" }).click()]), file = testInfo.outputPath("mine.tutorcut-library");
  await saving.saveAs(file);
  await page.getByRole("button", { name: "More for My intro" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.locator(".my-library-ask").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".my-library-tile")).toHaveCount(0);
  await page.locator(".my-library input[type=file]").setInputFiles(file);
  await expect(page.getByRole("button", { name: "Add My intro" })).toBeVisible();

  // What was put in from the library is in the exported file as it is in the preview.
  await page.evaluate(() => (window as any).__openreelE2E.project.getState().updateSettings({ width: 640, height: 360 }));
  await seek(page, 1);
  expect((await compare(page)).apart).toBeLessThan(3);
  const shown = await page.evaluate(([sel, w, h]) => { const g = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!; g.imageSmoothingQuality = "high"; g.drawImage(document.querySelector(sel) as HTMLCanvasElement, 0, 0, w, h); return Array.from(g.getImageData(0, 0, w, h).data).filter((_, i) => i % 4 < 3); }, [PROGRAM, W, H] as const);
  const video = testInfo.outputPath("intro.mp4");
  await exportTo(page, video);
  const out = execFileSync("ffmpeg", ["-v", "error", "-i", video, "-vf", `select=eq(n\\,30),scale=${W}:${H}:flags=area:in_color_matrix=bt709,format=rgb24`, "-frames:v", "1", "-f", "rawvideo", "-"], { maxBuffer: 1 << 24 });
  expect(out.length).toBe(shown.length);
  expect(shown.reduce((sum, value, i) => sum + Math.abs(value - out[i]), 0) / out.length, "preview against the file").toBeLessThan(5);
});
