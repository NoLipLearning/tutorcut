import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_FFMPEG } from "./env";
import { clickClip, importInput, openEditor, press, seek, settle, waitForPresentedPlayhead } from "./helpers";

/** The simple screen's sound tools, measured in the finished files: what each one does to the sound, in every format. */
const RATE = 48_000;
const dir = mkdtempSync(join(tmpdir(), "tutorcut-sound-"));

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("tutorcut-screen", "simple");
    // Test pages start with the original keys; these two are Camtasia's.
    localStorage.setItem("openreel_shortcuts", JSON.stringify({ "editing.silenceAudio": "shift+s", "editing.restoreAudio": "shift+r" }));
  });
});

function tone(name: string, hz: number, amplitude: number, seconds: number): string {
  const n = RATE * seconds;
  const wav = Buffer.alloc(44 + n * 2);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(amplitude * 32767 * Math.sin((2 * Math.PI * hz * i) / RATE)), 44 + i * 2);
  const path = join(dir, name);
  writeFileSync(path, wav);
  return path;
}

/** A 440 Hz "voice" at 2-6 s over a 1500 Hz "music" clip at 0-8 s; the footage on Main is muted. */
async function twoSounds(page: Page): Promise<{ voice: string; music: string }> {
  await openEditor(page);
  for (const path of [tone("voice.wav", 440, 0.25, 4), tone("music.wav", 1500, 0.25, 8)]) {
    await importInput(page).setInputFiles(path);
    await page.getByLabel(`Select media ${path.split("/").pop()}`).waitFor({ timeout: 30_000 });
  }
  return page.evaluate(async () => {
    const state = () => (window as any).__openreelE2E.project.getState();
    const track = (name: string) => state().project.timeline.tracks.find((t: any) => t.name === name);
    const media = (name: string) => state().project.mediaLibrary.items.find((m: any) => m.name === name).id;
    await state().muteTrack(track("Main").id, true);
    await state().addClip(track("Dialogue").id, media("voice.wav"), 2);
    await state().addClip(track("Music").id, media("music.wav"), 0);
    return { voice: track("Dialogue").clips[0].id, music: track("Music").clips[0].id };
  });
}

const openTools = (page: Page) => page.getByRole("button", { name: "Audio", exact: true }).first().click();
const tile = (page: Page, id: string) => page.locator(`[data-audio-tile="${id}"]`).click();

/** Saves the sound with the export window's own button. */
async function saveSound(page: Page, format: "MP3" | "M4A" | "WAV"): Promise<string> {
  await page.getByRole("button", { name: "Export", exact: true }).first().click();
  const button = page.getByRole("button", { name: `Export sound as ${format}` });
  await button.waitFor();
  const download = page.waitForEvent("download", { timeout: 120_000 });
  await button.click();
  const file = await download;
  expect(file.suggestedFilename().toLowerCase()).toMatch(new RegExp(`\\.${format.toLowerCase()}$`));
  const path = join(dir, `${format}-${Date.now()}.${format.toLowerCase()}`);
  await file.saveAs(path);
  await settle(page, 500);
  return path;
}

function decode(path: string): { codec: string; samples: Float32Array } {
  const run = spawnSync(E2E_FFMPEG, ["-nostdin", "-i", path, "-f", "f32le", "-ac", "1", "-ar", String(RATE), "pipe:1"], { maxBuffer: 256 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(String(run.stderr));
  const bytes = run.stdout;
  return {
    codec: /Audio: (\w+)/.exec(String(run.stderr))?.[1] ?? "",
    samples: new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)),
  };
}

/** Level in dB of one frequency between two times. */
function level(samples: Float32Array, hz: number, from: number, to: number): number {
  let re = 0, im = 0;
  const start = Math.round(from * RATE), end = Math.min(samples.length, Math.round(to * RATE));
  for (let i = start; i < end; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - start)) / (end - start));
    re += w * samples[i] * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += w * samples[i] * Math.sin((2 * Math.PI * hz * i) / RATE);
  }
  return 20 * Math.log10(Math.max(1e-6, (4 * Math.hypot(re, im)) / (end - start)));
}

test("pitch, lower other sound and the overall volume are in the MP3, M4A and WAV files, on time", async ({ page }) => {
  test.setTimeout(300_000);
  const { voice } = await twoSounds(page);
  const before = decode(await saveSound(page, "WAV")).samples;
  await clickClip(page, voice);
  await openTools(page);
  await tile(page, "pitch-up");
  await tile(page, "lower");
  const overall = page.getByTestId("overall-volume").getByRole("spinbutton");
  await overall.fill("50");
  await overall.press("Enter");
  await settle(page, 500);

  const high = 440 * 2 ** (4 / 12);
  for (const [format, codec] of [["WAV", "pcm_s24le"], ["MP3", "mp3"], ["M4A", "aac"]] as const) {
    const file = decode(await saveSound(page, format));
    expect(file.codec, format).toBe(codec);
    expect(Math.abs(file.samples.length / RATE - before.length / RATE), `${format} length`).toBeLessThan(0.06);
    const s = file.samples;
    // Half the overall volume is 6 dB; the voice moved from 440 Hz to four semitones above.
    expect(Math.abs(level(s, high, 3, 5) - (level(before, 440, 3, 5) - 6)), `${format} raised voice`).toBeLessThan(1);
    expect(level(s, 440, 3, 5), `${format} old pitch gone`).toBeLessThan(-50);
    expect(Math.abs(level(s, 1500, 0.3, 1.2) - (level(before, 1500, 0.3, 1.2) - 6)), `${format} music alone`).toBeLessThan(0.7);
    expect(Math.abs(level(s, 1500, 3, 5) - (level(before, 1500, 3, 5) - 20)), `${format} music under the voice`).toBeLessThan(1);
    // The voice starts within 15 ms of 2 s.
    expect(level(s, high, 1.93, 1.985), `${format} nothing early`).toBeLessThan(level(s, high, 3, 5) - 18);
    expect(level(s, high, 2.015, 2.07), `${format} nothing late`).toBeGreaterThan(level(s, high, 3, 5) - 4);
  }
});

test("Shift+S silences the marked section in the file and Shift+R brings it back", async ({ page }) => {
  test.setTimeout(240_000);
  const { music } = await twoSounds(page);
  const before = decode(await saveSound(page, "WAV")).samples;
  await page.evaluate(() => {
    const timeline = (window as any).__openreelE2E.timeline;
    timeline.setState({ loopStart: 3, loopEnd: 5 });
  });
  await clickClip(page, music);
  await press(page, "Shift+S");
  await settle(page, 400);
  const silent = decode(await saveSound(page, "WAV")).samples;
  expect(level(silent, 1500, 3.05, 4.95)).toBeLessThan(-80);
  expect(Math.abs(level(silent, 1500, 1, 2.9) - level(before, 1500, 1, 2.9))).toBeLessThan(0.2);
  expect(Math.abs(level(silent, 1500, 5.1, 7) - level(before, 1500, 5.1, 7))).toBeLessThan(0.2);
  expect(Math.abs(level(silent, 440, 3, 5) - level(before, 440, 3, 5)), "the voice is untouched").toBeLessThan(0.2);
  await clickClip(page, music);
  await press(page, "Shift+R");
  await settle(page, 400);
  const back = decode(await saveSound(page, "WAV")).samples;
  expect(back.every((v, i) => Math.abs(v - before[i]) < 2e-4)).toBe(true);
});

test("a sound picture looks the same on the monitor and in the export, and follows the sound", async ({ page }) => {
  test.setTimeout(240_000);
  const { voice } = await twoSounds(page);
  await openTools(page);
  for (const kind of ["bars", "wave", "circle"]) {
    await clickClip(page, voice);
    await tile(page, `visualizer-${kind}`);
    await settle(page, 1500);
    const seen: number[] = [];
    for (const time of [2.02, 4]) {
      await seek(page, time);
      await waitForPresentedPlayhead(page);
      await settle(page, 600);
      const [off, white] = await page.evaluate(async (at) => {
        const e = (window as any).__openreelE2E;
        const read = (source: CanvasImageSource) => {
          const g = new OffscreenCanvas(320, 180).getContext("2d", { willReadFrequently: true })!;
          g.imageSmoothingQuality = "high";
          g.drawImage(source, 0, 0, 320, 180);
          return g.getImageData(0, 0, 320, 180).data;
        };
        const project = e.project.getState().getFullProject();
        const { width, height } = project.settings;
        const out = read((await e.engine.getState().videoEngine.renderFrame(project, at, width, height)).image);
        const shown = read(document.querySelector('canvas[aria-label^="Program frame"]') as HTMLCanvasElement);
        let sum = 0, count = 0;
        for (let i = 0; i < out.length; i += 4) {
          sum += Math.abs(out[i] - shown[i]) + Math.abs(out[i + 1] - shown[i + 1]) + Math.abs(out[i + 2] - shown[i + 2]);
          if (Math.min(out[i], out[i + 1], out[i + 2]) > 235) count++;
        }
        return [sum / (out.length * 0.75), count];
      }, time);
      expect(off, `${kind} at ${time}s: monitor against export`).toBeLessThan(1.5);
      seen.push(white);
    }
    expect(Math.max(...seen), `${kind} is drawn`).toBeGreaterThan(20);
    await press(page, "Delete");
    await settle(page, 400);
  }
});

test("dropping an audio effect on a clip changes that clip", async ({ page }) => {
  const { music } = await twoSounds(page);
  await openTools(page);
  await page.locator('[data-audio-tile="fade-out"]').dragTo(page.locator(`[data-timeline-item-id="${music}"], [data-clip-id="${music}"]`).first());
  await expect.poll(() => page.evaluate((id) => (window as any).__openreelE2E.project.getState().project.timeline.tracks
    .flatMap((t: any) => t.clips).find((c: any) => c.id === id).fade?.fadeOut ?? 0, music)).toBeCloseTo(1, 2);
});

test("a voice memo (M4A) comes in, and its sound has no dip or tick where the export joins its pieces", async ({ page }) => {
  test.setTimeout(240_000);
  await openEditor(page);
  for (const rate of [48_000, 44_100]) {
    const memo = join(dir, `memo-${rate}.m4a`);
    const made = spawnSync(E2E_FFMPEG, ["-nostdin", "-y", "-f", "lavfi", "-i", `sine=f=300:r=${rate}:d=40`, "-af", "volume=2", "-ac", "2", "-c:a", "aac", "-b:a", "192k", memo]);
    expect(made.status, String(made.stderr)).toBe(0);
    await importInput(page).setInputFiles(memo);
    await page.getByLabel(`Select media memo-${rate}.m4a`).waitFor({ timeout: 30_000 });
    await page.evaluate(async (name) => {
      const state = () => (window as any).__openreelE2E.project.getState();
      const track = (label: string) => state().project.timeline.tracks.find((t: any) => t.name === label);
      if (!track("Main").muted) await state().muteTrack(track("Main").id, true);
      for (const clip of track("Dialogue").clips) await state().executeAction({ type: "clip/remove", params: { clipId: clip.id } });
      await state().addClip(track("Dialogue").id, state().project.mediaLibrary.items.find((m: any) => m.name === name).id, 0);
    }, `memo-${rate}.m4a`);
    const { samples } = decode(await saveSound(page, "WAV"));
    // Whatever is left after taking out a steady 300 Hz tone is a dip, a gap or a tick.
    const c = 2 * Math.cos((2 * Math.PI * 300) / RATE);
    let worst = 0, at = 0;
    for (let i = RATE / 2; i < 39 * RATE; i++) {
      const left = Math.abs(samples[i + 1] + samples[i - 1] - c * samples[i]);
      if (left > worst) { worst = left; at = i / RATE; }
    }
    expect(worst, `${rate} Hz: worst break, at ${at.toFixed(3)} s`).toBeLessThan(5e-4);
  }
});
