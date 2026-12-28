import * as THREE from "three";
import { stageRandom, type StageSurface } from "./motion-stage";

/** Bumps and colors of a wall or a floor, drawn from numbers, so nothing has to be loaded and every computer gets the same. */
const SIDE = 512;
/** One repeat of the pattern covers this many units of the scene; a person is about 2 tall. */
export const SURFACE_SIZE = 4;

export interface SurfaceMaps { readonly shade: THREE.Texture; readonly bumps: THREE.Texture }

const smooth = (t: number) => t * t * (3 - 2 * t);
const step = (from: number, to: number, value: number) => smooth(Math.max(0, Math.min(1, (value - from) / (to - from))));

/** Noise that repeats without a seam: `cells` across the whole pattern. */
function noise(salt: number, cells: number, x: number, y: number): number {
  const gx = (x / SIDE) * cells, gy = (y / SIDE) * cells, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = smooth(gx - x0), fy = smooth(gy - y0);
  const at = (i: number, j: number) => stageRandom(salt, ((i % cells) + cells) % cells, ((j % cells) + cells) % cells);
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}
const rough = (salt: number, cells: number, x: number, y: number) => noise(salt, cells, x, y) * 0.5 + noise(salt + 1, cells * 2, x, y) * 0.27 + noise(salt + 2, cells * 4, x, y) * 0.15 + noise(salt + 3, cells * 8, x, y) * 0.08;

/** Height from 0 to 1 and how light the point is, around 1. */
const DRAW: Record<Exclude<StageSurface, "plain">, (x: number, y: number) => readonly [number, number]> = {
  plaster: (x, y) => {
    const trowel = rough(3, 5, x + noise(9, 4, x, y) * 40, y * 1), grit = noise(20, 128, x, y);
    // Thin cracks run where a slow noise crosses the middle, but only in a few places; elsewhere a flake has come off.
    const crack = (1 - step(0.001, 0.007, Math.abs(rough(31, 3, x, y) - 0.5))) * step(0.52, 0.66, noise(45, 3, x, y)), gone = step(0.63, 0.66, rough(40, 5, x, y));
    return [trowel * 0.7 + grit * 0.09 + 0.15 - crack * 0.14 - gone * 0.1, 0.78 + trowel * 0.4 - crack * 0.3 - gone * 0.1];
  },
  brick: (x, y) => {
    const rows = 12, columns = 5, row = Math.floor((y / SIDE) * rows), along = (x / SIDE) * columns + (row % 2) * 0.5, column = Math.floor(along) % columns;
    const w = noise(50, 32, x, y) * 0.05, fx = along - Math.floor(along), fy = (y / SIDE) * rows - row;
    const inside = step(0.02 + w * 0.5, 0.06 + w * 0.5, Math.min(fx, 1 - fx)) * step(0.06 + w, 0.16 + w, Math.min(fy, 1 - fy)), tone = stageRandom(61, row, column);
    return [inside * (0.62 + tone * 0.14) + rough(52, 24, x, y) * 0.24, 0.5 + inside * (0.3 + tone * 0.4) + rough(55, 10, x, y) * 0.2 - 0.1];
  },
  planks: (x, y) => {
    const boards = 8, board = Math.floor((x / SIDE) * boards), fx = (x / SIDE) * boards - board, tone = stageRandom(71, board);
    const grain = noise(80 + board, 64, x, (y / 14 + board * 37) % SIDE), wave = rough(90, 6, x, y / 4), inside = step(0.01, 0.05, Math.min(fx, 1 - fx));
    return [inside * (0.6 + tone * 0.1) + grain * 0.16 + wave * 0.14, (0.3 + inside * 0.7) * (0.72 + tone * 0.3 + grain * 0.22)];
  },
};

const made = new Map<StageSurface, { shade: HTMLCanvasElement; bumps: HTMLCanvasElement }>();
function pictures(kind: Exclude<StageSurface, "plain">) {
  const kept = made.get(kind);
  if (kept) return kept;
  const height = new Float32Array(SIDE * SIDE), shade = new Uint8ClampedArray(SIDE * SIDE * 4), bumps = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let y = 0, i = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++, i++) {
    const [up, light] = DRAW[kind](x, y);
    height[i] = up;
    shade[i * 4] = shade[i * 4 + 1] = shade[i * 4 + 2] = light * 200; shade[i * 4 + 3] = 255;
  }
  const at = (x: number, y: number) => height[((y + SIDE) % SIDE) * SIDE + ((x + SIDE) % SIDE)];
  for (let y = 0, i = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++, i++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * 9, dy = (at(x, y + 1) - at(x, y - 1)) * 9, long = Math.hypot(dx, dy, 1);
    bumps[i * 4] = (dx / long + 1) * 127.5; bumps[i * 4 + 1] = (dy / long + 1) * 127.5; bumps[i * 4 + 2] = (1 / long + 1) * 127.5; bumps[i * 4 + 3] = 255;
  }
  const canvas = (data: Uint8ClampedArray) => {
    const c = typeof OffscreenCanvas !== "undefined" ? (new OffscreenCanvas(SIDE, SIDE) as unknown as HTMLCanvasElement) : Object.assign(document.createElement("canvas"), { width: SIDE, height: SIDE });
    c.getContext("2d")!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, SIDE, SIDE), 0, 0);
    return c;
  };
  const both = { shade: canvas(shade), bumps: canvas(bumps) };
  made.set(kind, both);
  return both;
}

/** The maps for a sheet of `width` by `height` units. The caller disposes of them. */
export function surfaceMaps(kind: Exclude<StageSurface, "plain">, width: number, height: number): SurfaceMaps {
  const both = pictures(kind), texture = (canvas: HTMLCanvasElement, color: boolean) => {
    const one = new THREE.CanvasTexture(canvas);
    one.wrapS = one.wrapT = THREE.RepeatWrapping; one.repeat.set(width / SURFACE_SIZE, height / SURFACE_SIZE); one.anisotropy = 8;
    if (color) one.colorSpace = THREE.SRGBColorSpace;
    return one;
  };
  return { shade: texture(both.shade, true), bumps: texture(both.bumps, false) };
}
