import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { boxOf, clipLocator, clipsOf, importInput, openEditor, press, readState, seek, settle, undo, waitForPresentedPlayhead } from "./helpers";
import { FIXTURE_PATH } from "./global-setup";
import { exportTo } from "./motion-track-flow";

/** The everyday timeline: Camtasia's drags and switches on the simple screen, and what they do to the picture and sound. */
const PROGRAM = 'canvas[aria-label^="Program frame"]';
const FPS = 30;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tutorcut-screen", "simple"));
});

/** Main: the 6 second fixture cut into 0-1 s and 3-5 s of its footage, one after the other. */
async function twoClips(page: Page): Promise<[string, string]> {
  await openEditor(page);
  return page.evaluate(async () => {
    const store = (window as any).__openreelE2E.project;
    const main = () => store.getState().project.timeline.tracks.find((t: any) => t.name === "Main");
    const [first] = main().clips;
    await store.getState().executeAction({ type: "clip/remove", params: { clipId: first.id } });
    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    for (const [i, start, from, to] of [[0, 0, 0, 1], [1, 1, 3, 5]] as const)
      await store.getState().executeAction({
        type: "clip/add",
        params: { trackId: main().id, mediaId: first.mediaId, startTime: start, clipId: ids[i], duration: to - from, inPoint: from, outPoint: to },
      });
    return ids as [string, string];
  });
}

async function dragEdge(page: Page, clipId: string, edge: "left" | "right", dx: number, key?: "Alt" | "Shift"): Promise<void> {
  const handle = await clipLocator(page, clipId).locator(`[data-timeline-trim="${edge}"]`).boundingBox();
  if (!handle) throw new Error("no trim handle");
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
  if (key) await page.keyboard.down(key);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
  await settle(page, 300);
}

const main = async (page: Page) => clipsOf(await readState(page), "Main");
const holdOf = (page: Page, id: string) =>
  page.evaluate((clipId) => {
    const tracks = (window as any).__openreelE2E.project.getState().project.timeline.tracks;
    return tracks.flatMap((t: any) => t.clips).find((c: any) => c.id === clipId).holdTail ?? 0;
  }, id);

/** The picture the exporter would write at `time`, and how far the monitor is from it. */
async function pictures(page: Page, times: number[]): Promise<{ frames: number[][]; monitor: number[] }> {
  const frames: number[][] = [];
  const monitor: number[] = [];
  for (const time of times) {
    await seek(page, time);
    await settle(page, 300);
    await waitForPresentedPlayhead(page);
    const [frame, off] = await page.evaluate(
      async ([sel, at]) => {
        const e = (window as any).__openreelE2E;
        const read = (source: CanvasImageSource) => {
          const g = new OffscreenCanvas(160, 90).getContext("2d", { willReadFrequently: true })!;
          g.imageSmoothingQuality = "high";
          g.drawImage(source, 0, 0, 160, 90);
          return [...g.getImageData(0, 0, 160, 90).data];
        };
        const project = e.project.getState().getFullProject();
        const { width, height } = project.settings;
        const out = read((await e.engine.getState().videoEngine.renderFrame(project, at, width, height)).image);
        const shown = read(document.querySelector(sel as string) as HTMLCanvasElement);
        return [out, out.reduce((sum, v, i) => sum + Math.abs(v - shown[i]), 0) / out.length] as [number[], number];
      },
      [PROGRAM, time] as const,
    );
    frames.push(frame);
    monitor.push(off);
  }
  return { frames, monitor };
}
const apart = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;

test("a held last frame stays still and silent in the preview and in the exported file", async ({ page }, info) => {
  test.setTimeout(300_000);
  const [first, second] = await twoClips(page);
  // Extend Frame from the menu: the frame under the playhead is held, and what follows makes room.
  await seek(page, 1 - 1 / FPS + 0.001);
  await clipLocator(page, first).click({ button: "right" });
  await seek(page, 1 - 1 / FPS + 0.001);
  await page.getByRole("menuitem", { name: /Extend Frame/ }).click();
  await settle(page, 400);
  const hold = await holdOf(page, first);
  expect(hold).toBeGreaterThan(0.5);
  const clips = await main(page);
  expect(clips.find((c) => c.id === second)!.start).toBeCloseTo(1 + hold, 3);

  const last = 1 - 0.5 / FPS;
  const { frames, monitor } = await pictures(page, [0.5, last, 1 + hold * 0.3, 1 + hold - 0.5 / FPS, 1 + hold + 0.5]);
  expect(Math.max(...monitor), "monitor against export").toBeLessThan(3);
  expect(apart(frames[0], frames[1]), "the footage does move").toBeGreaterThan(1);
  expect(apart(frames[1], frames[2]), "held frame").toBeLessThan(0.5);
  expect(apart(frames[1], frames[3]), "held to the very end").toBeLessThan(0.5);
  expect(apart(frames[3], frames[4]), "then the next clip").toBeGreaterThan(5);

  const file = info.outputPath("held.mp4");
  await exportTo(page, file);
  const grab = (t: number) => [...execFileSync("ffmpeg", ["-v", "error", "-i", file, "-ss", String(t), "-frames:v", "1", "-vf", "scale=160:90", "-pix_fmt", "rgba", "-f", "rawvideo", "-"], { maxBuffer: 1e8 })];
  const written = [last - 0.002, 1 + hold * 0.3, 1 + hold - 1.5 / FPS].map(grab);
  expect(apart(written[0], written[1]), "file: held").toBeLessThan(2);
  expect(apart(written[0], written[2]), "file: held to the end").toBeLessThan(2);
  expect(apart(frames[1], written[1]), "file against preview").toBeLessThan(6);
  const level = (from: number, to: number) => {
    const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-ss", String(from), "-t", String(to - from), "-ac", "1", "-f", "f32le", "-"], { maxBuffer: 1e8 });
    const s = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~3)));
    return Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);
  };
  expect(level(0.2, 0.8)).toBeGreaterThan(0.02);
  expect(level(1.15, 1 + hold - 0.15), "the held part is silent").toBeLessThan(0.001);
  expect(level(1 + hold + 0.2, 1 + hold + 0.8)).toBeGreaterThan(0.02);
});

test("a held last frame stands still during playback", async ({ page }) => {
  const [first] = await twoClips(page);
  await page.evaluate(async (id) => {
    const store = (window as any).__openreelE2E.project.getState();
    // Hold frame 29 (footage 0.97 s) for two seconds and push the second clip along.
    const track = store.project.timeline.tracks.find((t: any) => t.name === "Main");
    for (const clip of track.clips.filter((c: any) => c.id !== id)) await store.executeAction({ type: "clip/move", params: { clipId: clip.id, startTime: 3 } });
  }, first);
  await dragEdge(page, first, "right", 400, "Alt");
  expect(await holdOf(page, first)).toBeGreaterThan(1.5);
  const { frames } = await pictures(page, [2]);
  await seek(page, 0.6);
  await settle(page, 500);
  await page.evaluate(() => (window as any).__openreelE2E.timeline.getState().play());
  const seen = await page.evaluate(async (sel) => {
    const timeline = (window as any).__openreelE2E.timeline;
    const out: { at: number; frame: number[] }[] = [];
    const until = performance.now() + 20_000;
    while (timeline.getState().playheadPosition < 2.7 && performance.now() < until) {
      await new Promise((r) => requestAnimationFrame(r));
      const at = timeline.getState().playheadPosition;
      if (at < 1.2 || (out.length && at - out[out.length - 1].at < 0.15)) continue;
      const g = new OffscreenCanvas(160, 90).getContext("2d", { willReadFrequently: true })!;
      g.imageSmoothingQuality = "high";
      g.drawImage(document.querySelector(sel) as HTMLCanvasElement, 0, 0, 160, 90);
      out.push({ at, frame: [...g.getImageData(0, 0, 160, 90).data] });
    }
    timeline.getState().pause();
    return out;
  }, 'canvas[aria-label^="Program"]');
  const off = seen.map((s) => [Number(s.at.toFixed(2)), Number(apart(s.frame, frames[0]).toFixed(2))]);
  console.log(`[held playback] ${JSON.stringify(off)}`);
  expect(seen.length).toBeGreaterThan(3);
  for (const [at, diff] of off) expect(diff, `at ${at}`).toBeLessThan(3);
});

test("Alt-drag holds the last frame, Shift-drag closes the gap even with sound below", async ({ page }) => {
  const [first, second] = await twoClips(page);
  await dragEdge(page, second, "right", 60, "Alt");
  expect(await holdOf(page, second)).toBeGreaterThan(0.2);
  expect((await main(page))[1].outPoint).toBeCloseTo(5, 3);

  await page.evaluate(() => {
    const store = (window as any).__openreelE2E.project.getState();
    const clip = store.project.timeline.tracks.find((t: any) => t.name === "Main").clips[0];
    const music = store.project.timeline.tracks.find((t: any) => t.name === "Music");
    return store.executeAction({ type: "clip/add", params: { trackId: music.id, mediaId: clip.mediaId, startTime: 0.5, clipId: crypto.randomUUID(), duration: 3, inPoint: 2, outPoint: 5 } });
  });
  const before = await readState(page);
  await dragEdge(page, first, "right", -20, "Shift");
  const [a, b] = await main(page);
  expect(a.duration).toBeLessThan(1);
  expect(b.start).toBeCloseTo(a.duration, 3);
  expect(clipsOf(await readState(page), "Music")).toEqual(clipsOf(before, "Music"));
  await undo(page);
  expect((await readState(page)).tracks).toEqual(before.tracks);
});

test("a magnetic track closes gaps and lets clips swap places, one undo each", async ({ page }) => {
  const [first, second] = await twoClips(page);
  await page.getByRole("button", { name: "Magnet Main" }).click();
  const before = await main(page);
  await dragEdge(page, first, "right", -20);
  let clips = await main(page);
  expect(clips[0].duration).toBeLessThan(1);
  expect(clips[1].start).toBeCloseTo(clips[0].duration, 3);
  await undo(page);
  await expect.poll(() => main(page)).toEqual(before);

  const [a, b] = [await boxOf(page, first), await boxOf(page, second)];
  const body = (await clipLocator(page, second).boundingBox())!;
  const y = body.y + body.height / 2;
  await page.mouse.move(b.left + 30, y);
  await page.mouse.down();
  await page.mouse.move(a.left + 32, y, { steps: 12 });
  await page.mouse.up();
  await settle(page, 700);
  clips = await main(page);
  expect(clips.find((c) => c.id === second)!.start).toBeCloseTo(0, 3);
  expect(clips.find((c) => c.id === first)!.start).toBeCloseTo(2, 3);
  await undo(page);
  await expect.poll(() => main(page)).toEqual(before);
});

test("dropping media on a clip offers to replace it", async ({ page }) => {
  const [first] = await twoClips(page);
  await importInput(page).setInputFiles({ name: "other.mp4", mimeType: "video/mp4", buffer: (await import("node:fs")).readFileSync(FIXTURE_PATH) });
  const other = await page.waitForFunction(() => (window as any).__openreelE2E.project.getState().project.mediaLibrary.items.find((m: any) => m.name === "other.mp4" && m.metadata?.duration > 0)?.id, undefined, { timeout: 60_000 });
  const mediaId = (await other.jsonValue()) as string;
  await page.evaluate(
    ([clipId, id]) => {
      const el = document.querySelector(`[data-timeline-item-id="${clipId}"]`)!;
      const box = el.getBoundingClientRect();
      const dataTransfer = new DataTransfer();
      dataTransfer.setData("application/json", JSON.stringify({ mediaId: id }));
      el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer, clientX: box.x + 10, clientY: box.y + 20 }));
    },
    [first, mediaId] as const,
  );
  const before = await main(page);
  await page.getByRole("menuitem", { name: "Replace this clip" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__openreelE2E.project.getState().project.timeline.tracks.find((t: any) => t.name === "Main").clips.map((c: any) => c.mediaId)))
    .toContain(mediaId);
  const shape = (clips: typeof before) => clips.map((c) => [c.start, c.duration]).sort();
  expect(shape(await main(page))).toEqual(shape(before));
});

test("a project with 500 clips scrolls, zooms and drags smoothly", async ({ page }) => {
  test.setTimeout(240_000);
  await openEditor(page);
  const fill = (perTrack: number) => page.evaluate((count) => {
    const e = (window as any).__openreelE2E;
    const project = e.project.getState().project;
    const clip = project.timeline.tracks.find((t: any) => t.name === "Main").clips[0];
    const wanted = new Set(["B-roll", "Main", "Dialogue", "Music"]);
    const tracks = project.timeline.tracks.map((track: any) =>
      wanted.has(track.name)
        ? { ...track, clips: Array.from({ length: count }, (_, i) => ({ ...clip, id: `${track.id}-${i}`, trackId: track.id, startTime: i * 2, duration: 2, inPoint: i % 4, outPoint: (i % 4) + 2, metadata: undefined, groupId: undefined })) }
        : track,
    );
    e.project.setState({ project: { ...project, timeline: { ...project.timeline, tracks, duration: count * 2 } } });
  }, perTrack);

  /** Work the main thread does per drawn frame while `act` runs, in ms. */
  const measure = async (perTrack: number, name: string, act: () => Promise<void>) => {
    await page.evaluate(() => {
      const w = window as any;
      w.__gaps = [];
      let last = performance.now();
      const tick = (now: number) => {
        w.__gaps.push(now - last);
        last = now;
        w.__raf = requestAnimationFrame(tick);
      };
      w.__raf = requestAnimationFrame(tick);
    });
    await act();
    const gaps: number[] = await page.evaluate(() => {
      cancelAnimationFrame((window as any).__raf);
      return (window as any).__gaps.slice(1);
    });
    gaps.sort((a, b) => a - b);
    const at = (q: number) => gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))];
    console.log(`[${perTrack * 4} clips] ${name}: ${gaps.length} frames, median ${at(0.5).toFixed(1)} ms, p95 ${at(0.95).toFixed(1)} ms, worst ${at(1).toFixed(1)} ms`);
    return { median: at(0.5), p95: at(0.95) };
  };
  const run = async (perTrack: number) => {
    await fill(perTrack);
    await settle(page, 1500);
    expect((await readState(page)).tracks.reduce((n, t) => n + t.clips.length, 0)).toBeGreaterThanOrEqual(perTrack * 4);
    const lane = (await page.locator("[data-timeline-item-id]").first().boundingBox())!;
    await page.mouse.move(lane.x + 60, lane.y + lane.height / 2);
    const scroll = await measure(perTrack, "scroll", async () => {
      for (let i = 0; i < 40; i++) {
        await page.mouse.wheel(i < 20 ? 160 : -160, 0);
        await page.waitForTimeout(16);
      }
    });
    const zoom = await measure(perTrack, "zoom", async () => {
      for (let i = 0; i < 30; i++) {
        await page.keyboard.down("Control");
        await page.mouse.wheel(0, i < 15 ? -60 : 60);
        await page.keyboard.up("Control");
        await page.waitForTimeout(16);
      }
    });
    const grabbed = (await page.locator("[data-timeline-item-id]").nth(1).boundingBox())!;
    await page.mouse.move(grabbed.x + grabbed.width / 2, grabbed.y + grabbed.height / 2);
    const drag = await measure(perTrack, "drag", async () => {
      await page.mouse.down();
      for (let i = 0; i < 40; i++) {
        await page.mouse.move(grabbed.x + grabbed.width / 2 + i * 4, grabbed.y + grabbed.height / 2);
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
    });
    return [scroll, zoom, drag];
  };
  await run(5);
  // Measured in the built app on a software renderer: median one 60 Hz frame, p95 50 ms. The dev server CI runs is
  // two to three times slower, so the limits only catch a real slowdown.
  for (const { median, p95 } of await run(125)) {
    expect(median).toBeLessThan(45);
    expect(p95).toBeLessThan(250);
  }
});

test("markers become the chapters of the exported video", async ({ page }, info) => {
  test.setTimeout(240_000);
  await twoClips(page);
  for (const time of [0, 1.5]) {
    await seek(page, time);
    await press(page, "m");
    await settle(page, 300);
  }
  const file = info.outputPath("chapters.mp4");
  await exportTo(page, file);
  const { chapters } = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_chapters", "-of", "json", file]).toString());
  expect(chapters.map((c: any) => [Number(c.start_time), c.tags.title])).toEqual([[0, "Marker 1"], [1.5, "Marker 2"]]);
});

test("a group is one item, opens in its own tab, looks the same, and comes apart again", async ({ page }) => {
  const [first, second] = await twoClips(page);
  const before = await main(page);
  const plain = await pictures(page, [0.5, 1.5]);
  await clipLocator(page, first).click();
  await clipLocator(page, second).click({ modifiers: ["Control"] });
  await clipLocator(page, second).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Group/ }).click();
  await expect.poll(async () => (await main(page)).length).toBe(1);
  const [group] = await main(page);
  expect(group.duration).toBeCloseTo(3, 3);
  const grouped = await pictures(page, [0.5, 1.5]);
  grouped.frames.forEach((frame, i) => expect(apart(frame, plain.frames[i])).toBeLessThan(1.5));
  expect(Math.max(...grouped.monitor)).toBeLessThan(3);

  await expect(page.getByRole("tablist", { name: "Sequences" })).toHaveCount(0);
  await clipLocator(page, group.id).dblclick();
  const tabs = page.getByRole("tab", { name: /Timeline|Group 1/ });
  await expect(tabs).toHaveCount(2);
  await expect(page.getByRole("tab", { name: /Group 1/ })).toHaveAttribute("aria-selected", "true");
  await expect(clipLocator(page, first)).toBeVisible();
  await page.getByRole("button", { name: "Close Group 1" }).click();
  await expect(tabs).toHaveCount(0);

  await clipLocator(page, group.id).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Ungroup/ }).click();
  await expect.poll(async () => (await main(page)).map((c) => [c.id, c.start, c.duration])).toEqual(before.map((c) => [c.id, c.start, c.duration]));
  await undo(page);
  await expect.poll(async () => (await main(page)).length).toBe(1);
});
