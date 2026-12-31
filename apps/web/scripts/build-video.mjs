#!/usr/bin/env node
/**
 * Builds a video in the real app from a JSON file, without clicking, and exports it through the app's own Export button.
 *
 *   node scripts/build-video.mjs video.json out.mp4 [--frames dir] [--minutes 60]   # starts its own app server when needed
 *
 * Environment: TUTORCUT_URL (an app already running with VITE_OPENREEL_E2E=1), TUTORCUT_CHROME (browser to use).
 * The file format is in docs/build-video.md.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const [specPath, outPath, ...flags] = process.argv.slice(2);
if (!specPath || !outPath) { console.error("Usage: node scripts/build-video.mjs video.json out.mp4 [--frames dir] [--minutes 60]"); process.exit(2); }
const flag = (name) => (flags.includes(name) ? flags[flags.indexOf(name) + 1] : null);
const framesDir = flag("--frames"), limit = (Number(flag("--minutes")) || 60) * 60_000;
const spec = JSON.parse(readFileSync(specPath, "utf8"));
const fps = spec.fps ?? 30, width = spec.width ?? 1920, height = spec.height ?? 1080;
const folder = dirname(resolve(specPath));
const files = Object.fromEntries(Object.entries(spec.media ?? {}).map(([name, path]) => [name, isAbsolute(path) ? path : join(folder, path)]));
for (const [name, path] of Object.entries(files)) if (!existsSync(path)) { console.error(`media "${name}" not found: ${path}`); process.exit(2); }
// A clip with several media steps through them: one clip each, "every" frames long.
spec.clips = (spec.clips ?? []).flatMap(({ media, every, transition, ...clip }) => {
  if (clip.scene) return [{ ...clip, ...(media !== undefined ? { media } : {}), ...(every !== undefined ? { every } : {}), ...(transition ? { transition } : {}) }];
  if (!Array.isArray(media)) return [{ media, ...clip, ...(transition ? { transition } : {}) }];
  const step = every ?? (spec.unit === "seconds" ? 2 / fps : 2), count = Math.ceil(clip.for / step - 1e-6);
  return Array.from({ length: count }, (_, i) => ({ ...clip, media: media[i % media.length], at: clip.at + i * step, for: Math.min(step, clip.for - i * step), ...(i === 0 && transition ? { transition } : {}) }));
});
// A setting this script does not know would be ignored in silence, so it is reported.
const unknown = [], look = (what, value, known) => { for (const key of Object.keys(value ?? {})) if (!known.includes(key)) unknown.push(`${what}: "${key}" is not something this script knows`); };
const CLIP = ["at", "for", "from", "track", "transform", "blend", "effects", "keys", "transition"], SCENE = ["scene", "cast", "pictures", "words", "color", "seed", "every", "light", "blur", "shake", "letters", "lines", "pieces", "moment", "pointX", "pointY", "wash", "look", "detail", "opening", "camera", "tempo", "stage", "add"];
look("the file", spec, ["fps", "width", "height", "unit", "media", "tracks", "clips", "texts", "over", "sounds", "frames", "keepProject"]);
spec.clips.forEach((clip, i) => look(`clip ${i + 1}`, clip, clip.scene ? [...CLIP, ...SCENE] : [...CLIP, "media"]));
spec.texts?.forEach((text, i) => look(`text ${i + 1}`, text, ["text", "at", "for", "track", "style", "transform", "animation", "effects", "keys", "title3d"]));
spec.over?.forEach((over, i) => look(`over ${i + 1}`, over, ["at", "for", "track", "effects", "keys", "opacity", "blend"]));
spec.sounds?.forEach((sound, i) => look(`sound ${i + 1}`, sound, ["media", "at", "for", "from", "track", "volume"]));
const names = Object.values(files).map((path) => basename(path));
if (new Set(names).size !== names.length) { console.error("two media files share a file name; rename one"); process.exit(2); }

let server = null, url = process.env.TUTORCUT_URL;
if (!url) {
  const port = 5590, web = join(dirname(fileURLToPath(import.meta.url)), "..");
  url = `http://localhost:${port}/`;
  server = spawn(process.execPath, [join(web, "node_modules/vite/bin/vite.js"), "--port", String(port), "--strictPort"], { cwd: web, env: { ...process.env, VITE_OPENREEL_E2E: "1" }, stdio: "ignore" });
  for (let i = 0; ; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) break;
    if (server.exitCode !== null || i > 240) { console.error(`the app did not start on ${url}`); server.kill(); process.exit(1); }
    await new Promise((done) => setTimeout(done, 500));
  }
}

const sandboxed = existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined;
const executablePath = process.env.TUTORCUT_CHROME ?? sandboxed;
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : { channel: "chrome" }),
  args: process.platform === "linux"
    ? ["--no-sandbox", "--enable-unsafe-webgpu", "--use-angle=swiftshader", "--enable-features=Vulkan", "--use-vulkan=swiftshader", "--enable-unsafe-swiftshader", "--disable-accelerated-2d-canvas"]
    : ["--enable-unsafe-webgpu"],
});
let failed = false, stop = null;
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
  page.on("pageerror", (error) => console.warn("page error:", error.message.slice(0, 300)));
  await page.addInitScript(() => {
    localStorage.setItem("openreel-onboarding-complete", "true");
    localStorage.setItem("openreel-mograph-tour-complete", "true");
    localStorage.setItem("tutorcut-screen", "simple");
  });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click({ timeout: 90_000 });
  await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 90_000 });
  await page.evaluate((settings) => window.__openreelE2E.project.getState().updateSettings(settings), { width, height, frameRate: fps });
  if (names.length) {
    await page.locator('[data-tour="assets"] input[type="file"]').setInputFiles(Object.values(files));
    await page.waitForFunction((count) => window.__openreelE2E.project.getState().project.mediaLibrary.items.filter((i) => i.metadata && !i.isPending).length === count, names.length, { timeout: 300_000 });
  }

  // From here on the page holds the whole project: if it loads again (its code changed, it ran out of memory), the project is gone and waiting is pointless.
  const lost = new Promise((_, no) => {
    stop = setTimeout(() => no(new Error(`not finished after ${limit / 60_000} minutes; give it more with --minutes`)), limit);
    page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) no(new Error("the app was loaded again in the middle and lost the project; do not change its files while this runs")); });
    page.on("crash", () => no(new Error("the browser page crashed")));
  });
  lost.catch(() => undefined);
  const made = await Promise.race([lost, page.evaluate(async ({ spec, fps, fileNames }) => {
    const state = () => window.__openreelE2E.project.getState();
    const seconds = (value) => (spec.unit === "seconds" ? value : value / fps);
    const problems = [];
    const check = (what, result) => { if (!result || result.success === false) problems.push(`${what}: ${result?.error?.message ?? "refused"}`); return result; };
    const tracks = {};
    const trackFor = async (name, type) => {
      if (tracks[name]) return tracks[name];
      const trackId = crypto.randomUUID();
      check(`track ${name}`, await state().addTrack(type, undefined, { name, trackId }));
      return (tracks[name] = trackId);
    };
    // The first track named is the bottom one, so tracks are made from the top down.
    const pictures = [...new Set((spec.clips ?? []).map((c) => c.track ?? "main"))];
    const texts = [...new Set((spec.texts ?? []).map((t) => t.track ?? "words"))];
    const overs = [...new Set((spec.over ?? []).map((o) => o.track ?? "over everything"))];
    const topFirst = [...(spec.tracks ?? [...pictures, ...texts])];
    for (const name of overs) if (!topFirst.includes(name)) topFirst.push(name);
    topFirst.reverse();
    for (const name of topFirst) await trackFor(name, texts.includes(name) ? "text" : "video");

    const effectsFor = async (id, effects = [], label) => {
      const ids = [];
      for (const { type, ...params } of effects) {
        const effect = await state().addVideoEffect(id, type, params);
        if (!effect) problems.push(`${label}: effect ${type} refused`);
        ids.push(effect?.id);
      }
      return ids;
    };
    // "effects[0].amount" is the amount of the clip's first effect.
    const keysFor = (keys = [], effectIds = []) => keys.map(({ at, property, value, easing = "linear" }) => ({
      id: crypto.randomUUID(), time: seconds(at), value, easing,
      property: property.replace(/^effects\[(\d+)\]\./, (_, n) => `fx:${effectIds[n]}:`),
    }));
    const last = {};
    for (const [index, clip] of (spec.clips ?? []).entries()) {
      const label = `clip ${index + 1} (${clip.scene ?? clip.media})`, mediaNamed = (name) => state().project.mediaLibrary.items.find((i) => i.name === fileNames[name]);
      const track = clip.track ?? "main", start = seconds(clip.at), duration = seconds(clip.for), inPoint = seconds(clip.from ?? 0);
      let clipId = crypto.randomUUID();
      if (clip.scene) {
        const { scene, cast = [], pictures = [], words, color, seed = index + 1, every, light, blur, shake, letters, lines, pieces, moment, pointX, pointY, wash, look, detail, opening, camera, tempo, stage, add } = clip;
        for (const name of [...cast, ...pictures]) if (!mediaNamed(name)) problems.push(`${label}: no such media "${name}"`);
        const ids = (list) => list.flatMap((name) => mediaNamed(name)?.id ?? []);
        // Things and lights written out by hand name their pictures like everything else in the file.
        const named = (list) => list?.map((one) => (one.assets ? { ...one, assets: one.assets.map((name) => mediaNamed(name)?.id ?? name) } : one));
        const parts = stage && { ...stage, ...(stage.items ? { items: named(stage.items) } : {}), ...(stage.lights ? { lights: named(stage.lights) } : {}) };
        const made = await window.__openreelE2E.scenes.add({ preset: scene, cast: ids(cast), pictures: ids(pictures), words, color, seed, every, light, blur, shake, letters, lines, pieces, moment, pointX, pointY, wash, look, detail, opening, camera, tempo, stage: parts, add: named(add), duration, startTime: start, trackId: tracks[track] });
        if (!made.ok) { problems.push(`${label}: ${made.message}`); continue; }
        clipId = made.clipId;
      } else {
        const item = mediaNamed(clip.media);
        if (!item) { problems.push(`${label}: no such media`); continue; }
        const result = check(label, await state().executeAction({ id: crypto.randomUUID(), timestamp: Date.now(), type: "clip/add", params: { trackId: tracks[track], mediaId: item.id, startTime: start, duration, inPoint, outPoint: inPoint + duration, clipId } }));
        if (result.success === false) continue;
      }
      if (clip.transform) check(`${label} transform`, await state().updateClipTransform(clipId, clip.transform));
      if (clip.blend) check(`${label} blend`, await state().updateClipBlendMode(clipId, clip.blend));
      const effectIds = await effectsFor(clipId, clip.effects, label);
      if (clip.keys && !state().updateClipKeyframes(clipId, keysFor(clip.keys, effectIds))) problems.push(`${label}: keys refused`);
      if (clip.transition) {
        const { type, for: length, ...params } = clip.transition;
        if (!last[track] || !(await state().addClipTransition({ id: crypto.randomUUID(), clipAId: last[track], clipBId: clipId, type, duration: seconds(length), params }))) problems.push(`${label}: transition ${type} refused`);
      }
      last[track] = clipId;
    }
    for (const [index, text] of (spec.texts ?? []).entries()) {
      const label = `text ${index + 1} (${text.text})`, clip = state().createTextClip(tracks[text.track ?? "words"], seconds(text.at), text.text, seconds(text.for), text.style);
      if (!clip) { problems.push(`${label}: refused`); continue; }
      if (text.transform) state().updateTextTransform(clip.id, text.transform);
      if (text.title3d) state().updateText3D(clip.id, { ...window.__openreelE2E.core.title3d.title3DSettings(clip, text.title3d.look, text.title3d.move), ...text.title3d });
      if (text.animation) {
        const { preset, in: inDuration = 0, out: outDuration = 0, unit, stagger, ...params } = text.animation;
        if (!state().updateTextAnimation(clip.id, { preset, params, inDuration: seconds(inDuration), outDuration: seconds(outDuration), ...(unit ? { unit } : {}), ...(stagger !== undefined ? { stagger: seconds(stagger) } : {}) })) problems.push(`${label}: animation refused`);
      }
      const effectIds = await effectsFor(clip.id, text.effects, label);
      if (text.keys) state().updateTextClipKeyframes(clip.id, keysFor(text.keys, effectIds));
    }
    // Effects on everything below: adjustment layers.
    if (spec.over?.length) {
      const layers = spec.over.map((over) => ({ ...over, effects: (over.effects ?? []).map((effect) => ({ id: crypto.randomUUID(), ...effect })) })).map((over, n) => ({
        keyframes: keysFor(over.keys, over.effects.map((effect) => effect.id)).filter((key) => key.property.startsWith("fx:") || !problems.push(`over ${n + 1}: only settings of its effects can have keys, not ${key.property}`)),
        id: crypto.randomUUID(), trackId: tracks[over.track ?? "over everything"], name: "Over everything", startTime: seconds(over.at), duration: seconds(over.for),
        effects: over.effects.map(({ id, type, ...params }) => ({ id, type, enabled: true, params: { ...window.__openreelE2E.core.proEffects.PRO_EFFECT_DEFAULTS[type], ...params } })),
        opacity: over.opacity ?? 1, blendMode: over.blend ?? "normal", enabled: true, affectedTracks: "all",
        transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1 },
      }));
      check("over", await state().executeAction({ id: crypto.randomUUID(), timestamp: Date.now(), type: "adjustment/setAll", params: { layers } }));
    }
    for (const [index, sound] of (spec.sounds ?? []).entries()) {
      const item = state().project.mediaLibrary.items.find((i) => i.name === fileNames[sound.media]);
      if (!item) { problems.push(`sound ${index + 1}: no such media`); continue; }
      const trackId = await trackFor(sound.track ?? "sound", "audio"), duration = seconds(sound.for), inPoint = seconds(sound.from ?? 0);
      check(`sound ${index + 1}`, await state().executeAction({ id: crypto.randomUUID(), timestamp: Date.now(), type: "clip/add", params: { trackId, mediaId: item.id, startTime: seconds(sound.at), duration, inPoint, outPoint: inPoint + duration, volume: sound.volume ?? 1, clipId: crypto.randomUUID() } }));
    }
    return { problems, duration: state().project.timeline.duration };
  }, { spec, fps, fileNames: Object.fromEntries(Object.entries(files).map(([name, path]) => [name, basename(path)])) })]);
  made.problems.unshift(...unknown);
  for (const problem of made.problems) console.error("NOT DONE:", problem);
  if (made.problems.length) failed = true;
  console.log(`built ${spec.clips?.length ?? 0} clips, ${spec.texts?.length ?? 0} texts, ${made.duration.toFixed(2)} s`);

  if (framesDir) {
    mkdirSync(framesDir, { recursive: true });
    for (const frame of spec.frames ?? []) {
      await page.evaluate((time) => window.__openreelE2E.timeline.getState().seekTo(time), (frame + 0.01) / fps);
      await page.waitForTimeout(900);
      await page.getByText("Updating preview").first().waitFor({ state: "hidden", timeout: 60_000 }).catch(() => undefined);
      await page.locator('canvas[aria-label^="Program frame"]').screenshot({ path: join(framesDir, `${String(frame).padStart(5, "0")}.png`) });
    }
  }
  await page.evaluate(() => window.__openreelE2E.timeline.getState().seekTo(0));
  await page.getByRole("button", { name: "Export", exact: true }).first().click();
  await page.waitForTimeout(1500);
  const download = page.waitForEvent("download", { timeout: limit });
  download.catch(() => undefined);
  await page.getByRole("button", { name: "Export Video" }).last().click();
  const file = await Promise.race([
    lost,
    download,
    page.locator('[role="alert"]').filter({ hasText: /export/i }).first().waitFor({ timeout: limit }).then(async () => { throw new Error(`export failed: ${await page.locator('[role="alert"]').first().innerText()}`); }),
  ]);
  await file.saveAs(resolve(outPath));
  if (spec.keepProject) writeFileSync(`${resolve(outPath)}.project.json`, JSON.stringify(await page.evaluate(() => window.__openreelE2E.project.getState().project), null, 1));
  console.log(`exported ${resolve(outPath)}`);
} catch (error) {
  failed = true;
  console.error(error.message ?? error);
} finally {
  clearTimeout(stop);
  await browser.close();
  server?.kill();
}
process.exit(failed ? 1 : 0);
