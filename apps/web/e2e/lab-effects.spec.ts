import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { openHookPage } from "./helpers";

/** Effects Lab: the card draws what the processor draws, and the engine finds the person and the other moments itself. */
/* eslint-disable @typescript-eslint/no-explicit-any */

for (const [W, H] of [[256, 144], [135, 240]]) test(`every lab effect draws the same picture on the graphics card and on the processor, ${W} by ${H}`, async ({ page }) => {
  test.setTimeout(180_000);
  await openHookPage(page);
  const rows = await page.evaluate(([W, H]) => {
    const { core } = (window as any).__openreelE2E, fx = core.proEffects, lab = core.labEffects;
    const scene = (at: number) => {
      const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
      const g = canvas.getContext("2d", { willReadFrequently: true })!, sky = g.createLinearGradient(0, 0, W, H);
      sky.addColorStop(0, "#123"); sky.addColorStop(0.5, "#c63"); sky.addColorStop(1, "#fec");
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      g.fillStyle = "#28c"; for (let i = 0; i < 8; i++) g.fillRect((i * W) / 8, 0, W / 40, H * 0.6);
      const person = (color: string, to: CanvasRenderingContext2D) => { to.fillStyle = color; to.beginPath(); to.ellipse(at * W, H * 0.4, W * 0.07, H * 0.14, 0, 0, 7); to.fill(); to.fillRect((at - 0.11) * W, H * 0.52, W * 0.22, H * 0.48); };
      person("#e9b", g);
      return { canvas, g, person };
    };
    const ats = [0.5, 0.44, 0.56, 0.38, 0.62, 0.32, 0.68, 0.5, 0.4], all = ats.map(scene), cols = 3, mw = 96, mh = Math.round((96 * H) / W), mt = 3 * H;
    const canvas = new OffscreenCanvas(cols * Math.max(W, mw), mt + 3 * mh), s = canvas.getContext("2d", { willReadFrequently: true })!;
    s.fillStyle = "#000"; s.fillRect(0, 0, canvas.width, canvas.height);
    all.slice(1).forEach((moment, i) => s.drawImage(moment.canvas, (i % cols) * W, Math.floor(i / cols) * H));
    all.forEach(({ person }, i) => { const m = document.createElement("canvas"); m.width = W; m.height = H; person("#fff", m.getContext("2d")!); s.drawImage(m, (i % cols) * mw, mt + Math.floor(i / cols) * mh, mw, mh); });
    const sheet = { canvas, pixels: s.getImageData(0, 0, canvas.width, canvas.height), uniforms: { cells: all.length, cols, cw: W, ch: H, mt, mw, mh, person: 1, filled: 0, al: 0.39, at: 0.26, ar: 0.61, ab: 1, bl: 0.33, bt: 0.26, br: 0.55, bb: 1 } };
    const src = all[0].g.getImageData(0, 0, W, H), renderer = new core.motionShaderRenderer.MotionShaderRenderer();
    const cases: [string, Record<string, unknown>][] = Object.entries(lab.LAB_LOOKS as Record<string, { params: Record<string, unknown> }[]>).flatMap(([type, looks]) => looks.map((look) => [type, look.params] as [string, Record<string, unknown>]));
    cases.push(["lab-time-cathedral", { room: "own", layout: "line" }], ["lab-liquid-portrait", { what: "bright", angle: 30 }], ["lab-liquid-portrait", { what: "spot" }], ["lab-perspective-theft", { what: "box" }], ["lab-time-slits", { where: "all", angle: 90, order: "middle" }],
      ["lab-wet-fresco", { under: "clear", spread: 50 }], ["lab-elastic-horizon", { what: "none", stretch: -80 }], ["lab-sound-fossils", { layout: "shell", peaks: "0.2:1;0.7:0.6;1.1:0.9" }]);
    return cases.map(([type, extra]) => {
      const k = Math.min(W, H) / 1080, params: Record<string, any> = { ...fx.PRO_EFFECT_DEFAULTS[type], ...extra, time: 1.6 };
      for (const spec of fx.PRO_EFFECT_SPECS[type].params) if (spec.unit === "px") params[spec.key] *= k;
      // Once with the gap filled from the picture, once from the sheet.
      const use = extra.shadow || extra.bounce ? { ...sheet, uniforms: { ...sheet.uniforms, filled: 1 } } : sheet, cpu = new Uint8ClampedArray(src.data);
      fx.applyProEffect(type, params, cpu, W, H, use);
      const drawn = renderer.render(core.proEffectShaders.PRO_EFFECT_SHADER_DEFS[type], { width: W, height: H, time: 0, params: fx.proEffectGpuUniforms(type, params, H, use), inputCanvas: all[0].canvas, extraCanvas: canvas, strict: true });
      if (!drawn) throw new Error(`${type} ${JSON.stringify(extra)} did not draw`);
      const o = new OffscreenCanvas(W, H).getContext("2d")!; o.drawImage(drawn, 0, 0);
      const gpu = o.getImageData(0, 0, W, H).data;
      let off = 0, sum = 0, changed = 0;
      for (let i = 0; i < W * H; i++) {
        let worst = 0, moved = 0;
        for (let k = 0; k < 4; k++) {
          const a = k < 3 ? (cpu[i * 4 + k] * cpu[i * 4 + 3]) / 255 : cpu[i * 4 + 3], b = k < 3 ? (gpu[i * 4 + k] * gpu[i * 4 + 3]) / 255 : gpu[i * 4 + 3];
          worst = Math.max(worst, Math.abs(a - b)); moved += Math.abs(gpu[i * 4 + k] - src.data[i * 4 + k]);
        }
        sum += worst; if (worst > 24) off++; if (moved > 6) changed++;
      }
      return { name: `${type} ${JSON.stringify(extra)}`, mean: sum / (W * H), off: off / (W * H), changed: changed / (W * H) };
    });
  }, [W, H]);
  // Hard edges may land one pixel apart, so a few points can differ completely; the picture as a whole may not.
  for (const row of rows) {
    expect.soft(row.mean, row.name).toBeLessThan(2.5);
    expect.soft(row.off, row.name).toBeLessThan(0.02);
    expect.soft(row.changed, row.name).toBeGreaterThan(0.01);
  }
});

test("on a real interview: strength 0 is the untouched frame, a second drawing is the same, and small and large pictures match", async ({ page }) => {
  test.setTimeout(420_000);
  await page.addInitScript(() => { localStorage.setItem("tutorcut-screen", "simple"); localStorage.setItem("openreel-onboarding-complete", "true"); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click();
  await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 60_000 });
  await page.locator('[data-tour="assets"] input[type="file"]').setInputFiles(fileURLToPath(new URL("./fixtures/real-interview.mp4", import.meta.url)));
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.filter((item: any) => item.metadata && !item.isPending).length === 1, undefined, { timeout: 60_000 });
  const rows = await page.evaluate(async () => {
    const hook = (window as any).__openreelE2E, store = hook.project, engine = hook.engine.getState().videoEngine, { mediaLibrary, timeline } = store.getState().project;
    await store.getState().addClip(timeline.tracks.find((track: any) => track.type === "video").id, mediaLibrary.items[0].id, 0);
    const base = store.getState().project, clipOf = (project: any) => project.timeline.tracks.flatMap((track: any) => track.clips)[0];
    const draw = async (effects: unknown[], w: number, h: number) => {
      const project = structuredClone({ ...base, mediaLibrary: { ...base.mediaLibrary, items: [] } });
      project.mediaLibrary = base.mediaLibrary;
      clipOf(project).effects = effects;
      const { image } = await engine.renderFrame(project, 1.4, w, h), g = new OffscreenCanvas(320, 180).getContext("2d")!;
      g.imageSmoothingQuality = "high"; g.drawImage(image, 0, 0, 320, 180); image.close();
      return g.getImageData(0, 0, 320, 180).data;
    };
    const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); return sum / a.length; };
    const plain = await draw([], 640, 360), out = [];
    for (const type of Object.keys(hook.core.labEffects.LAB_LOOKS)) {
      const effect = (amount: number) => [{ id: `t-${type}`, type, enabled: true, params: { ...hook.core.proEffects.PRO_EFFECT_DEFAULTS[type], amount } }];
      const off = await draw(effect(0), 640, 360), one = await draw(effect(100), 640, 360), two = await draw(effect(100), 640, 360), large = await draw(effect(100), 1280, 720);
      out.push({ type, off: apart(plain, off), on: apart(plain, one), again: apart(one, two), size: apart(one, large) });
    }
    return out;
  });
  for (const row of rows) {
    expect.soft(row.off, row.type).toBe(0);
    expect.soft(row.on, row.type).toBeGreaterThan(0.5);
    expect.soft(row.again, row.type).toBe(0);
    expect.soft(row.size, row.type).toBeLessThan(5);
  }
});
