import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { seek, settle, waitForPresentedPlayhead } from "./helpers";
import { exportTo } from "./motion-track-flow";

/** An answer as it comes out of a chat: words, a settings block and a code block for every effect. */
const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D u_input;
uniform vec2 u_resolution;
uniform float u_time;
out vec4 fragColor;
`;
const number = (name: string, start: number, min = 0, max = 100) => ({ name, label: name, type: "number", default: start, min, max, step: 1 });
const block = (name: string, category: string, params: object[], glsl: string) => `Here is ${name}.\n\n\`\`\`json\n${JSON.stringify({ id: "gpt-x", name, category, params }, null, 2)}\n\`\`\`\n\n\`\`\`glsl\n${glsl}\n\`\`\`\n\n`;
const ANSWER = [
  block("Moving Bars", "effect", [number("strength", 100), { name: "tint", label: "Color", type: "color", default: "#ff1838", min: 0, max: 1, step: 1 }], `${HEAD}uniform float u_strength;
uniform vec4 u_tint;
void main() {
  vec4 src = texture(u_input, vUv);
  float bar = step(0.5, fract(vUv.x * 3.0 + u_time * 0.5));
  fragColor = vec4(mix(src.rgb, u_tint.rgb, bar * u_strength / 100.0), src.a);
}`),
  block("Night Glow", "fill", [number("brightness", 80)], `${HEAD.replace("uniform sampler2D u_input;\n", "")}uniform float u_brightness;
void main() {
  fragColor = vec4(vec3(0.1, 0.5, 1.0) * smoothstep(0.5, 0.0, distance(vUv, vec2(0.5))) * u_brightness / 100.0, 1.0);
}`),
  block("Slow Curtain", "effect", [number("progress", 0)], `${HEAD}uniform float u_progress;
void main() {
  vec4 src = texture(u_input, vUv);
  fragColor = vec4(src.rgb * step(vUv.x, u_progress / 100.0), src.a);
}`),
  block("Broken One", "effect", [number("strength", 100)], `${HEAD}uniform float u_strength;
void main() { fragColor = texture(u_input, vUv) * u_strength + nothing; }`),
].join("");

const look = (page: Page) => page.evaluate(async () => {
  const read = () => { const g = new OffscreenCanvas(160, 90).getContext("2d", { willReadFrequently: true })!; g.imageSmoothingQuality = "high"; g.drawImage(document.querySelector('canvas[aria-label^="Program frame"]') as HTMLCanvasElement, 0, 0, 160, 90); return Array.from(g.getImageData(0, 0, 160, 90).data).filter((_, i) => i % 4 < 3); };
  let last = read();
  for (let same = 0, i = 0; same < 8 && i < 60; i++) { await new Promise((done) => setTimeout(done, 300)); const next = read(); same = next.every((v, at) => v === last[at]) ? same + 1 : 0; last = next; }
  return last;
});

const apart = (a: ArrayLike<number>, b: ArrayLike<number>) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); return sum / a.length; };
const frameOf = (file: string, frame: number) => execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `select=eq(n\\,${frame}),scale=160:90:flags=area:in_color_matrix=bt709,format=rgb24`, "-frames:v", "1", "-f", "rawvideo", "-"], { maxBuffer: 1 << 24 });
const shelf = (page: Page) => page.getByRole("region", { name: "My effects" });
const openShelf = async (page: Page) => {
  await page.getByRole("button", { name: "Effects", exact: true }).first().click();
  await page.getByRole("button", { name: "Hyperjumper Style", exact: true }).click();
};

test("effects from a pasted answer: checked, kept for every project, and the same in the file as in the preview", async ({ page }, testInfo) => {
  test.setTimeout(900_000);
  const start = async () => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /Horizontal/ }).click();
    await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 90_000 });
  };
  await page.addInitScript(() => { localStorage.setItem("tutorcut-screen", "simple"); localStorage.setItem("openreel-onboarding-complete", "true"); });
  await start();
  await openShelf(page);
  await shelf(page).getByRole("button", { name: "Import effect" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Effect text").fill("Nothing to see here");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByText("There is no effect in this text.", { exact: false })).toBeVisible();
  await dialog.getByLabel("Effect text").fill(ANSWER);
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByText(/Broken One[\s\S]*does not compile[\s\S]*nothing/)).toBeVisible({ timeout: 30_000 });
  if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/dialog.png` });
  await page.keyboard.press("Escape");
  await expect(shelf(page).locator("[data-effect-preview]")).toHaveCount(3);

  // A new project, after the app was closed: they are still here.
  await start();
  await openShelf(page);
  await expect(shelf(page).locator("[data-effect-preview]")).toHaveCount(3);
  await page.locator('[data-tour="assets"] input[type="file"]').first().setInputFiles(fileURLToPath(new URL("./fixtures/real-interview.mp4", import.meta.url)));
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.filter((item: any) => item.metadata && !item.isPending).length === 1, undefined, { timeout: 60_000 });
  await page.evaluate(async () => {
    const store = (window as any).__openreelE2E.project, { timeline, mediaLibrary } = store.getState().project;
    await store.getState().updateSettings({ width: 640, height: 360 });
    await store.getState().addClip(timeline.tracks.find((track: any) => track.type === "video").id, mediaLibrary.items[0].id, 0);
    const { project } = store.getState();
    store.getState().loadProject({ ...project, timeline: { ...project.timeline, duration: 8, tracks: project.timeline.tracks.map((track: any) => track.clips.length === 0 ? track : { ...track, clips: [0, 1, 2, 3].map((i) => ({ ...track.clips[0], id: `piece-${i}`, startTime: i * 2, duration: 2, inPoint: 0.2, outPoint: 2.2 })) }) } });
  });
  const names = ["Moving Bars", "Night Glow", "Slow Curtain"];
  for (const [i, name] of names.entries()) {
    await page.locator(`[data-timeline-item-id="piece-${i}"]`).first().click();
    await shelf(page).getByRole("button", { name: new RegExp(`^${name}\\.`) }).dblclick();
    await expect.poll(() => page.evaluate((i) => (window as any).__openreelE2E.project.getState().project.timeline.tracks.flatMap((track: any) => track.clips).find((clip: any) => clip.id === `piece-${i}`).effects.length, i)).toBe(1);
  }
  if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/shelf.png` });
  const state = () => page.evaluate(() => { const { project } = (window as any).__openreelE2E.project.getState(), clip = project.timeline.tracks.flatMap((track: any) => track.clips).find((one: any) => one.id === "piece-2"); return { carried: (project.generatedShaders ?? []).length, effects: clip.effects.length, keys: clip.keyframes.map((key: any) => [key.time, key.value]) }; });
  expect(await state()).toEqual({ carried: 3, effects: 1, keys: [[0, 0], [1, 100]] });
  // One undo takes back the effect, its keyframes and the copy in the project.
  await page.evaluate(() => (window as any).__openreelE2E.project.getState().undo());
  expect(await state()).toEqual({ carried: 2, effects: 0, keys: [] });
  await page.evaluate(() => (window as any).__openreelE2E.project.getState().redo());
  expect(await state()).toEqual({ carried: 3, effects: 1, keys: [[0, 0], [1, 100]] });

  // Taken off the shelf, the video keeps them; saved and opened again too.
  for (const name of names) await shelf(page).getByRole("button", { name: `Remove ${name}` }).click();
  await expect(shelf(page).locator("[data-effect-preview]")).toHaveCount(0);
  await page.evaluate(() => { const store = (window as any).__openreelE2E.project; store.getState().loadProject({ ...store.getState().project }); });

  // [seconds, piece, moment]; the last is the plain picture.
  const moments = [0.5, 1.5, 3, 4.5, 5.5, 7].map((time) => Math.round(time * 30)), shown: number[][] = [];
  for (const frame of moments) {
    await seek(page, frame / 30 + 0.001);
    await settle(page, 800);
    await waitForPresentedPlayhead(page);
    shown.push(await look(page));
    if (process.env.LOOK_OUT) await page.locator('canvas[aria-label^="Program frame"]').screenshot({ path: `${process.env.LOOK_OUT}/at-${frame}.png` });
  }
  const file = testInfo.outputPath("mine.mp4");
  await exportTo(page, file);
  for (const [i, frame] of moments.entries()) {
    const out = frameOf(file, frame);
    console.log(`[mine] frame ${frame}: preview against file ${apart(out, shown[i]).toFixed(2)}, against the plain picture ${apart(shown[i], shown[5]).toFixed(2)}`);
    expect.soft(apart(out, shown[i]), `frame ${frame}`).toBeLessThan(5);
  }
  expect(apart(shown[0], shown[1]), "the bars move").toBeGreaterThan(20);
  expect(apart(shown[2], shown[5]), "the glow is over the picture").toBeGreaterThan(10);
  expect(apart(shown[3], shown[5]), "half of the curtain is closed").toBeGreaterThan(20);
  expect(apart(shown[4], shown[5]), "the curtain is open").toBeLessThan(12);
});

test("any effect from the panel, a person's own included, on everything below an adjustment layer", async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  page.setDefaultTimeout(20_000);
  await page.addInitScript(() => { localStorage.setItem("tutorcut-screen", "simple"); localStorage.setItem("openreel-onboarding-complete", "true"); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click();
  await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 90_000 });
  await openShelf(page);
  await shelf(page).getByRole("button", { name: "Import effect" }).click();
  await page.getByRole("dialog").locator('input[type="file"]').setInputFiles({ name: "mine.json", mimeType: "application/json", buffer: Buffer.from(ANSWER) });
  await expect(page.getByRole("dialog").getByText(/Broken One/)).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await page.locator('[data-tour="assets"] input[type="file"]').first().setInputFiles(fileURLToPath(new URL("./fixtures/real-interview.mp4", import.meta.url)));
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.filter((item: any) => item.metadata && !item.isPending).length === 1, undefined, { timeout: 60_000 });
  const id = await page.evaluate(async () => {
    const store = (window as any).__openreelE2E.project, { timeline, mediaLibrary } = store.getState().project;
    await store.getState().updateSettings({ width: 640, height: 360 });
    await store.getState().addClip(timeline.tracks.find((track: any) => track.type === "video").id, mediaLibrary.items[0].id, 0);
    const { project } = store.getState();
    store.getState().loadProject({ ...project, timeline: { ...project.timeline, duration: 2, tracks: project.timeline.tracks.map((track: any) => ({ ...track, clips: track.clips.map((clip: any) => ({ ...clip, duration: 2, outPoint: clip.inPoint + 2 })) })) } });
    return store.getState().project.timeline.tracks.flatMap((track: any) => track.clips)[0].id;
  });
  await seek(page, 1);
  await settle(page, 800);
  const plain = await look(page);
  await page.locator(`[data-timeline-item-id="${id}"]`).first().click();
  await page.getByRole("button", { name: "Expand Effects · 0 section" }).click();
  await page.getByRole("button", { name: "Expand Adjustment Layers section" }).click();
  await page.getByRole("button", { name: "Add Adjustment Layer" }).click();
  const add = async (name: string) => {
    await page.getByRole("button", { name: "Add Effect", exact: true }).last().click();
    const picker = page.getByRole("dialog", { name: "Add video effect" });
    // The panel above may still be filling up. The list stays on the screen all the same.
    await page.getByRole("button", { name: "Add Effect", exact: true, includeHidden: true }).last().evaluate((button) => { const late = document.createElement("div"); late.style.height = "900px"; button.before(late); setTimeout(() => late.remove(), 3000); });
    await picker.getByLabel("Search visual effects").fill(name);
    await picker.getByRole("button", { name: `Preview and add ${name}`, exact: true }).click();
  };
  await add("Moving Bars");
  await add("Invert");
  const layers = () => page.evaluate(() => { const { project } = (window as any).__openreelE2E.project.getState(); return { carried: (project.generatedShaders ?? []).length, types: project.adjustmentLayers[0].effects.map((effect: any) => effect.type) }; });
  await expect.poll(async () => (await layers()).types.length).toBe(2);
  expect((await layers()).carried).toBe(1);
  if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/layer.png` });
  await seek(page, 1.001);
  await settle(page, 800);
  await waitForPresentedPlayhead(page);
  const shown = await look(page), file = testInfo.outputPath("layer.mp4");
  await exportTo(page, file);
  const out = frameOf(file, 30);
  console.log(`[layer] preview against file ${apart(out, shown).toFixed(2)}, against the plain picture ${apart(shown, plain).toFixed(2)}`);
  expect(apart(out, shown)).toBeLessThan(5);
  expect(apart(shown, plain)).toBeGreaterThan(20);
});
