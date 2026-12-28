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

test("Drop and bounce: titles and shapes land in the picture, the same in the preview and the export, in one undo step", async ({ page }) => {
  test.setTimeout(300_000);
  await startWithVideo(page);
  await seek(page, 2.5);
  await compare(page, true);
  const items = await page.evaluate(() => {
    const e = (window as any).__openreelE2E, store = e.project.getState(), made: { type: string; id: string; trackId: string }[] = [];
    const tracks = (count: number) => { for (let i = 0; i < count; i++) void e.project.getState().addTrack("text"); };
    tracks(1);
    const track = e.project.getState().project.timeline.tracks[0];
    "DROP IT".split("").forEach((letter, i) => {
      if (letter === " ") return;
      const clip = store.createTextClip(track.id, 0, letter, 5, { fontFamily: "Inter", fontSize: 260, fontWeight: 900, color: ["#ffd447", "#ff6b6b", "#5ad1ff"][i % 3] });
      store.updateTextTransform(clip.id, { position: { x: 0.17 + i * 0.11, y: 0.35 } });
      made.push({ type: "text-clip", id: clip.id, trackId: track.id });
    });
    for (const [shape, x] of [["rectangle", 0.3], ["circle", 0.62]] as const) made.push({ type: "shape-clip", id: store.createShapeClip(track.id, 0, shape, 5, { fill: { type: "solid", color: "#8f7bff", opacity: 1 }, position: { x, y: 0.7 } }).id, trackId: track.id });
    e.ui.getState().selectMultiple(made);
    return made.map((item) => item.id);
  });
  expect(items).toHaveLength(8);
  const keys = () => page.evaluate(() => { const project = (window as any).__openreelE2E.project.getState().getFullProject(); return [...project.textClips, ...project.shapeClips].map((clip: any) => (clip.keyframes ?? []).length as number); });
  const before = await keys();
  await page.getByRole("button", { name: "Animations", exact: true }).first().click();
  const panel = page.getByRole("region", { name: "Drop and bounce" });
  for (const name of ["Drop in", "Fall down", "Throw in", "Float around"]) {
    await panel.getByRole("button", { name, exact: true }).click();
    await expect.poll(async () => (await keys()).every((count) => count > 5), { timeout: 15_000 }).toBe(true);
    for (const frame of [12, 24, 75, 88]) {
      await seek(page, frame / 30 + 0.001);
      const { apart, acts } = await compare(page);
      console.log(`[drop] ${name} at frame ${frame}: ${apart.toFixed(2)}, changes the picture by ${acts.toFixed(2)}`);
      expect.soft(apart, `${name} at frame ${frame}`).toBeLessThan(3);
      if (frame === 75) expect.soft(acts, name).toBeGreaterThan(3);
      if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/drop-${name.split(" ")[0]}-${frame}.png` });
    }
    if (name === "Fall down") {
      // The handles lie on the letter where it landed, and dragging it from there takes the whole fall along.
      const place = () => page.evaluate((id) => { const project = (window as any).__openreelE2E.project.getState().getFullProject(), clip = project.textClips.find((one: any) => one.id === id), key = clip.keyframes.filter((one: any) => one.property === "position.y").at(-1); return { rest: clip.transform.position.y as number, now: key.value as number, height: project.settings.height as number }; }, items[0]);
      const at = await place(), all = await page.evaluate(() => (window as any).__openreelE2E.ui.getState().selectedItems);
      await page.evaluate((item) => (window as any).__openreelE2E.ui.getState().select(item), all[0]);
      const picture = (await page.locator('canvas[aria-label^="Program frame"]').boundingBox())!, box = (await page.locator("[data-text-transform-handles]").boundingBox())!;
      expect(Math.abs((box.y + box.height / 2 - picture.y) / picture.height - at.now)).toBeLessThan(0.03);
      expect(at.now - at.rest).toBeGreaterThan(0.3);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - picture.height * 0.1, { steps: 5 });
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - picture.height * 0.2, { steps: 5 });
      await page.mouse.up();
      await expect.poll(async () => (await place()).now - at.now).toBeLessThan(-0.15);
      const after = await place();
      expect(after.now - at.now).toBeCloseTo(after.rest - at.rest, 3);
      await undo(page);
      await page.evaluate((list) => (window as any).__openreelE2E.ui.getState().selectMultiple(list), all);
    }
    await expect(panel.locator('[aria-pressed="true"]')).toHaveText(name);
    await undo(page);
    await expect.poll(keys, name).toEqual(before);
  }
});

test("Bendy Limb: a dragged dot bends the arm of a cut-out, the same in the preview and the export", async ({ page }) => {
  test.setTimeout(300_000);
  await startWithVideo(page);
  // A figure with one arm, on nothing.
  const picture = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 1280; canvas.height = 720;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#3f7de0"; g.beginPath(); g.roundRect(520, 250, 200, 400, 60); g.fill();
    g.fillStyle = "#f0c39a"; g.beginPath(); g.arc(620, 170, 85, 0, 7); g.fill();
    g.strokeStyle = "#3f7de0"; g.lineWidth = 60; g.lineCap = "round"; g.beginPath(); g.moveTo(690, 320); g.lineTo(1000, 320); g.stroke();
    g.fillStyle = "#f0c39a"; g.beginPath(); g.arc(1030, 320, 45, 0, 7); g.fill();
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.locator('[data-tour="assets"] input[type="file"]').first().setInputFiles({ name: "figure.png", mimeType: "image/png", buffer: Buffer.from(picture, "base64") });
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.filter((item: any) => item.metadata && !item.isPending).length === 2, undefined, { timeout: 60_000 });
  const id = await page.evaluate(async () => {
    const e = (window as any).__openreelE2E, store = e.project;
    await store.getState().addTrack("video", 0);
    const { timeline, mediaLibrary } = store.getState().project, video = timeline.tracks.find((track: any) => track.clips.length), free = timeline.tracks.slice(0, timeline.tracks.indexOf(video)).find((track: any) => track.type === "video");
    await store.getState().addClip(free.id, mediaLibrary.items.find((item: any) => item.name === "figure.png").id, 0);
    const clip = store.getState().project.timeline.tracks.find((track: any) => track.id === free.id).clips[0];
    e.ui.getState().select({ type: "clip", id: clip.id, trackId: free.id });
    return clip.id as string;
  });
  await seek(page, 1);
  await compare(page, true);
  await page.evaluate(async (clip) => { await (window as any).__openreelE2E.project.getState().addVideoEffect(clip, "look-limb", { amount: 100, jointX: 54, jointY: 44.4, restX: 80.5, restY: 44.4, handX: 80.5, handY: 44.4, wide: 15 }); }, id);
  const dots = page.getByTestId("limb-overlay"), hand = dots.locator('[data-end-handle="hand"]');
  const screen = (await page.locator('canvas[aria-label^="Program frame"]').boundingBox())!;
  const params = () => page.evaluate((clip) => (window as any).__openreelE2E.project.getState().project.timeline.tracks.flatMap((track: any) => track.clips).find((one: any) => one.id === clip).effects[0].params, id);
  for (const [name, x, y] of [["up", 72, 12], ["loop", 45, 70], ["far", 97, 90]] as const) {
    const from = (await hand.boundingBox())!, size = Math.min(screen.width / 16, screen.height / 9), left = screen.x + (screen.width - size * 16) / 2, top = screen.y + (screen.height - size * 9) / 2;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(left + size * 16 * 0.6, top + size * 9 * 0.5, { steps: 3 });
    await page.mouse.move(left + (size * 16 * x) / 100, top + (size * 9 * y) / 100, { steps: 3 });
    await page.mouse.up();
    await expect.poll(async () => Math.abs((await params()).handX - x) < 1 && Math.abs((await params()).handY - y) < 1).toBe(true);
    const { apart, acts } = await compare(page);
    console.log(`[limb] ${name}: ${apart.toFixed(2)}, changes the picture by ${acts.toFixed(2)}`);
    expect.soft(apart, name).toBeLessThan(3);
    expect.soft(acts, name).toBeGreaterThan(1);
    if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/limb-${name}.png` });
  }
  await undo(page);
  await expect.poll(async () => Math.round((await params()).handX)).toBe(45);
});
