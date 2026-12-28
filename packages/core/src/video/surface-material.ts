/**
 * What a rough wall is made of, as sums: how high each point stands, and where paint has come off or a crack runs.
 * The 3D scenes paint a repeating picture of it once; the Living Plaster effect works it out for every pixel, on the
 * processor with this code and on the graphics card with SURFACE_GLSL, which must stay the same line for line.
 * Lengths are in pixels of a picture 1080 high.
 */
import { clamp, fract, hash, mix, noise, smooth } from "./hyper-parts";

export const SURFACE_KINDS = ["plaster", "concrete", "brick", "canvas", "stone", "planks"] as const;
export type SurfaceKind = (typeof SURFACE_KINDS)[number];

/** All from 0 to 1, except the crack width. */
export interface SurfaceMix {
  readonly fine: number;
  readonly bumps: number;
  readonly pits: number;
  readonly cracks: number;
  readonly crackWidth: number;
  readonly loss: number;
  readonly seed: number;
}
export const SURFACE_MIX: SurfaceMix = { fine: 0.55, bumps: 0.6, pits: 0.35, cracks: 0.15, crackWidth: 1.6, loss: 0.2, seed: 1 };

/** How much of each part a material has: bumps, fine grain, pits, cracks, paint loss, trowel marks. */
const PROFILE: Readonly<Record<SurfaceKind, readonly [number, number, number, number, number, number]>> = {
  plaster: [1, 1, 1, 1, 1, 1],
  concrete: [0.65, 1.2, 1.6, 0.75, 0.1, 0.45],
  brick: [0.4, 0.75, 0.5, 0.6, 1.35, 0.3],
  canvas: [0.2, 0.7, 0.05, 0, 0.1, 0.1],
  stone: [1.4, 1.2, 1.8, 1.4, 0, 0.8],
  planks: [0.3, 0.35, 0.15, 0.35, 0.4, 0],
};

export interface SurfaceNumbers { readonly kind: number; readonly bumps: number; readonly fine: number; readonly pits: number; readonly cracks: number; readonly loss: number; readonly marks: number; readonly crack: number; readonly seed: number }
export function surfaceNumbers(kind: SurfaceKind, of: SurfaceMix): SurfaceNumbers {
  const [bumps, fine, pits, cracks, loss, marks] = PROFILE[kind], one = (value: number) => clamp(value, 0, 1);
  return { kind: SURFACE_KINDS.indexOf(kind), bumps: one(of.bumps) * bumps, fine: one(of.fine) * fine, pits: one(one(of.pits) * pits), cracks: one(one(of.cracks) * cracks), loss: one(one(of.loss) * loss), marks, crack: Math.max(0.25, of.crackWidth), seed: of.seed };
}

/** The pattern repeats after this many pixels when it is painted once for a scene. Every size below divides it. */
export const SURFACE_TILE = 1280;
type Noise = (x: number, y: number, salt: number, cellsX: number, cellsY: number) => number;
type Cell = (x: number, y: number, salt: number, cells: number) => number;

/** Distance to the nearest line between the cells of a broken pattern, in cells. */
function crackDistance(x: number, y: number, salt: number, cell: Cell): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  let best = 9, bx = 0, by = 0;
  for (let k = 0; k < 9; k++) {
    const i = xi + (k % 3) - 1, j = yi + Math.floor(k / 3) - 1, dx = i + cell(i, j, salt, 10) - x, dy = j + cell(i, j, salt + 1, 10) - y, d = dx * dx + dy * dy;
    if (d < best) { best = d; bx = dx; by = dy; }
  }
  let edge = 9;
  for (let k = 0; k < 9; k++) {
    const i = xi + (k % 3) - 1, j = yi + Math.floor(k / 3) - 1, dx = i + cell(i, j, salt, 10) - x, dy = j + cell(i, j, salt + 1, 10) - y;
    const away = Math.hypot(dx - bx, dy - by);
    if (away > 1e-4) edge = Math.min(edge, ((bx + dx) * 0.5 * (dx - bx) + (by + dy) * 0.5 * (dy - by)) / away);
  }
  return edge;
}

/** A round hole in some squares of the grid, 0 to 1 deep. */
function pitAt(x: number, y: number, salt: number, cell: Cell, cells: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), size = cell(xi, yi, salt, cells), r = 0.06 + 0.32 * size * size;
  if (cell(xi, yi, salt + 1, cells) > 0.45) return 0;
  return 1 - smooth(r * 0.4, r, Math.hypot(x - xi - mix(r, 1 - r, cell(xi, yi, salt + 2, cells)), y - yi - mix(r, 1 - r, cell(xi, yi, salt + 3, cells))));
}

/** Height around 0, how much paint is gone, how deep in a crack or joint, and a tone of its own (0 to 1). `foot` is the width of one drawn pixel. */
export function surfaceAt(x: number, y: number, u: SurfaceNumbers, foot = 1, noiseAt: Noise = noise, cellAt: Cell = hash): readonly [number, number, number, number] {
  const s = u.seed * 32, T = SURFACE_TILE, at = (size: number, tall: number, salt: number) => noiseAt(x / size, y / tall, s + salt, T / size, T / tall);
  const large = at(T / 6, T / 6, 1) * 0.65 + at(T / 14, T / 14, 9) * 0.35, marks = at(T / 20, T / 50, 2), lumps = at(T / 32, T / 32, 17);
  // Turned by a slope of one in two, so the small parts do not line up with the picture's rows.
  const tx = x * 2 + y, ty = y * 2 - x, slanted = (size: number, salt: number) => noiseAt(tx / size, ty / size, s + salt, T / size, T / size);
  const pit = pitAt(tx / 32, ty / 32, s + 18, cellAt, T / 32) * u.pits, paint = at(T / 45, T / 45, 6) * 0.45 + large * 0.4 + slanted(20, 10) * 0.15;
  const cut = 0.78 - u.loss * 0.5, chip = u.loss <= 0 ? 0 : smooth(cut, cut + 0.02, paint);
  let crack = 0;
  if (u.cracks > 0) {
    const wander = (at(T / 40, T / 40, 11) - 0.5) * 0.3, gate = at(T / 14, T / 14, 8), d = crackDistance(x / 128 + wander, y / 128 + wander, s + 12, cellAt) * 128;
    crack = (1 - smooth(u.crack * 0.5, u.crack * 0.5 + Math.max(1.5, foot), d)) * smooth(0.95 - u.cracks * 0.9, 1.05 - u.cracks * 0.9, gate);
  }
  let height = (large - 0.5) * 0.9 * u.bumps + (lumps - 0.5) * 0.34 * u.bumps + (marks - 0.5) * 0.2 * u.marks - pit * 0.28 - chip * 0.16 - crack * 0.4, joint = 0, tone = large;
  // Grain finer than a pixel would only shimmer.
  height += ((slanted(8, 3) - 0.5) * 0.07 * (1 - smooth(1.6, 3.2, foot)) + (slanted(20, 4) - 0.5) * 0.12) * u.fine;
  if (u.kind > 1.5 && u.kind < 2.5) {
    const row = Math.floor(y / 64), along = x / 160 + (((row % 2) + 2) % 2) * 0.5, fx = fract(along) * 160, fy = fract(y / 64) * 64, worn = (at(T / 45, T / 45, 13) - 0.5) * 7;
    joint = 1 - smooth(2 + worn * 0.3, 7 + worn * 0.3, Math.min(Math.min(fx, 160 - fx), Math.min(fy, 64 - fy)));
    tone = cellAt(Math.floor(along), row, s + 14, 0);
    height = mix(height + (tone - 0.5) * 0.25, height * 0.4 - 0.55, joint);
  } else if (u.kind > 2.5 && u.kind < 3.5) {
    // Threads over and under each other.
    const a = Math.sin((x * Math.PI) / 8), b = Math.sin((y * Math.PI) / 8), over = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0;
    height += (over ? Math.abs(a) : Math.abs(b)) * 0.17 * (1 - smooth(2.5, 7, foot)); tone = 0.5;
  } else if (u.kind > 4.5) {
    const board = Math.floor(x / 160), fx = fract(x / 160) * 160;
    tone = cellAt(board, 3, s + 15, 0);
    const grain = noiseAt(x / 5, y / 128 + tone * 40, s + 16, T / 5, 0);
    joint = 1 - smooth(1.5, 4.5, Math.min(fx, 160 - fx));
    height = mix(height + (grain - 0.5) * 0.1, -0.6, joint); tone = tone * 0.6 + grain * 0.4;
  }
  return [height, chip, Math.max(crack, joint), tone];
}

export const SURFACE_UNIFORMS = ["kind", "bumps", "fine", "pits", "cracks", "loss", "marks", "crack"] as const;
export const SURFACE_GLSL = `
float crackDistance(vec2 p, float salt) {
  vec2 c = floor(p), near = vec2(0.0); float best = 9.0, edge = 9.0;
  for (int k = 0; k < 9; k++) {
    vec2 i = c + vec2(float(k % 3), float(k / 3)) - 1.0, d = i + vec2(hashF(i.x, i.y, int(salt)), hashF(i.x, i.y, int(salt) + 1)) - p;
    if (dot(d, d) < best) { best = dot(d, d); near = d; }
  }
  for (int k = 0; k < 9; k++) {
    vec2 i = c + vec2(float(k % 3), float(k / 3)) - 1.0, d = i + vec2(hashF(i.x, i.y, int(salt)), hashF(i.x, i.y, int(salt) + 1)) - p, way = d - near;
    float away = length(way);
    if (away > 1e-4) edge = min(edge, dot((near + d) * 0.5, way) / away);
  }
  return edge;
}
float pitAt(vec2 p, float salt) {
  vec2 i = floor(p); int s = int(salt);
  float size = hashF(i.x, i.y, s), r = 0.06 + 0.32 * size * size;
  if (hashF(i.x, i.y, s + 1) > 0.45) return 0.0;
  return 1.0 - smoothT(r * 0.4, r, length(p - i - mix(vec2(r), vec2(1.0 - r), vec2(hashF(i.x, i.y, s + 2), hashF(i.x, i.y, s + 3)))));
}
vec4 surfaceAt(vec2 p, float foot) {
  float s = u_seed * 32.0, T = ${SURFACE_TILE}.0;
  #define AT(size, tall, salt) noise(p / vec2(size, tall), s + salt)
  float large = AT(T / 6.0, T / 6.0, 1.0) * 0.65 + AT(T / 14.0, T / 14.0, 9.0) * 0.35, marks = AT(T / 20.0, T / 50.0, 2.0), lumps = AT(T / 32.0, T / 32.0, 17.0);
  vec2 q = vec2(p.x * 2.0 + p.y, p.y * 2.0 - p.x);
  float pit = pitAt(q / 32.0, s + 18.0) * u_pits, paint = AT(T / 45.0, T / 45.0, 6.0) * 0.45 + large * 0.4 + noise(q / 20.0, s + 10.0) * 0.15;
  float cut = 0.78 - u_loss * 0.5, chip = u_loss <= 0.0 ? 0.0 : smoothT(cut, cut + 0.02, paint), crack = 0.0;
  if (u_cracks > 0.0) {
    float wander = (AT(T / 40.0, T / 40.0, 11.0) - 0.5) * 0.3, gate = AT(T / 14.0, T / 14.0, 8.0), d = crackDistance(p / 128.0 + wander, s + 12.0) * 128.0;
    crack = (1.0 - smoothT(u_crack * 0.5, u_crack * 0.5 + max(1.5, foot), d)) * smoothT(0.95 - u_cracks * 0.9, 1.05 - u_cracks * 0.9, gate);
  }
  float height = (large - 0.5) * 0.9 * u_bumps + (lumps - 0.5) * 0.34 * u_bumps + (marks - 0.5) * 0.2 * u_marks - pit * 0.28 - chip * 0.16 - crack * 0.4, joint = 0.0, tone = large;
  height += ((noise(q / 8.0, s + 3.0) - 0.5) * 0.07 * (1.0 - smoothT(1.6, 3.2, foot)) + (noise(q / 20.0, s + 4.0) - 0.5) * 0.12) * u_fine;
  if (u_kind > 1.5 && u_kind < 2.5) {
    float row = floor(p.y / 64.0), along = p.x / 160.0 + mod(row, 2.0) * 0.5, fx = fract(along) * 160.0, fy = fract(p.y / 64.0) * 64.0, worn = (AT(T / 45.0, T / 45.0, 13.0) - 0.5) * 7.0;
    joint = 1.0 - smoothT(2.0 + worn * 0.3, 7.0 + worn * 0.3, min(min(fx, 160.0 - fx), min(fy, 64.0 - fy)));
    tone = hashF(floor(along), row, int(s) + 14);
    height = mix(height + (tone - 0.5) * 0.25, height * 0.4 - 0.55, joint);
  } else if (u_kind > 2.5 && u_kind < 3.5) {
    float a = sin(p.x * PI / 8.0), b = sin(p.y * PI / 8.0);
    height += (mod(floor(p.x / 8.0) + floor(p.y / 8.0), 2.0) < 0.5 ? abs(a) : abs(b)) * 0.17 * (1.0 - smoothT(2.5, 7.0, foot)); tone = 0.5;
  } else if (u_kind > 4.5) {
    float board = floor(p.x / 160.0), fx = fract(p.x / 160.0) * 160.0;
    tone = hashF(board, 3.0, int(s) + 15);
    float grain = noise(vec2(p.x / 5.0, p.y / 128.0 + tone * 40.0), s + 16.0);
    joint = 1.0 - smoothT(1.5, 4.5, min(fx, 160.0 - fx));
    height = mix(height + (grain - 0.5) * 0.1, -0.6, joint); tone = tone * 0.6 + grain * 0.4;
  }
  return vec4(height, chip, max(crack, joint), tone);
}`;
