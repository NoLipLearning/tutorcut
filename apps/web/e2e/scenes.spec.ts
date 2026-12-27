import { expect, test, type Page } from "@playwright/test";

/** 3D scenes: from the card in the Hyperjumper Style folder to the timeline, its controls, and back. */

interface Scene { duration: number; words: string; cast: number; pictures: number; preset: string; seed: number }
const scenes = (page: Page) => page.evaluate((): Scene[] => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hook = (window as any).__openreelE2E, project = hook.project.getState().project;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return project.timeline.tracks.flatMap((track: any) => track.clips).map((clip: any) => {
    const sequence = project.sequences.find((one: { id: string }) => `compound:${one.id}` === clip.mediaId);
    const stage = hook.core.motionStage.stageOf(project.motionCompositions.find((one: { id: string }) => one.id === sequence.compositionId));
    return { duration: clip.duration, words: stage.recipe.words, cast: stage.recipe.cast.length, pictures: stage.recipe.pictures.length, preset: stage.preset, seed: stage.seed };
  });
});
/** Mean difference to black, and to another moment, of the frame the exporter draws. */
const drawn = (page: Page, time: number) => page.evaluate(async (at) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hook = (window as any).__openreelE2E, frame = await hook.engine.getState().videoEngine.renderFrame(hook.project.getState().project, at, 320, 180);
  const ctx = new OffscreenCanvas(320, 180).getContext("2d")!;
  ctx.drawImage(frame.image, 0, 0);
  const { data } = ctx.getImageData(0, 0, 320, 180);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
  return sum / (data.length / 4) / 3;
}, time);

test("a 3D scene is added from its card, changed in Properties, stretched, and undone", async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => { localStorage.setItem("tutorcut-screen", "simple"); localStorage.setItem("openreel-onboarding-complete", "true"); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click();
  await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 60_000 });
  const files = await page.evaluate(() => [true, false].map((cut) => {
    const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
    canvas.width = 320; canvas.height = 320;
    if (!cut) { g.fillStyle = "#38a"; g.fillRect(0, 0, 320, 320); }
    g.fillStyle = "#e52"; g.beginPath(); g.arc(160, 160, 110, 0, 7); g.fill();
    return canvas.toDataURL("image/png").split(",")[1];
  }));
  await page.locator('[data-tour="assets"] input[type="file"]').setInputFiles(files.map((data, i) => ({ name: i ? "photo.png" : "figure.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") })));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.filter((item: any) => item.metadata && !item.isPending).length === 2, undefined, { timeout: 60_000 });

  await page.getByRole("button", { name: "Effects", exact: true }).click();
  await page.getByRole("button", { name: "Hyperjumper Style", exact: true }).click();
  await page.getByRole("button", { name: "Add Disco Title" }).click();
  await expect.poll(async () => (await scenes(page)).length, { timeout: 120_000 }).toBe(1);
  const [first] = await scenes(page);
  // The see-through picture stands in the scene, the full one is a picture.
  expect(first).toMatchObject({ preset: "disco-title", cast: 1, pictures: 1, duration: 4 });

  const panel = page.getByRole("region", { name: "3D scene", exact: true });
  await panel.getByRole("textbox", { name: "Words" }).fill("good night");
  await panel.getByRole("textbox", { name: "Words" }).press("Enter");
  await expect.poll(async () => (await scenes(page))[0].words, { timeout: 60_000 }).toBe("good night");
  await panel.getByRole("button", { name: "Shuffle" }).click();
  await expect.poll(async () => (await scenes(page))[0].seed, { timeout: 60_000 }).not.toBe(first.seed);
  expect((await scenes(page))[0].words).toBe("good night");
  expect(await drawn(page, 1)).toBeGreaterThan(8);

  // Longer than it was made for: it keeps going instead of turning black.
  const stretched = await page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const state = (window as any).__openreelE2E.project.getState(), clip = state.project.timeline.tracks.flatMap((track: any) => track.clips)[0];
    return (await state.executeAction({ id: crypto.randomUUID(), timestamp: Date.now(), type: "clip/trim", params: { clipId: clip.id, outPoint: 9 } })).success;
  });
  expect(stretched).toBe(true);
  expect((await scenes(page))[0].duration).toBeCloseTo(9);
  expect(await drawn(page, 8)).toBeGreaterThan(8);
  await panel.getByRole("button", { name: "Fit the camera move to the clip" }).click();
  await expect(panel.getByRole("button", { name: "Fit the camera move to the clip" })).toBeHidden({ timeout: 60_000 });

  const undo = page.locator(".simple-timeline-toolbar").getByRole("button", { name: "Undo" });
  for (let i = 0; i < 5; i++) { await expect(undo).toBeEnabled(); await undo.click(); }
  await expect.poll(async () => (await scenes(page)).length).toBe(0);
});
