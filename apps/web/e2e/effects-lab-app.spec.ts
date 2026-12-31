import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { seek, settle, waitForPresentedPlayhead } from "./helpers";
import { exportTo } from "./motion-track-flow";

/** The upgraded effects in the real editor: when they start, and an exported file against the preview. */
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

test("timing, advanced settings and color pickers in the effect settings", async ({ page }) => {
  test.setTimeout(240_000);
  const id = await openInterview(page);
  page.setDefaultTimeout(20_000);
  const effect = () => page.evaluate((id) => (window as any).__openreelE2E.project.getState().project.timeline.tracks.flatMap((track: any) => track.clips).find((clip: any) => clip.id === id).effects[0].params, id);
  await page.evaluate(async (id) => (window as any).__openreelE2E.project.getState().addVideoEffect(id, "hyper-detail-light", { ...(window as any).__openreelE2E.core.proEffects.PRO_EFFECT_DEFAULTS["hyper-detail-light"] }), id);
  await page.locator(`[data-timeline-item-id="${id}"]`).first().click();
  await page.getByText("Effects · 1", { exact: true }).click();
  await page.getByRole("button", { name: "Expand Video Effects section" }).click();
  const setting = (name: string) => page.locator("span.text-text-secondary").getByText(name, { exact: true });
  await expect(setting("Light power")).toBeVisible();
  await expect(setting("Highlight knee")).toBeHidden();
  await page.getByRole("button", { name: "Advanced" }).click();
  await expect(setting("Highlight knee")).toBeVisible();
  await expect(setting("Light color R")).toHaveCount(0);
  await page.getByRole("button", { name: "Timing" }).click();
  await page.getByRole("combobox", { name: "Starts" }).click();
  await page.getByRole("option", { name: "On every beat" }).click();
  await expect(page.getByText(/no beats yet/)).toBeVisible();
  expect(await effect()).toMatchObject({ startOn: "beat" });
  await page.getByRole("combobox", { name: "Movement" }).click();
  await page.getByRole("option", { name: "Cathedral Hit" }).click();
  expect(await effect()).toMatchObject({ move: "own", moveTime: 2 });
  if (process.env.LOOK_OUT) await page.screenshot({ path: `${process.env.LOOK_OUT}/timing.png` });
  await page.locator(".simple-timeline-toolbar").getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await effect()).move ?? "none").toBe("none");
});

test("an exported file shows what the preview shows, on and off the beat", async ({ page }, testInfo) => {
  test.setTimeout(900_000);
  await openInterview(page);
  const LONG = 0.6;
  // [name, effect, settings]. Every one on a short piece of its own; there is a beat 0.3 s into every piece.
  const cases: [string, string, Record<string, unknown>][] = [
    ["detail light", "hyper-detail-light", { power: 3 }], ["gem", "hyper-gem", {}], ["plaster", "hyper-plaster", {}], ["broken shutter", "hyper-projector", { unstable: 90 }],
    ["electric: racing", "hyper-outline", { mode: "runner", lines: 24, lineLength: 130 }], ["electric: heartbeat", "hyper-outline", { mode: "heartbeat", lines: 24, lineLength: 130 }],
    ["hit on the beat", "hyper-invert", { startOn: "beat", move: "hit", moveTime: 0.4 }], ["cathedral hit on the beat", "hyper-detail-light", { startOn: "beat", move: "own" }],
    ["over before the picture", "hyper-invert", { playFor: 0.2 }], ["only on the person", "hyper-detail-light", { power: 3, onlyOn: "subject" }],
  ];
  await page.evaluate(({ cases, long }) => {
    const { project: store, core } = (window as any).__openreelE2E, { project } = store.getState();
    store.getState().loadProject({ ...project, timeline: { ...project.timeline, duration: cases.length * long, beatMarkers: cases.map((_, i) => ({ time: i * long + 0.3, strength: 1, index: i, isDownbeat: i % 4 === 0 })),
      tracks: project.timeline.tracks.map((track: any) => track.clips.length === 0 ? track : { ...track, clips: cases.map(([, type, params], i) => ({
        ...track.clips[0], id: `piece-${i}`, startTime: i * long, duration: long, inPoint: 0.2, outPoint: 0.2 + long,
        effects: [{ id: `fx-${i}`, type, enabled: true, params: { ...core.proEffects.PRO_EFFECT_DEFAULTS[type], ...params } }],
      })) }) } });
  }, { cases, long: LONG });
  const frames = cases.map((_, i) => Math.round((i * LONG + 0.4) * 30)), shown: number[][] = [];
  for (const [i, frame] of frames.entries()) {
    await seek(page, frame / 30 + 0.001);
    await settle(page, 800);
    await waitForPresentedPlayhead(page);
    shown.push(await page.evaluate(async () => {
      const read = () => { const g = new OffscreenCanvas(160, 90).getContext("2d", { willReadFrequently: true })!; g.imageSmoothingQuality = "high"; g.drawImage(document.querySelector('canvas[aria-label^="Program frame"]') as HTMLCanvasElement, 0, 0, 160, 90); return Array.from(g.getImageData(0, 0, 160, 90).data).filter((_, i) => i % 4 < 3); };
      let last = read();
      for (let same = 0, i = 0; same < 8 && i < 60; i++) { await new Promise((done) => setTimeout(done, 300)); const next = read(); same = next.every((v, at) => v === last[at]) ? same + 1 : 0; last = next; }
      return last;
    }));
    if (process.env.LOOK_OUT) await page.locator('canvas[aria-label^="Program frame"]').screenshot({ path: `${process.env.LOOK_OUT}/fx-${i}.png` });
  }
  const file = testInfo.outputPath("lab.mp4");
  await exportTo(page, file, 700_000);
  const rows = cases.map(([name], i) => {
    const out = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `select=eq(n\\,${frames[i]}),scale=160:90:flags=area:in_color_matrix=bt709,format=rgb24`, "-frames:v", "1", "-f", "rawvideo", "-"], { maxBuffer: 1 << 24 });
    expect(out.length, name).toBe(160 * 90 * 3);
    let sum = 0, plain = 0;
    for (let at = 0; at < out.length; at++) { sum += Math.abs(out[at] - shown[i][at]); plain += Math.abs(shown[i][at] - shown[8][at]); }
    return { name, apart: sum / out.length, acts: plain / out.length };
  });
  console.log(rows.map((row) => `[fx] ${row.name.padEnd(26)} preview against file: ${row.apart.toFixed(2)}, against the plain picture: ${row.acts.toFixed(2)}`).join("\n"));
  for (const row of rows) {
    expect.soft(row.apart, row.name).toBeLessThan(5);
    if (row.name !== "over before the picture") expect.soft(row.acts, `${row.name} is seen`).toBeGreaterThan(0.4);
  }
});
