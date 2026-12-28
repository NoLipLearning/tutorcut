import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, MediaItem, Project, Track, Transition } from "../types";
import { clipFillsFrameAsIs } from "./transition-side";

const draws: Array<{ label: string; scale: number[]; move: number[]; alpha: number }> = [];
beforeEach(() => {
  draws.length = 0;
  vi.stubGlobal("self", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("OffscreenCanvas", class {
    drawn = "";
    constructor(readonly width: number, readonly height: number) {}
    getContext() {
      const canvas = this, state = { scale: [1, 1], move: [0, 0] };
      return {
        globalAlpha: 1, save() {}, restore() {}, rotate() {}, clearRect() {},
        translate(x: number, y: number) { state.move = [x, y]; },
        scale(x: number, y: number) { state.scale = [x, y]; },
        drawImage(image: { label: string }) {
          draws.push({ label: image.label, scale: state.scale, move: state.move, alpha: this.globalAlpha });
          canvas.drawn = image.label;
        },
      };
    }
  });
  vi.stubGlobal("createImageBitmap", vi.fn(async (source: { drawn: string }) => picture(`placed(${source.drawn})`)));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const picture = (label: string) => ({ label, width: 640, height: 360, close: vi.fn() });
const plain = { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1 };
const clip = (id: string, startTime: number, extra: Partial<Clip> = {}) => ({
  id, mediaId: "m", trackId: "v", startTime, duration: 5, inPoint: 0, outPoint: 5, volume: 1, effects: [], audioEffects: [], keyframes: [], transform: plain, ...extra,
}) as Clip;

async function run(a: Clip, b: Clip, time: number) {
  const { VideoEngine } = await import("./video-engine");
  const engine = new VideoEngine(), renderTransition = vi.fn(async () => ({ frame: picture("blend") }));
  const renderCompoundFrame = vi.fn(async (_: Project, id: string, at: number) => picture(`${id}@${at.toFixed(2)}`));
  const transition = { id: "t", clipAId: a.id, clipBId: b.id, type: "tornSmear", duration: 1, params: {} } as unknown as Transition;
  Object.assign(engine, {
    renderCompoundFrame,
    decodeClipBitmap: vi.fn(async (c: Clip) => picture(`raw-${c.id}`)),
    applyClipVideoProcessing: vi.fn(async (_: string, image: unknown) => image),
    findActiveTransition: vi.fn(() => ({ transition, clipA: a, clipB: b, progress: 0.5 })),
    transitionEngine: { getEngineDimensions: () => ({ width: 640, height: 360 }), renderTransition },
  });
  const settings = { width: 1280, height: 720, frameRate: 30 } as Project["settings"];
  const media = { items: [{ id: "m", type: "video", blob: new Blob(["x"]), metadata: {} } as unknown as MediaItem] };
  const project = { settings, compoundClips: [{ id: "scene", compositionId: "c" }, { id: "group" }] } as unknown as Project;
  const rendered = await (engine as unknown as { renderActiveTransition: (...args: unknown[]) => Promise<Set<string>> }).renderActiveTransition(
    { clips: [a, b] } as unknown as Track, time, media, settings, 640, 360, { drawImage: vi.fn() }, [], undefined, project,
  );
  const [out, into] = (renderTransition.mock.calls[0] ?? []) as unknown as Array<{ label: string }>;
  return { out: out?.label, into: into?.label, rendered: [...rendered] };
}

describe("the two sides of a transition", () => {
  it("blends a 3D scene with footage, before the scene begins and while it runs", async () => {
    const scene = clip("b", 5, { mediaId: "compound:scene" });
    expect(await run(clip("a", 0), scene, 4.8)).toEqual({ out: "raw-a", into: "scene@0.00", rendered: ["a", "b"] });
    expect((await run(clip("a", 0), scene, 5.2)).into).toBe("scene@0.20");
  });

  it("lets a scene run on past its end and holds the last frame of a group", async () => {
    expect((await run(clip("a", 0, { mediaId: "compound:scene" }), clip("b", 5), 5.3)).out).toBe("scene@5.30");
    expect((await run(clip("a", 0, { mediaId: "compound:group" }), clip("b", 5), 5.3)).out).toBe("group@4.98");
  });

  it("keeps the zoom, place and see-through of a clip, in the size being rendered", async () => {
    const zoomed = clip("a", 0, { transform: { ...plain, scale: { x: 2, y: 2 }, position: { x: 100, y: -40 }, opacity: 0.5 } });
    const result = await run(zoomed, clip("b", 5), 5);
    expect(result).toMatchObject({ out: "placed(raw-a)", into: "raw-b" });
    expect(draws).toEqual([{ label: "raw-a", scale: [2, 2], move: [320 + 50, 180 - 20], alpha: 0.5 }]);
  });
});

describe("clips that need no laying out", () => {
  it("are those that just fill the frame", () => {
    expect(clipFillsFrameAsIs(undefined)).toBe(true);
    expect(clipFillsFrameAsIs(plain)).toBe(true);
    for (const change of [{ opacity: 0.9 }, { rotation: 1 }, { fitMode: "cover" as const }, { borderRadius: 4 }, { crop: { x: 0, y: 0, width: 0.5, height: 1 } }, { scale: { x: 1.01, y: 1 } }]) {
      expect(clipFillsFrameAsIs({ ...plain, ...change })).toBe(false);
    }
  });
});
