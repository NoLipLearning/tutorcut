/** 3D titles: what the letters are made of and how the camera moves around them. No drawing here, so panels can use it cheaply. */
import type { Text3DSettings, TextClip } from "./types";

export const TITLE_3D_LOOKS = ["gold", "chrome", "copper", "steel", "glass", "neon", "plastic", "stone", "wood", "lava"] as const;
export type Title3DLook = (typeof TITLE_3D_LOOKS)[number];
export const TITLE_3D_LOOK_NAMES: Readonly<Record<Title3DLook, string>> = {
  gold: "Gold", chrome: "Chrome", copper: "Copper", steel: "Dark steel", glass: "Glass", neon: "Neon", plastic: "Plastic", stone: "Stone", wood: "Wood", lava: "Lava",
};
/** These take their color from the text; the others have a color of their own. */
export const TITLE_3D_TINTED: ReadonlySet<Title3DLook> = new Set(["glass", "neon", "plastic"]);

export const TITLE_3D_MOVES = ["still", "sway", "push", "orbit", "fly-in", "stand-up", "spin", "slam", "fly-through"] as const;
export type Title3DMove = (typeof TITLE_3D_MOVES)[number];
export const TITLE_3D_MOVE_NAMES: Readonly<Record<Title3DMove, string>> = {
  still: "Still", sway: "Sway", push: "Push in", orbit: "Orbit", "fly-in": "Fly in", "stand-up": "Stand up", spin: "Spin", slam: "Slam", "fly-through": "Fly through",
};

/** Turns are in degrees. `x` and `y` are shares of the frame height, `z` is the share of the way to the camera: 1 is at the lens. */
export interface Title3DPose { readonly x: number; readonly y: number; readonly z: number; readonly rx: number; readonly ry: number; readonly rz: number }

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const out = (p: number): number => 1 - (1 - p) ** 3;
const wave = (t: number, seconds: number): number => Math.sin((t / seconds) * Math.PI * 2);

/** Where the title is `time` seconds into a clip of `duration` seconds. A pure function of time, so preview and export agree. */
export function title3DPose(move: Title3DMove | undefined, time: number, duration: number): Title3DPose {
  const long = Math.max(0.1, duration), t = Math.min(long, Math.max(0, time)), share = t / long, rest = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
  /** After an entrance the title keeps breathing a little instead of standing dead still. */
  const calm = (since: number) => ({ ry: 5 * wave(Math.max(0, since), 7), rx: 2 * wave(Math.max(0, since), 5) });
  switch (move) {
    case "sway": return { ...rest, ry: 22 * wave(t, 6), rx: 5 * wave(t, 4.5) };
    case "push": return { ...rest, z: -0.15 + 0.4 * share };
    case "orbit": return { ...rest, ry: -38 + 76 * share, rx: -7 };
    case "fly-in": {
      const d = Math.min(1.1, long * 0.45), p = out(clamp01(t / d)), after = calm(t - d);
      return { ...rest, z: 0.94 * (1 - p) + 0.06 * share, rx: 24 * (1 - p) + after.rx, ry: -55 * (1 - p) + after.ry, rz: 14 * (1 - p) };
    }
    case "stand-up": {
      const d = Math.min(1, long * 0.45), p = out(clamp01(t / d)), after = calm(t - d);
      return { ...rest, y: 0.16 * (1 - p), rx: -88 * (1 - p) + after.rx, ry: after.ry };
    }
    case "spin": {
      const d = Math.min(1.5, long * 0.5), p = out(clamp01(t / d)), after = calm(t - d);
      return { ...rest, z: -0.5 * (1 - p), ry: -360 * (1 - p) + after.ry, rx: after.rx };
    }
    case "slam": {
      const d = Math.min(0.24, long * 0.3), p = clamp01(t / d), since = Math.max(0, t - d), ring = since > 0 ? Math.exp(-since * 7) : 0;
      return { ...rest, z: 0.92 * (1 - p * p) - 0.05 * ring * Math.cos(since * 38), rx: 7 * ring * Math.sin(since * 41), rz: 3 * ring * Math.sin(since * 33 + 1) + 6 * (1 - p), ry: 4 * ring * Math.sin(since * 29) };
    }
    case "fly-through": {
      const d = Math.min(1, long * 0.4), p = clamp01((t - (long - d)) / d);
      return { ...rest, z: 0.1 * clamp01(t / (long - d)) + 1.1 * p * p * p, ry: 6 * wave(t, 6) * (1 - p) };
    }
    default: return rest;
  }
}

/** Depth and edge that suit letters of this size. */
export function title3DSettings(clip: Pick<TextClip, "style" | "text3d">, look: Title3DLook, move: Title3DMove = clip.text3d?.move ?? "sway"): Text3DSettings {
  const size = clip.style.fontSize, round = (v: number) => Math.round(v * 10) / 10;
  return { ...clip.text3d, enabled: true, look, move, depth: Math.max(4, Math.round(size * 0.26)), bevelThickness: round(size * 0.022), bevelSize: round(size * 0.018), bevelSegments: 3 };
}
