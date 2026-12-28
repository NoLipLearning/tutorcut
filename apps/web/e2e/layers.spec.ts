import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

/** The layers window: a clip opens as layers, looks and sounds the same, takes text and keys, and exports as it is shown. */
/* eslint-disable @typescript-eslint/no-explicit-any */

const FILM = fileURLToPath(new URL("./fixtures/two-voices.mp4", import.meta.url));
const clips = (page: Page) => page.evaluate(() => (window as any).__openreelE2E.project.getState().project.timeline.tracks.flatMap((track: any) => track.clips.map((clip: any) => ({ id: clip.id, type: track.type, mediaId: clip.mediaId, startTime: clip.startTime, duration: clip.duration, inPoint: clip.inPoint, volume: clip.volume, names: (() => {
  const project = (window as any).__openreelE2E.project.getState().project, sequence = project.sequences?.find((one: any) => `compound:${one.id}` === clip.mediaId);
  return project.motionCompositions?.find((one: any) => one.id === sequence?.compositionId)?.layers.map((layer: any) => layer.type) ?? null;
})() }))));

/** The frame the exporter draws, small, kept under a name; returns its mean difference from an earlier one. */
const frame = (page: Page, name: string, time: number, against?: string) => page.evaluate(async ([key, at, other]) => {
  const w = window as any, hook = w.__openreelE2E, project = hook.project.getState().getFullProject();
  const drawn = await hook.engine.getState().videoEngine.renderFrame(project, at, project.settings.width, project.settings.height);
  const g = new OffscreenCanvas(320, 180).getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(drawn.image, 0, 0, 320, 180);
  const now = g.getImageData(0, 0, 320, 180).data, kept = (w.__kept ??= {});
  kept[key as string] = now;
  const old = other ? kept[other as string] : now;
  let sum = 0;
  for (let i = 0; i < now.length; i += 4) sum += Math.abs(now[i] - old[i]) + Math.abs(now[i + 1] - old[i + 1]) + Math.abs(now[i + 2] - old[i + 2]);
  return sum / (now.length / 4) / 3;
}, [name, time, against ?? ""] as const);

/** Mean difference between a canvas on the page and a kept frame. */
const shownDiff = (page: Page, selector: string, against: string) => page.evaluate(([css, other]) => {
  const g = new OffscreenCanvas(320, 180).getContext("2d")!;
  g.fillRect(0, 0, 320, 180);
  g.imageSmoothingQuality = "high";
  g.drawImage(document.querySelector(css) as HTMLCanvasElement, 0, 0, 320, 180);
  const now = g.getImageData(0, 0, 320, 180).data, old = (window as any).__kept[other];
  let sum = 0;
  for (let i = 0; i < now.length; i += 4) sum += Math.abs(now[i] - old[i]) + Math.abs(now[i + 1] - old[i + 1]) + Math.abs(now[i + 2] - old[i + 2]);
  return sum / (now.length / 4) / 3;
}, [selector, against] as const);

test.use({ actionTimeout: 30_000 });
const PROGRAM = 'canvas[aria-label^="Program frame"]';

async function start(page: Page, film = FILM, trim = [2, 6]): Promise<string> {
  await page.addInitScript(() => { localStorage.setItem("tutorcut-screen", "simple"); localStorage.setItem("openreel-onboarding-complete", "true"); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click();
  await page.locator(PROGRAM).waitFor({ timeout: 60_000 });
  await page.locator('[data-tour="assets"] input[type="file"]').setInputFiles(film);
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.some((item: any) => item.metadata && !item.isPending), undefined, { timeout: 60_000 });
  return page.evaluate(async ([inPoint, outPoint]) => {
    const state = (window as any).__openreelE2E.project.getState(), track = state.project.timeline.tracks.find((one: any) => one.type === "video");
    await state.addClip(track.id, state.project.mediaLibrary.items[0].id, 0);
    const now = (window as any).__openreelE2E.project.getState(), clip = now.project.timeline.tracks.flatMap((one: any) => one.clips)[0];
    await now.executeAction({ id: crypto.randomUUID(), timestamp: Date.now(), type: "clip/trim", params: { clipId: clip.id, inPoint, outPoint } });
    return clip.id;
  }, trim);
}

test("a clip opens as layers, takes text and keys, exports as shown, and undoes back to the plain clip", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await start(page), before = await clips(page);
  await frame(page, "plain", 1);

  await page.locator(`[data-timeline-item-id="${id}"]`).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open as Layers" }).click();
  const layers = page.getByRole("dialog", { name: "Layers" });
  await expect(layers).toBeVisible({ timeout: 60_000 });
  // The picture is where it was, and its sound is a clip of its own at the same place.
  expect(await frame(page, "opened", 1, "plain")).toBeLessThan(1.5);
  const opened = await clips(page);
  expect(opened.find((clip) => clip.id === id)).toMatchObject({ startTime: before[0].startTime, duration: before[0].duration, names: ["video"] });
  expect(opened.find((clip) => clip.id !== id && clip.type === "audio")).toMatchObject({ startTime: before[0].startTime, duration: before[0].duration, inPoint: before[0].inPoint });

  await layers.getByRole("button", { name: "Add layer" }).click();
  await layers.getByRole("button", { name: "Text layer" }).click();
  await expect.poll(async () => (await clips(page)).find((clip) => clip.id === id)?.names).toContain("text");

  await layers.getByRole("button", { name: "Done" }).click();
  await expect(layers).toBeHidden();
  expect(await frame(page, "with text", 1, "plain")).toBeGreaterThan(0.2);
  await page.evaluate(() => (window as any).__openreelE2E.timeline.getState().seekTo(1));
  await expect.poll(() => shownDiff(page, PROGRAM, "with text"), { timeout: 30_000 }).toBeLessThan(1.5);

  const undo = page.locator(".simple-timeline-toolbar").getByRole("button", { name: "Undo" });
  for (let i = 0; i < 12 && (await clips(page)).find((clip) => clip.id === id)?.names; i++) await undo.click();
  const back = await clips(page);
  expect(back).toHaveLength(before.length);
  expect(back.find((clip) => clip.id === id)).toEqual(before.find((clip) => clip.id === id));
  expect(await frame(page, "back", 1, "plain")).toBeLessThan(0.5);
});

test("a 3D scene is changed by hand in one undo step per drag, and can start over", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page);
  await page.getByRole("button", { name: "Effects", exact: true }).click();
  await page.getByRole("button", { name: "Hyperjumper Style", exact: true }).click();
  await page.getByRole("button", { name: "Add Disco Title" }).click();
  const open = page.getByRole("button", { name: "Open clip as layers" });
  await open.click({ timeout: 90_000 });
  const layers = page.getByRole("dialog", { name: "Layers" }), stage = () => page.evaluate(() => {
    const hook = (window as any).__openreelE2E, state = hook.project.getState(), one = state.project.motionCompositions.map((composition: any) => hook.core.motionStage.stageOf(composition)).find(Boolean);
    return { shake: one.shake as number, edited: !!one.edited, words: one.items[0].words as string, undos: state.actionHistory?.getUndoStack?.().length ?? null };
  });
  await expect(layers).toBeVisible({ timeout: 60_000 });
  const first = await stage();
  // Without a graphics card the window is busy drawing its first 3D pictures for a while.
  await layers.getByRole("button", { name: /^Select / }).first().click({ timeout: 120_000 });
  // The picture is there without moving the playhead first.
  await expect.poll(() => page.evaluate(() => {
    const g = new OffscreenCanvas(64, 36).getContext("2d")!;
    let most = 0;
    for (const canvas of document.querySelectorAll<HTMLCanvasElement>('.layers-window canvas[aria-hidden="true"]')) {
      if (canvas.width < 200 || canvas.height < 100) continue;
      g.clearRect(0, 0, 64, 36);
      g.drawImage(canvas, 0, 0, 64, 36);
      const { data } = g.getImageData(0, 0, 64, 36);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
      most = Math.max(most, sum / (64 * 36 * 3));
    }
    return most;
  }), { timeout: 60_000 }).toBeGreaterThan(8);

  const words = layers.getByRole("textbox", { name: "Words", exact: true });
  await words.fill("night");
  await words.press("Enter");
  await expect.poll(async () => (await stage()).words, { timeout: 30_000 }).toBe("night");
  expect((await stage()).edited).toBe(true);

  const slider = layers.getByRole("slider").first(), box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(box.x + box.width / 2 + i * 12, box.y + box.height / 2);
  await page.mouse.up();
  await expect.poll(async () => (await stage()).shake).toBeGreaterThan(first.shake + 0.1);
  // One undo takes back the whole drag, the next one the words.
  const undo = layers.getByRole("button", { name: "Undo" });
  await undo.click();
  await expect.poll(async () => (await stage()).shake).toBeCloseTo(first.shake, 3);
  expect((await stage()).words).toBe("night");

  await layers.getByRole("button", { name: "Done" }).click();
  await expect(layers).toBeHidden();
  await page.getByRole("button", { name: "Start over" }).click();
  await expect.poll(stage, { timeout: 60_000 }).toMatchObject({ edited: false, words: first.words });
});

test("opened as layers, a clip looks the same however it was edited", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await start(page, fileURLToPath(new URL("./fixtures/real-interview.mp4", import.meta.url)), [0.5, 2.5]);
  const { out: rows, moves } = await page.evaluate(async (clipId) => {
    const hook = (window as any).__openreelE2E, base = hook.project.getState().getFullProject(), engine = hook.engine.getState().videoEngine;
    const withClip = (change: object, settings = {}) => ({ ...base, settings: { ...base.settings, ...settings }, timeline: { ...base.timeline, tracks: base.timeline.tracks.map((track: any) => ({ ...track, clips: track.clips.map((clip: any) => (clip.id === clipId ? { ...clip, ...change } : clip)) })) } });
    const read = async (project: any, time: number) => {
      const drawn = await engine.renderFrame(project, time, project.settings.width, project.settings.height), g = new OffscreenCanvas(320, 180).getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.drawImage(drawn.image, 0, 0, 320, 180);
      return g.getImageData(0, 0, 320, 180).data;
    };
    const plain = base.timeline.tracks.flatMap((track: any) => track.clips).find((clip: any) => clip.id === clipId), place = plain.transform;
    const cases: Record<string, any> = {
      plain: withClip({}),
      "twice as fast": withClip({ speed: 2, duration: 1 }),
      reversed: withClip({ reversed: true }),
      moved: withClip({ transform: { ...place, position: { x: 200, y: -90 }, scale: { x: 0.6, y: 0.6 }, rotation: 12, opacity: 0.7 } }),
      cropped: withClip({ transform: { ...place, crop: { x: 0.2, y: 0.1, width: 0.5, height: 0.7 } } }),
      filled: withClip({ transform: { ...place, fitMode: "cover" } }, { width: 1080, height: 1080 }),
      tall: withClip({}, { width: 1080, height: 1920 }),
      blurred: withClip({ effects: [{ id: "e", type: "blur", params: { radius: 12 }, enabled: true }] }),
    };
    const out: Record<string, number[]> = {}, difference = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let sum = 0;
      for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      return Math.round((sum / (a.length / 4) / 3) * 100) / 100;
    };
    // How much the picture changes by itself, so a frame from the wrong moment cannot pass.
    const moves = difference(await read(cases.plain, 0), await read(cases.plain, 1.9));
    for (const [name, project] of Object.entries(cases)) {
      const opened = hook.openClipAsLayers(project, clipId);
      if (!opened.ok) throw new Error(`${name}: ${opened.message}`);
      out[name] = [];
      for (const time of [0, 0.9]) {
        out[name].push(difference(await read(project, time), await read(opened.project, time)));
      }
    }
    return { out, moves };
  }, id);
  console.log("[layers] same picture:", JSON.stringify(rows), "moves", moves);
  expect(moves).toBeGreaterThan(2);
  for (const [name, diffs] of Object.entries(rows)) for (const diff of diffs) expect(diff, name).toBeLessThan(1);
});
