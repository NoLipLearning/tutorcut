import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { openHookPage } from "./helpers";

/** Hyperjumper Style: the card version of every effect draws what the reference version draws, and the button makes a whole edit. */

test("every Hyperjumper effect draws the same picture on the graphics card and on the processor", async ({ page }) => {
  test.setTimeout(300_000);
  await openHookPage(page);
  const rows = await page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { core } = (window as any).__openreelE2E, fx = core.proEffects, W = 256, H = 144;
    const card = document.createElement("canvas");
    card.width = W; card.height = H;
    const g = card.getContext("2d", { willReadFrequently: true })!, sky = g.createLinearGradient(0, 0, W, H);
    sky.addColorStop(0, "#123"); sky.addColorStop(0.5, "#c63"); sky.addColorStop(1, "#fec");
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.fillStyle = "#fff"; g.beginPath(); g.arc(W * 0.6, H * 0.45, H * 0.25, 0, 7); g.fill();
    g.fillStyle = "#0a5"; g.fillRect(W * 0.1, H * 0.3, W * 0.2, H * 0.6);
    const src = g.getImageData(0, 0, W, H), renderer = new core.motionShaderRenderer.MotionShaderRenderer();
    const cases: [string, Record<string, unknown>][] = [
      ...(fx.PRO_EFFECT_TYPES as string[]).filter((type) => /^(hyper|spot|depth|look)-/.test(type) && type !== "hyper-quick").map((type) => [type, {}] as [string, Record<string, unknown>]),
      ["hyper-pull", { focusSize: 34, centerX: 61, centerY: 43, rate: 0, seed: 37 }],
      ["hyper-one-color", { middle: 19 }], ["hyper-burn", { middle: 73 }],
      ["hyper-melt", { ink: 25 }], ["hyper-melt", { ink: 100, holes: 50, palette: "candy", shade: 60 }], ["hyper-stretch", { color: 100 }],
      ["hyper-stretch", { color: 100, shape: "rays", bend: 40 }], ["hyper-rays", { mode: "lines" }], ["hyper-blocks", { strips: 6, lines: 100, seed: 4 }],
      ["hyper-flicker", { pattern: "blink" }], ["hyper-light-burst", { amount: 90 }],
      ["hyper-stretch", { soft: 70 }], ["hyper-relief", { smooth: 30 }], ["hyper-rays", { mode: "lines", near: 100, length: 15 }], ["hyper-outline", { rings: 90 }], ["hyper-projector", { flicker: 100, rate: 0, warmth: 80 }],
      ["hyper-detail-light", { power: 3, rescue: 100 }], ["hyper-detail-light", { power: -2, vary: 100, rate: 8, glow: 200 }],
      ...["concrete", "brick", "canvas", "stone", "planks"].map((kind) => ["hyper-plaster", { kind, loss: 60, cracks: 60 }] as [string, Record<string, unknown>]),
      ["hyper-projector", { unstable: 100, missed: 50, rolling: 100, double: 60, jitter: 12 }], ["hyper-gem", { facets: 16, size: 120 }],
      ["hyper-flicker", { pattern: "burst", rate: 30, bright: 600, lines: 80 }], ["hyper-threads", { pattern: "grid", width: 12, wave: 0 }],
      // On a cut-out, light shows beside the picture too.
      ...["hyper-outline", "hyper-threads", "hyper-word-glow"].map((type) => [type, { cut: true, ...(type === "hyper-outline" ? { rings: 90 } : {}) }] as [string, Record<string, unknown>]),
      ["depth-portal", { world: "sea" }], ["depth-portal", { world: "space" }], ["depth-portal", { world: "below" }], ["depth-marble", { stone: "black", takes: 1 }], ["depth-zipper", { wave: 60, startX: 0, startY: 40, endX: 100, endY: 60, takes: 1.5 }],
      ["depth-sculptor", { style: "blocks", height: 40 }], ["depth-sculptor", { style: "rods", height: 60 }], ["depth-eclipse", { takes: 1.5 }], ["depth-eclipse", { reveal: true, takes: 1.2 }],
      ["spot-hide", { style: "pixels" }], ["spot-hide", { style: "solid" }], ["spot-hide", { shape: "box" }], ["spot-light", { shape: "box" }],
      ...core.lookEffects.LOOK_PRESETS.map((preset: { type: string; params: Record<string, unknown> }) => [preset.type, preset.params] as [string, Record<string, unknown>]),
      // Fitted to the light of a dark and of a pale clip.
      ...[...core.proEffects.PRO_EFFECT_TYPES as string[]].filter((type) => "fit" in fx.PRO_EFFECT_DEFAULTS[type]).flatMap((type) => ["0.00 0.10 0.35", "0.45 0.70 0.95"].map((clipLight) => [type, { clipLight }] as [string, Record<string, unknown>])),
      ["look-water", { kind: "pane" }], ["look-photo", { takes: 0, turn: 20, blur: 80 }], ["look-view", { kind: "heat", marks: "aim" }],
      // These move the picture, and light shows beside it: both on a cut-out too.
      ...["look-shake", "look-kaleido", "look-water", "look-glints", "look-glow"].map((type) => [type, { cut: true }] as [string, Record<string, unknown>]),
    ];
    const whole = card, cut = document.createElement("canvas");
    cut.width = W; cut.height = H;
    const c = cut.getContext("2d", { willReadFrequently: true })!;
    c.fillStyle = "#fff"; c.beginPath(); c.arc(W * 0.6, H * 0.45, H * 0.2, 0, 7); c.fill();
    c.fillStyle = "#0a5"; c.fillRect(W * 0.2, H * 0.3, W * 0.1, H * 0.4);
    return cases.map(([type, { cut: onCut, ...extra }]) => {
      const card = onCut ? cut : whole, src = card.getContext("2d")!.getImageData(0, 0, W, H);
      const params = { ...fx.PRO_EFFECT_DEFAULTS[type], ...extra, ...("time" in fx.PRO_EFFECT_DEFAULTS[type] ? { time: type === "look-flash" ? 0.1 : 0.73 } : {}) };
      const cpu = new Uint8ClampedArray(src.data);
      fx.applyProEffect(type, params, cpu, W, H);
      const drawn = renderer.render(core.proEffectShaders.PRO_EFFECT_SHADER_DEFS[type], { width: W, height: H, time: 0, params: fx.proEffectGpuUniforms(type, params, H), inputCanvas: card, strict: true });
      if (!drawn) throw new Error(`${type} ${JSON.stringify(extra)} did not draw`);
      const out = document.createElement("canvas"); out.width = W; out.height = H;
      const o = out.getContext("2d")!; o.drawImage(drawn, 0, 0);
      const gpu = o.getImageData(0, 0, W, H).data;
      let off = 0, sum = 0, changed = 0;
      for (let i = 0; i < W * H; i++) {
        let worst = 0;
        for (let k = 0; k < 4; k++) { const a = k < 3 ? (cpu[i * 4 + k] * cpu[i * 4 + 3]) / 255 : cpu[i * 4 + 3], b = k < 3 ? (gpu[i * 4 + k] * gpu[i * 4 + 3]) / 255 : gpu[i * 4 + 3]; worst = Math.max(worst, Math.abs(a - b)); }
        sum += worst; if (worst > 24) off++;
        if (Math.abs(gpu[i * 4] - src.data[i * 4]) + Math.abs(gpu[i * 4 + 1] - src.data[i * 4 + 1]) + Math.abs(gpu[i * 4 + 3] - src.data[i * 4 + 3]) > 6) changed++;
      }
      return { name: `${type} ${JSON.stringify(extra)}${onCut ? " on a cut-out" : ""}`, mean: sum / (W * H), off: off / (W * H), changed: changed / (W * H) };
    });
  });
  // Hard edges may land one pixel apart, so a few points can differ completely; the picture as a whole may not.
  for (const row of rows) {
    expect.soft(row.mean, row.name).toBeLessThan(2.5);
    expect.soft(row.off, row.name).toBeLessThan(0.015);
    expect.soft(row.changed, row.name).toBeGreaterThan(0.002);
  }
});

/** 24 seconds at 120 beats a minute, quiet for the first 8. */
function song(): Buffer {
  const rate = 22_050, count = rate * 24, out = Buffer.alloc(44 + count * 2);
  out.write("RIFF", 0); out.writeUInt32LE(36 + count * 2, 4); out.write("WAVEfmt ", 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    const t = i / rate, beat = t % 0.5, loud = t < 8 ? 0.15 : 0.8;
    out.writeInt16LE(Math.round(32_000 * loud * (Math.sin(2 * Math.PI * 55 * beat) * Math.exp(-beat * 14) + 0.12 * Math.sin(2 * Math.PI * 220 * t))), 44 + i * 2);
  }
  return out;
}

interface Edit { name: string; tracks: { name: string; clips: { shot: number | null; look: string }[] }[]; duration: number }
const edit = (page: Page) => page.evaluate((): Edit => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const project = (window as any).__openreelE2E.project.getState().project;
  return {
    name: project.sequences?.find((sequence: { id: string }) => sequence.id === project.activeSequenceId)?.name ?? "",
    duration: project.timeline.duration,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tracks: project.timeline.tracks.map((track: any) => ({ name: track.name, clips: track.clips.map((clip: any) => ({ shot: clip.metadata?.hyperShot ?? null, look: JSON.stringify([clip.mediaId, clip.startTime, clip.duration, clip.effects.map((e: any) => [e.type, e.params])]) })) })),
  };
});

test("the Auto-Edit button makes a whole video, shuffles around a locked shot, and undoes in one step", async ({ page }) => {
  test.setTimeout(420_000);
  await page.addInitScript(() => { localStorage.setItem("tutorcut-screen", "simple"); localStorage.setItem("openreel-onboarding-complete", "true"); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click();
  await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 60_000 });
  const pictures = await page.evaluate(() => ["#c33", "#3a6", "#36c"].map((color, i) => {
    const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
    canvas.width = 640; canvas.height = 360;
    g.fillStyle = "#eee"; g.fillRect(0, 0, 640, 360); g.fillStyle = color; g.fillRect(60 + i * 90, 40, 260, 260); g.fillStyle = "#222"; g.beginPath(); g.arc(420 - i * 60, 200, 90, 0, 7); g.fill();
    return canvas.toDataURL("image/png").split(",")[1];
  }));
  const input = page.locator('[data-tour="assets"] input[type="file"]');
  await input.setInputFiles(pictures.map((data, i) => ({ name: `photo-${i}.png`, mimeType: "image/png", buffer: Buffer.from(data, "base64") })));
  await input.setInputFiles({ name: "song.wav", mimeType: "audio/wav", buffer: song() });
  await input.setInputFiles(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "two-voices.mp4"));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.filter((item: any) => item.metadata && !item.isPending).length === 5, undefined, { timeout: 60_000 });
  const before = await edit(page);

  await page.getByRole("button", { name: "Effects", exact: true }).click();
  await page.getByRole("button", { name: "Hyperjumper Style", exact: true }).click();
  await page.getByRole("button", { name: "Hyperjumper Auto-Edit" }).click();
  await page.getByRole("combobox", { name: "Length" }).click();
  await page.getByRole("option", { name: "10 seconds" }).click();
  await page.getByRole("textbox", { name: /Words to show/ }).fill("one\ntwo");
  await page.getByRole("button", { name: "Make the edit" }).click();
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 300_000 });
  const made = await edit(page), shots = (value: Edit) => value.tracks.find((track) => track.name === "Hyperjumper pictures")!.clips;
  expect(made.name).toBe("Hyperjumper edit");
  expect(made.duration).toBeCloseTo(10, 0);
  expect(shots(made).length).toBeGreaterThan(12);
  expect(made.tracks.find((track) => track.name === "Hyperjumper music")!.clips.length).toBeGreaterThan(0);

  // Three pictures are enough for 3D scenes; each of them is drawn, and the clip shows a scene of its own.
  const scenes = await page.evaluate(async () => {
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const hook = (window as any).__openreelE2E, project = hook.project.getState().getFullProject(), track = project.timeline.tracks.find((one: any) => one.name === "Hyperjumper pictures"), out: { preset: string; spread: number }[] = [];
    for (const clip of track.clips) {
      const scene = project.sequences.find((one: any) => one.id === clip.metadata.compoundClipId)?.compositionId;
      if (!scene) continue;
      const { image } = await hook.engine.getState().videoEngine.renderFrame(project, Math.floor((clip.startTime + clip.duration * 0.4) * 30) / 30 + 0.001, 160, 90), g = new OffscreenCanvas(160, 90).getContext("2d")!;
      g.drawImage(image, 0, 0); image.close();
      const { data } = g.getImageData(0, 0, 160, 90);
      let low = 255, high = 0;
      for (let i = 0; i < data.length; i += 4) { low = Math.min(low, data[i + 1]); high = Math.max(high, data[i + 1]); }
      out.push({ preset: project.motionCompositions.find((one: any) => one.id === scene).layers[0].stage.preset, spread: high - low });
    }
    return out;
    /* eslint-enable @typescript-eslint/no-explicit-any */
  });
  expect(scenes.length).toBeGreaterThan(0);
  for (const scene of scenes) expect(scene.spread, scene.preset).toBeGreaterThan(40);

  const first = (value: Edit) => shots(value).filter((clip) => clip.shot === 0).map((clip) => clip.look), rest = (value: Edit) => shots(value).filter((clip) => clip.shot !== 0).map((clip) => clip.look).join();
  await page.getByRole("button", { name: "Lock this shot" }).click();
  await expect(page.getByRole("button", { name: "Unlock shot" })).toBeVisible();
  await page.getByRole("button", { name: "Shuffle all" }).click();
  await expect.poll(async () => rest(await edit(page)) !== rest(made), { timeout: 120_000 }).toBe(true);
  expect(first(await edit(page))).toEqual(first(made));

  // Shuffle, lock and the edit itself: three steps back is the project as it was.
  const undo = page.locator(".simple-timeline-toolbar").getByRole("button", { name: "Undo" });
  await expect(undo).toBeEnabled({ timeout: 60_000 });
  await undo.click();
  await expect.poll(async () => rest(await edit(page))).toBe(rest(made));
  await undo.click();
  await undo.click();
  await expect.poll(() => edit(page)).toEqual(before);
});

test("quick pictures, sound looks, word looks and Quick Changes, each one undo step", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 950 });
  await page.addInitScript(() => { localStorage.setItem("tutorcut-screen", "simple"); localStorage.setItem("openreel-onboarding-complete", "true"); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click();
  await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 60_000 });
  const picture = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180; const g = canvas.getContext("2d")!; g.fillStyle = "#c33"; g.fillRect(0, 0, 320, 180); return canvas.toDataURL("image/png").split(",")[1]; });
  const input = page.locator('[data-tour="assets"] input[type="file"]');
  await input.setInputFiles(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "two-voices.mp4"));
  await input.setInputFiles([1, 2, 3].map((n) => ({ name: `flick-${n}.png`, mimeType: "image/png", buffer: Buffer.from(picture, "base64") })));
  /* eslint-disable @typescript-eslint/no-explicit-any */
  await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.filter((item: any) => item.metadata && !item.isPending).length === 4, undefined, { timeout: 60_000 });
  const clip = await page.evaluate(async () => {
    const store = (window as any).__openreelE2E.project, { mediaLibrary, timeline } = store.getState().project;
    await store.getState().addClip(timeline.tracks.find((track: any) => track.type === "video").id, mediaLibrary.items.find((item: any) => item.type === "video").id, 0);
    return store.getState().project.timeline.tracks.flatMap((track: any) => track.clips)[0].id as string;
  });
  const now = () => page.evaluate((id) => {
    const { project } = (window as any).__openreelE2E.project.getState(), clips = project.timeline.tracks.flatMap((track: any) => track.clips), video = clips.find((item: any) => item.id === id);
    return { others: clips.filter((item: any) => item.id !== id).map((item: any) => Math.round(item.duration * project.settings.frameRate)), speed: video.speed ?? 1, sound: video.audioEffects.map((effect: any) => effect.type), titles: (project.textClips ?? []).map((text: any) => text.animation?.preset) };
  }, clip);
  const start = await now(), undo = page.locator(".simple-timeline-toolbar").getByRole("button", { name: "Undo" });

  const tile = (n: number) => page.locator('[data-tour="assets"]').getByRole("img", { name: `flick-${n}.png` });
  await tile(1).click();
  await tile(2).click({ modifiers: ["Control"] });
  await tile(3).click({ modifiers: ["Control"] });
  await tile(3).click({ button: "right" });
  await page.getByTestId("flick-through").click({ timeout: 10_000 });
  await page.getByRole("menuitem", { name: "A new one every 3 frames" }).click();
  await expect.poll(async () => (await now()).others).toEqual([3, 3, 3]);
  await undo.click();
  await expect.poll(now).toEqual(start);

  await page.locator(`[data-timeline-item-id="${clip}"]`).click();
  await page.getByRole("tab", { name: "Audio" }).click();
  await page.getByRole("button", { name: "Slowed" }).click();
  await expect.poll(now).toMatchObject({ speed: 0.88, sound: ["reverb"] });
  await page.getByRole("button", { name: "Blown Out" }).click();
  await expect.poll(now).toMatchObject({ speed: 1, sound: ["eq", "gain", "brickwallLimiter"] });
  await undo.click();
  await undo.click();
  await expect.poll(now).toEqual(start);

  await page.getByRole("button", { name: "Callouts", exact: true }).click();
  await page.getByRole("button", { name: "Type Streak" }).click();
  await expect.poll(async () => (await now()).titles).toEqual(["type-streak"]);
  await undo.click();
  await expect.poll(now).toEqual(start);

  // The burst changes the picture and the rest leaves it alone.
  const changed = await page.evaluate(async (id) => {
    const hook = (window as any).__openreelE2E, store = hook.project, engine = hook.engine.getState().videoEngine;
    const draw = async (time: number) => {
      const { image } = await engine.renderFrame(store.getState().project, time, 320, 180), g = new OffscreenCanvas(320, 180).getContext("2d")!;
      g.drawImage(image, 0, 0); image.close();
      return g.getImageData(0, 0, 320, 180).data;
    };
    const times = [0.02, 0.12, 0.22, 0.42, 1.2, 1.8], plain = [];
    for (const time of times) plain.push(await draw(time));
    await store.getState().addVideoEffect(id, "hyper-quick", { seed: 3 });
    const out: number[] = [];
    for (const [i, time] of times.entries()) { const after = await draw(time); let sum = 0; for (let k = 0; k < after.length; k++) sum += Math.abs(after[k] - plain[i][k]); out.push(sum / after.length); }
    return out;
  }, clip);
  /* eslint-enable @typescript-eslint/no-explicit-any */
  expect(Math.max(...changed.slice(0, 4))).toBeGreaterThan(5);
  expect(Math.max(...changed.slice(4))).toBeLessThan(0.5);
});
