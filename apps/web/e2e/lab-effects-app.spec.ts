import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { seek, settle, waitForPresentedPlayhead } from "./helpers";
import { exportTo } from "./motion-track-flow";

/** The time and picture effects in the real editor: their settings, and an exported file against the preview. */
const HITS = [0.4, 1, 1.7, 2.3];
/** Three seconds of silence with four short knocks. */
function knocks(): Buffer {
  const rate = 48000, n = rate * 3, wav = Buffer.alloc(44 + n * 2);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(n * 2, 40);
  for (const hit of HITS) for (let i = 0; i < rate / 8; i++) wav.writeInt16LE(Math.round(26000 * Math.exp(-i / 900) * Math.sin(i * 0.02)), 44 + (Math.round(hit * rate) + i) * 2);
  return wav;
}

async function openInterview(page: Page): Promise<string> {
  await page.addInitScript(() => { localStorage.setItem("tutorcut-screen", "simple"); localStorage.setItem("openreel-onboarding-complete", "true"); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click();
  await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 90_000 });
  await page.locator('[data-tour="assets"] input[type="file"]').setInputFiles(fileURLToPath(new URL("./fixtures/real-interview.mp4", import.meta.url)));
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.filter((item: any) => item.metadata && !item.isPending).length === 1, undefined, { timeout: 60_000 });
  return page.evaluate(async () => {
    const store = (window as any).__openreelE2E.project, { timeline, mediaLibrary } = store.getState().project;
    await store.getState().updateSettings({ width: 640, height: 360 });
    await store.getState().addClip(timeline.tracks.find((track: any) => track.type === "video").id, mediaLibrary.items[0].id, 0);
    return store.getState().project.timeline.tracks.flatMap((track: any) => track.clips)[0].id;
  });
}

test("the settings: three looks, listening to the sound, and undo", async ({ page }) => {
  test.setTimeout(240_000);
  const id = await openInterview(page);
  page.setDefaultTimeout(20_000);
  const effect = () => page.evaluate((id) => (window as any).__openreelE2E.project.getState().project.timeline.tracks.flatMap((track: any) => track.clips).find((clip: any) => clip.id === id).effects[0].params, id);
  await page.evaluate(async (id) => (window as any).__openreelE2E.project.getState().addVideoEffect(id, "lab-sound-fossils", { ...(window as any).__openreelE2E.core.proEffects.PRO_EFFECT_DEFAULTS["lab-sound-fossils"], seed: 77 }), id);
  await page.locator(`[data-timeline-item-id="${id}"]`).first().click();
  await page.getByText("Effects · 1", { exact: true }).click();
  await page.getByRole("button", { name: "Expand Video Effects section" }).click();
  const looks = page.getByRole("group", { name: "Ready-made looks" });
  await looks.scrollIntoViewIfNeeded();
  await expect(looks.getByRole("button", { name: "Stone Echo" })).toHaveAttribute("aria-pressed", "true");
  await looks.getByRole("button", { name: "Bone Tower" }).click();
  await expect(looks.getByRole("button", { name: "Bone Tower" })).toHaveAttribute("aria-pressed", "true");
  expect(await effect()).toMatchObject({ layout: "tower", rings: 16, seed: 77 });
  await page.locator(".simple-timeline-toolbar").getByRole("button", { name: "Undo" }).click();
  await expect(looks.getByRole("button", { name: "Stone Echo" })).toHaveAttribute("aria-pressed", "true");
  // The interview is silent; the knocks play under it, on a sound track.
  await page.locator('[data-tour="assets"] input[type="file"]').setInputFiles({ name: "knocks.wav", mimeType: "audio/wav", buffer: knocks() });
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.some((item: any) => item.name === "knocks.wav" && item.metadata && !item.isPending), undefined, { timeout: 60_000 });
  await page.evaluate(async () => {
    const state = (window as any).__openreelE2E.project.getState(), { timeline, mediaLibrary } = state.project;
    await state.addClip(timeline.tracks.find((track: any) => track.type === "audio").id, mediaLibrary.items.find((item: any) => item.name === "knocks.wav").id, 0);
  });
  await page.getByRole("button", { name: "Listen to the sound" }).click();
  await expect(page.getByText(/^4 loud hits found/)).toBeVisible({ timeout: 60_000 });
  const heard = String((await effect()).peaks).split(";").map((hit) => Number(hit.split(":")[0]));
  HITS.forEach((hit, i) => expect(Math.abs(heard[i] - hit), `knock ${i + 1}`).toBeLessThan(0.06));
  if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/ui5.png` });
});

/** Each effect by itself, so that the slow ones, which look for the person in many moments of each frame, run on different machines. */
const PARTS = 9;
for (let part = 0; part < PARTS; part++) {
  test(`an exported file shows what the preview shows (part ${part + 1}/${PARTS})`, async ({ page }, testInfo) => {
    test.setTimeout(1_500_000);
    await openInterview(page);
    const LONG = 0.5;
    // Every effect on a short piece of its own, one after the other.
    const types = await page.evaluate(([long, part, parts]) => {
      const { project: store, core } = (window as any).__openreelE2E, types = Object.keys(core.labEffects.LAB_LOOKS).filter((_, i) => i % parts === part), { project } = store.getState();
      store.setState({ project: { ...project, timeline: { ...project.timeline, duration: types.length * long, tracks: project.timeline.tracks.map((track: any) => track.clips.length === 0 ? track : { ...track, clips: types.map((type, i) => ({
        ...track.clips[0], id: `piece-${i}`, startTime: i * long, duration: long, inPoint: 0.2 + (i * parts + part) * 0.2, outPoint: 0.2 + (i * parts + part) * 0.2 + long,
        // The slow ones are set to be well on their way in the middle of a piece.
        effects: [{ id: `fx-${i}`, type, enabled: true, params: { ...core.proEffects.PRO_EFFECT_DEFAULTS[type], ...(type === "lab-wet-fresco" || type === "lab-chemical-bloom" ? { grow: 0.5 } : type === "lab-perspective-theft" ? { over: 0.2 } : type === "lab-sound-fossils" ? { beat: 8 } : {}) } }],
      })) }) } } });
      return types;
    }, [LONG, part, PARTS] as const);
    const frames = types.map((_, i) => Math.round((i * LONG + 0.4) * 30)), shown: number[][] = [];
    for (const frame of frames) {
      await seek(page, frame / 30 + 0.001);
      await settle(page, 1200);
      // Without a graphics card the first picture with the person cut out in many moments takes a while.
      await waitForPresentedPlayhead(page, 180_000);
      shown.push(await page.evaluate(async () => {
        const read = () => { const g = new OffscreenCanvas(160, 90).getContext("2d", { willReadFrequently: true })!; g.imageSmoothingQuality = "high"; g.drawImage(document.querySelector('canvas[aria-label^="Program frame"]') as HTMLCanvasElement, 0, 0, 160, 90); return Array.from(g.getImageData(0, 0, 160, 90).data).filter((_, i) => i % 4 < 3); };
        // Until the monitor has settled on the finished picture. On a slow machine it stays black for a while first.
        let last = read();
        for (let same = 0, i = 0; same < 4 && i < 200; i++) { await new Promise((done) => setTimeout(done, 400)); const next = read(); same = next.some((v) => v > 24) && next.every((v, at) => v === last[at]) ? same + 1 : 0; last = next; }
        return last;
      }));
      expect(shown[shown.length - 1].some((v) => v > 24), "the preview drew something").toBe(true);
    }
    const file = testInfo.outputPath("effects.mp4");
    // Without a graphics card, finding the person in every moment of every frame takes minutes.
    const started = Date.now();
    await exportTo(page, file, 900_000);
    console.log(`[lab] exported in ${Math.round((Date.now() - started) / 1000)} s`);
    expect(types).toHaveLength(1);
    const rows = types.map((type, i) => {
      const out = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `select=eq(n\\,${frames[i]}),scale=160:90:flags=area:in_color_matrix=bt709,format=rgb24`, "-frames:v", "1", "-f", "rawvideo", "-"], { maxBuffer: 1 << 24 });
      expect(out.length, type).toBe(160 * 90 * 3);
      let sum = 0;
      for (let at = 0; at < out.length; at++) sum += Math.abs(out[at] - shown[i][at]);
      return { type, apart: sum / out.length };
    });
    console.log(rows.map((row) => `[lab] ${row.type.padEnd(24)} preview against file: ${row.apart.toFixed(2)}`).join("\n"));
    for (const row of rows) expect.soft(row.apart, row.type).toBeLessThan(5);
  });
}
