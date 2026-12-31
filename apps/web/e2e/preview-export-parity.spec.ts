import { expect, test, type Page } from "@playwright/test";
import { clipsOf, openEditor, readState, seek, settle, waitForPresentedPlayhead } from "./helpers";

/**
 * "What you see is what exports": every effect is put on a video clip and on a title, the Program monitor is read, and
 * the same instant is rendered by VideoEngine.renderFrame, which is what the exporter calls for each frame. Both are
 * reduced to the same small size and compared. Nothing is mocked.
 *
 * Swept in CHUNKS parallel tests so CI can spread it over machines.
 */
const PROGRAM = 'canvas[aria-label^="Program frame"]';
const CHUNKS = 4;
const TIME = 0.5;
/** Mean absolute 0-255 difference allowed. Resizing and colour rounding alone cost up to about 1.5. */
const LIMIT = 3;
/** Quick Changes shows whichever look its seed picks. At this moment that is a Melt with many hard color edges, and a clip scaled up threefold has them a hair apart in the smaller preview. At the same size they are equal. */
const LIMITS: Readonly<Record<string, number>> = { "hyper-quick": 6 };
/** These read a clock or a random source, so two renders of one instant are never pixel-equal. */
const RANDOM = new Set(["grain"]);
/** The classic effects with a value that clearly shows. Pro effects take theirs from their own parameter spec. */
const CLASSIC: Record<string, Record<string, unknown>> = {
  brightness: { value: 30 },
  contrast: { value: 1.5 },
  saturation: { value: 1.8 },
  hue: { rotation: 90 },
  grayscale: { amount: 1 },
  sepia: { amount: 1 },
  invert: { amount: 1 },
  blur: { radius: 12 },
  sharpen: { amount: 1 },
  vignette: { amount: 0.8, midpoint: 0.5, feather: 0.3 },
  grain: { amount: 0.4 },
  temperature: { value: 50 },
  tint: { value: 50 },
  glow: { radius: 20, intensity: 1 },
  shadow: { offsetX: 20, offsetY: 20, blur: 12, opacity: 0.8, color: "#ff0000" },
  "motion-blur": { angle: 30, distance: 40 },
  "radial-blur": { amount: 60, centerX: 50, centerY: 50 },
  "chromatic-aberration": { amount: 15 },
  // Clear of the flat greys in the test footage: a level sitting on one flips with a single step of rounding.
  threshold: { level: 40, mix: 100 },
};

interface Row {
  type: string;
  target: string;
  mad: number;
  acts: number;
}

async function compare(page: Page, key: string): Promise<{ mad: number; acts: number }> {
  await settle(page, 350);
  await waitForPresentedPlayhead(page);
  return page.evaluate(
    async ([sel, time, name]) => {
      const e = (window as any).__openreelE2E;
      const W = 320;
      const H = 180;
      const read = (source: CanvasImageSource): Uint8ClampedArray => {
        const g = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true })!;
        g.fillStyle = "#000";
        g.fillRect(0, 0, W, H);
        g.imageSmoothingQuality = "high";
        g.drawImage(source, 0, 0, W, H);
        return g.getImageData(0, 0, W, H).data;
      };
      const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
        let sum = 0;
        for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        return sum / ((a.length / 4) * 3);
      };
      const project = e.project.getState().getFullProject();
      const { width, height } = project.settings;
      const frame = await e.engine.getState().videoEngine.renderFrame(project, time as number, width, height);
      const exported = read(frame.image);
      const canvas = document.querySelector(sel as string) as HTMLCanvasElement;
      let mad = Infinity;
      // The monitor may still be presenting: take the settled reading.
      for (let i = 0; i < 12; i++) {
        const next = diff(read(canvas), exported);
        if (next >= mad - 0.01) break;
        mad = next;
        if (mad < 0.5) break;
        await new Promise((r) => setTimeout(r, 120));
      }
      const store = ((window as any).__parity ??= {}) as Record<string, Uint8ClampedArray>;
      if (name === "base") store.base = exported;

      return { mad, acts: store.base ? diff(exported, store.base) : 0 };
    },
    [PROGRAM, TIME, key] as const,
  );
}

test.describe.configure({ mode: "parallel" });

/**
 * "same size": the sequence matches the footage. "scaled": 640x360 footage in a 1920x1080 sequence, so an effect whose
 * radius is counted in the wrong pixels (source, sequence or monitor) shows up.
 */
for (const target of ["video", "title", "scaled video", "scaled title"] as const) {
  for (let chunk = 0; chunk < CHUNKS; chunk++) {
    test(`${target}: every effect looks the same in the preview and the export (part ${chunk + 1}/${CHUNKS})`, async ({ page }) => {
      test.setTimeout(420_000);
      await openEditor(page);
      let clipId = clipsOf(await readState(page), "Main")[0].id;
      if (target.startsWith("scaled"))
        await page.evaluate(async () => (window as any).__openreelE2E.project.getState().updateSettings({ width: 1920, height: 1080 }));
      if (target.endsWith("title")) {
        clipId = await page.evaluate(() => {
          const state = (window as any).__openreelE2E.project.getState();
          const titles = state.project.timeline.tracks.find((t: any) => t.name === "Titles");
          return state.createTextClip(titles.id, 0, "Big title", 4).id;
        });
      }
      await seek(page, TIME);
      const base = await compare(page, "base");
      const types = await page.evaluate(
        (classic) => [...classic, ...Object.keys((window as any).__openreelE2E.core.proEffects.PRO_EFFECT_SPECS)],
        Object.keys(CLASSIC),
      );
      const rows: Row[] = [];
      for (const [index, type] of [...new Set(types)].entries()) {
        if (index % CHUNKS !== chunk || RANDOM.has(type)) continue;
        const added = await page.evaluate(
          async ([id, fx, given]) => {
            const e = (window as any).__openreelE2E;
            const params = given ?? e.core.proEffects.proEffectActingParams(fx);
            const effect = await e.project.getState().addVideoEffect(id, fx, params);
            return effect?.id ?? null;
          },
          [clipId, type, CLASSIC[type] ?? null] as const,
        );
        if (!added) {
          rows.push({ type, target, mad: Infinity, acts: 0 });
          continue;
        }
        rows.push({ type, target, ...(await compare(page, type)) });
        await page.evaluate(async ([id, fx]) => (window as any).__openreelE2E.project.getState().removeVideoEffect(id, fx), [clipId, added] as const);
      }
      console.log(`base ${base.mad.toFixed(2)}\n${rows.map((r) => `${r.mad > (LIMITS[r.type] ?? LIMIT) ? "DIFF" : "ok  "} ${target} ${r.type.padEnd(28)} ${r.mad.toFixed(2)} (effect changes picture by ${r.acts.toFixed(2)})`).join("\n")}`);
      expect(base.mad, "with no effect").toBeLessThan(LIMIT);
      expect(rows.filter((r) => !(r.mad <= (LIMITS[r.type] ?? LIMIT))).map((r) => `${r.type} ${r.mad.toFixed(2)}`)).toEqual([]);
    });
  }
}

/** Drawn per pixel or per row of the frame (edges, dots, pencil hatching, grain, TV lines, row glitches, the bumps of a wall, thin wet streaks, bent lines three points apart at this size, the narrow bands Quick Changes picks at this moment), so their fine texture follows the export size. */
const FINE_TEXTURE = new Set(["noise", "halftone", "find-edges", "color-emboss", "vr-digital-glitch", "hyper-drift", "hyper-tv", "hyper-plaster", "hyper-pull", "hyper-quick", "look-film", "look-tv", "look-view", "look-drawn", "look-lines"]);
const FINE_TEXTURE_LIMIT = 12;

/** The same project exported larger or smaller than it was edited must look the same, only sharper or softer. */
for (const factor of [2, 0.5]) {
  for (let chunk = 0; chunk < 2; chunk++) {
    test(`export at ${factor}x the project size keeps the look of every effect (part ${chunk + 1}/2)`, async ({ page }) => {
      test.setTimeout(420_000);
      await openEditor(page);
      const clipId = clipsOf(await readState(page), "Main")[0].id;
      const rows = await page.evaluate(
        async ([id, classic, random, time, scale, part]) => {
          const e = (window as any).__openreelE2E;
          const { PRO_EFFECT_SPECS, proEffectActingParams } = e.core.proEffects;
          const types = [...new Set([...Object.keys(classic), ...Object.keys(PRO_EFFECT_SPECS)])]
            .filter((type, i) => i % 2 === part && !random.includes(type));
          const read = async (project: any, size: number): Promise<Uint8ClampedArray> => {
            const { width, height } = project.settings;
            const frame = await e.engine.getState().videoEngine.renderFrame(project, time, width * size, height * size);
            const g = new OffscreenCanvas(160, 90).getContext("2d", { willReadFrequently: true })!;
            g.fillRect(0, 0, 160, 90);
            g.imageSmoothingQuality = "high";
            g.drawImage(frame.image, 0, 0, 160, 90);
            return g.getImageData(0, 0, 160, 90).data;
          };
          const out: { type: string; mad: number }[] = [];
          for (const type of types) {
            const store = e.project.getState();
            const effect = await store.addVideoEffect(id, type, classic[type] ?? proEffectActingParams(type));
            const project = e.project.getState().getFullProject();
            const a = await read(project, 1);
            const b = await read(project, scale);
            let sum = 0;
            for (let i = 0; i < a.length; i++) if (i % 4 !== 3) sum += Math.abs(a[i] - b[i]);
            out.push({ type, mad: sum / ((a.length / 4) * 3) });
            await e.project.getState().removeVideoEffect(id, effect.id);
          }
          return out;
        },
        [clipId, CLASSIC as Record<string, any>, [...RANDOM], TIME, factor, chunk] as const,
      );
      const limit = (type: string) => (FINE_TEXTURE.has(type) ? FINE_TEXTURE_LIMIT : LIMIT);
      console.log(rows.map((r) => `${r.mad > limit(r.type) ? "DIFF" : "ok  "} ${factor}x ${r.type.padEnd(28)} ${r.mad.toFixed(2)}`).join("\n"));
      expect(rows.filter((r) => !(r.mad <= limit(r.type))).map((r) => `${r.type} ${r.mad.toFixed(2)}`)).toEqual([]);
    });
  }
}
