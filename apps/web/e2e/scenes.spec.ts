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

test("a clip plays inside giant letters, and the mirror stage changes color on the beats of the timeline", async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => { localStorage.setItem("tutorcut-screen", "simple"); localStorage.setItem("openreel-onboarding-complete", "true"); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click();
  await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 60_000 });
  await page.locator('[data-tour="assets"] input[type="file"]').setInputFiles(new URL("./fixtures/real-interview.mp4", import.meta.url).pathname);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.some((item: any) => item.metadata && !item.isPending), undefined, { timeout: 60_000 });
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const store = (window as any).__openreelE2E.project, { project } = store.getState();
    store.getState().loadProject({ ...project, timeline: { ...project.timeline, beatMarkers: [0.7, 1.5, 2.6].map((time) => ({ time, strength: 1, index: 0, isDownbeat: true })) } });
  });
  /** Average red, green and blue, and how much the picture varies, of the frame the exporter draws. */
  const look = (time: number) => page.evaluate(async (at) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hook = (window as any).__openreelE2E, frame = await hook.engine.getState().videoEngine.renderFrame(hook.project.getState().project, at, 320, 180);
    const ctx = new OffscreenCanvas(320, 180).getContext("2d")!, sum = [0, 0, 0];
    ctx.drawImage(frame.image, 0, 0);
    const { data } = ctx.getImageData(0, 0, 320, 180);
    for (let i = 0; i < data.length; i++) if (i % 4 < 3) sum[i % 4] += data[i];
    return sum.map((value) => value / 57_600);
  }, time);
  const add = (preset: string, words: string, mediaIds?: string[]) => page.evaluate(([scene, said, ids]) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (window as any).__openreelE2E.scenes.add({ preset: scene, words: said, mediaIds: ids, seed: 3, startTime: 0 }).then((done: any) => done.ok);
  }, [preset, words, mediaIds] as const);

  expect(await add("mirror-stage", "HI", [])).toBe(true);
  // Which color leads says which hit it is: the room keeps it until the next beat.
  const hue = async (time: number) => { const rgb = await look(time), most = Math.max(...rgb); return rgb.map((value) => value / most); };
  const apart = (a: number[], b: number[]) => Math.hypot(...a.map((value, i) => value - b[i]));
  const rooms = [await hue(0.4), await hue(1.2), await hue(2.3), await hue(3.4)];
  for (let i = 1; i < rooms.length; i++) expect(apart(rooms[i - 1], rooms[i]), `room ${i}`).toBeGreaterThan(0.2);
  expect(apart(await hue(1), rooms[1])).toBeLessThan(0.15);

  const panel = page.getByRole("region", { name: "3D scene", exact: true });
  await panel.getByRole("combobox", { name: "Camera move" }).click();
  await page.getByRole("option", { name: "Wide and tilting" }).click();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await expect.poll(() => page.evaluate(() => { const hook = (window as any).__openreelE2E, all = hook.project.getState().project.motionCompositions; const { camera, beats } = hook.core.motionStage.stageOf(all[all.length - 1]).recipe; return { camera, beats }; }), { timeout: 60_000 }).toEqual({ camera: "wide-tilt", beats: [0.7, 1.5, 2.6] });

  // The same letters without and with the clip: with it they are not plain white any more.
  const undo = page.locator(".simple-timeline-toolbar").getByRole("button", { name: "Undo" });
  await undo.click(); await undo.click();
  await expect.poll(async () => (await scenes(page)).length).toBe(0);
  expect(await add("letter-flight", "WOW", [])).toBe(true);
  const plain = await look(0.6);
  await undo.click();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const clip = await page.evaluate(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items[0].id as string);
  expect(await add("letter-flight", "WOW", [clip])).toBe(true);
  expect((await scenes(page))[0]).toMatchObject({ preset: "letter-flight", pictures: 1 });
  const filled = await look(0.6);
  expect(plain[0] - filled[0]).toBeGreaterThan(8);
  expect(Math.max(...filled)).toBeGreaterThan(15);
});
