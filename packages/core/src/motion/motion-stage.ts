import { createMotionScene3DLayer } from "./motion-scene3d";
import type { StageItemKey, StageOrbit, StagePull, StageSheet, StageSwarm, StageVisit } from "./motion-stage-acts";
import { STAGE_CAMERA_MOVES } from "./motion-stage-cameras";
import { PIECE_SCENES, type PieceSceneId } from "./motion-stage-scenes";
import type { MotionAsset, MotionComposition } from "./types";

/**
 * A lit 3D stage: cut-outs, pictures and words standing at different depths, with a camera moving through them.
 * Everything on it is plain data plus a seed, so the same stage draws the same frame in the monitor and in the export.
 * Units: one person is about 2 tall, the floor is at y = 0, the camera looks towards -z. `motion-stage-renderer.ts` draws it.
 */
export type StageVector = readonly [x: number, y: number, z: number];
/** What a wall or floor is made of. */
export type StageSurface = "plain" | "plaster" | "concrete" | "brick" | "canvas" | "stone" | "planks";
/** How that surface looks, where it differs from a plain example of it. From 0 to 1 unless it says otherwise. */
export interface StageSurfaceLook {
  /** Size of the pattern; 1 is as it is. */
  readonly grain?: number;
  /** How strongly the bumps answer to light, 0 to 2. */
  readonly catch?: number;
  readonly fine?: number;
  readonly bumps?: number;
  readonly pits?: number;
  readonly cracks?: number;
  /** In pixels of a pattern 1280 wide. */
  readonly crackWidth?: number;
  /** How much paint has come off. */
  readonly loss?: number;
  /** Shadows the bumps throw on each other. */
  readonly shadows?: number;
  /** How dark the hollows are. */
  readonly occlusion?: number;
  readonly shine?: number;
  /** Width of the shine; 1 is quite dull. */
  readonly gloss?: number;
  /** How much a picture thrown on the wall bends with its bumps. */
  readonly warp?: number;
  /** How much high parts move over low ones as the camera passes. */
  readonly parallax?: number;
  /** Degrees. */
  readonly turn?: number;
  readonly tint?: string;
  readonly tintMix?: number;
  readonly seed?: number;
}
export type StageEase = "linear" | "smooth" | "in" | "out" | "hold";

/** Where the camera is at a moment of the scene; between two keys it glides with the ease of the second. */
export interface StageCameraKey {
  /** Seconds from the start of the scene. */
  readonly time: number;
  readonly position: StageVector;
  readonly target: StageVector;
  /** Degrees, top to bottom. */
  readonly fov?: number;
  /** Degrees. */
  readonly roll?: number;
  /** Distance that is sharp. Left out, whatever the camera looks at is. */
  readonly focus?: number;
  readonly ease?: StageEase;
}

export interface StageItem {
  readonly id: string;
  readonly name?: string;
  /** Pictures of the item, by asset id. With several, a new one shows every `every` frames. */
  readonly assets?: readonly string[];
  readonly every?: number;
  readonly words?: string;
  /** Middle of the item's bottom edge. */
  readonly position: StageVector;
  /** Degrees. */
  readonly rotation?: StageVector;
  readonly height: number;
  /** Width divided by height. Left out, the picture or the words decide. */
  readonly aspect?: number;
  /** How thick it is, as if cut from board. */
  readonly depth?: number;
  /** Colors of that thickness, front to back. Left out, it is a dark shade of the item. */
  readonly edge?: readonly string[];
  /** How far the back is shifted from the front, sideways and up, so the thickness shows from the front. */
  readonly lean?: readonly [x: number, y: number];
  /** Degrees the item curves around the viewer; its ends come closer. */
  readonly bend?: number;
  /** How far the middle rises above the ends, in item heights. */
  readonly arch?: number;
  /** Height of a wave running through it, in item heights. */
  readonly wave?: number;
  /** "lit" takes the light of the room, "glow" shines by itself, "shape" is one flat color, "light" adds its picture as soft light: black is see-through and edges stay soft. */
  readonly look?: "lit" | "glow" | "shape" | "light";
  readonly color?: string;
  readonly strength?: number;
  readonly shadow?: boolean;
  /** Glides here between `start` and `end` seconds. */
  readonly move?: { readonly to: StageVector; readonly start: number; readonly end: number; readonly ease?: StageEase };
  /** How much it rocks, in degrees. */
  readonly sway?: number;
  readonly surface?: StageSurface;
  /** 0 to 1: how deep the bumps and joints of the surface are. */
  readonly relief?: number;
  readonly surfaceLook?: StageSurfaceLook;
  /** Makes the item a cut gem in `color`, `height` tall. It turns, bends what is behind it and glints. */
  readonly gem?: StageGem;
  /** Makes `words` solid letters in `color`, `depth` thick, curved by `bend`. */
  readonly type?: StageType;
  /** Cuts its picture to `aspect` instead of stretching it. */
  readonly cover?: boolean;
  /** Color of a paper edge around the picture, like a printed photo. */
  readonly border?: string;
  /** `words` is one letter that keeps its own size next to others: a comma stays small. */
  readonly letter?: boolean;
  /** For a letter with a picture inside: the part of the picture's width it shows, 0 to 1, so that a word shows one picture. */
  readonly window?: readonly [from: number, to: number];
  /** Turns about its bottom edge first and is then rolled into place, like the flap of a box. */
  readonly hinged?: boolean;
  readonly keys?: readonly StageItemKey[];
  readonly orbit?: StageOrbit;
  readonly visits?: readonly StageVisit[];
  readonly swarm?: StageSwarm;
  readonly sheet?: StageSheet;
  /** Stays where it is when the stage falls into a point. */
  readonly fixed?: boolean;
}

export const STAGE_TYPE_SHAPES = [
  { id: "crown", label: "Crown" }, { id: "orbit", label: "Orbit" }, { id: "tunnel", label: "Tunnel" }, { id: "ribbon", label: "Ribbon" },
  { id: "stairs", label: "Staircase" }, { id: "spiral", label: "Spiral" }, { id: "collapse", label: "Collapse" },
] as const;
/** Solid letters. Lengths are in letter heights, times in seconds. */
export interface StageType {
  readonly shape?: (typeof STAGE_TYPE_SHAPES)[number]["id"];
  /** How often the words are repeated, 1 to 30. */
  readonly lines?: number;
  readonly spacing?: number;
  /** Size of every next line against the one before it. */
  readonly shrink?: number;
  /** Degrees from one end to the other. */
  readonly twist?: number;
  readonly wave?: number;
  readonly waveSpeed?: number;
  /** How much later every next letter moves. */
  readonly delay?: number;
  readonly bevel?: number;
  readonly side?: string;
  readonly edge?: string;
  /** 0 to 1. */
  readonly metal?: number;
  /** How strongly the edges shine, 0 to 5. */
  readonly glow?: number;
  readonly sparks?: number;
  readonly sparkLife?: number;
  readonly sparkFall?: number;
  /** Turns per second, for shapes that go round. */
  readonly spin?: number;
  /** When the words build themselves, and when they go. Left out, they are simply there. */
  readonly enter?: number;
  readonly leave?: number;
}

export interface StageGem {
  /** Turns per second. */
  readonly spin: number;
  /** 0 to 1: how much of the scene shows through. */
  readonly clear: number;
  /** 0 to 1. */
  readonly glints: number;
  /** Faces around it, 3 to 32. */
  readonly facets?: number;
  /** How strongly it bends light: 1 not at all, glass 1.52, diamond 2.4. */
  readonly bend?: number;
  /** How far the colors come apart, 0 to 3. */
  readonly fire?: number;
  /** How much of its color it gives to what shows inside, 0 to 1. */
  readonly tint?: number;
  /** Mirroring on the outside, 0 to 3. */
  readonly reflect?: number;
  /** Light along its rim, 0 to 1. */
  readonly edge?: number;
  /** How often light bounces inside, 1 to 4. */
  readonly bounces?: number;
  /** Quiet faces with soft color instead of many small pictures inside, 0 to 1. */
  readonly calm?: number;
  /** A wide light in the stone's own color that passes over it, 0 to 2. */
  readonly sweep?: number;
  /** Seconds from one pass of that light to the next. */
  readonly sweepTime?: number;
}

export interface StageLight {
  readonly color: string;
  readonly strength: number;
  readonly position: StageVector;
  readonly target: StageVector;
  /** Degrees from the middle to the edge of the beam. */
  readonly angle?: number;
  readonly shadow?: boolean;
  /** Pictures thrown by the light, like a projector's. */
  readonly assets?: readonly string[];
  readonly every?: number;
  /** 0 to 1: how much of the light the flicker takes away. */
  readonly flicker?: number;
  readonly flickerEvery?: number;
  /** 0 to 1: how blurred a thrown picture is, and how unevenly it ends. */
  readonly softness?: number;
  /** Makes the light itself visible in the air, with the shadows of what stands in it. Needs `shadow` or a picture. */
  readonly beam?: StageBeam;
  /** Seconds into the scene at which the light comes on like an old projector: dark, a faint beam, a run of pictures, then one bright picture that stays. */
  readonly opening?: number;
}

/** From 0 to 1. */
export interface StageBeam {
  readonly density: number;
  /** How far into the room the beam stays bright. */
  readonly depth?: number;
  /** Clouds drifting through it. */
  readonly turbulence?: number;
  /** How much the colors of its picture run together in the air. */
  readonly bleed?: number;
  /** How unsteadily it points. */
  readonly waver?: number;
}
/** Projection power is in doublings of the light's own strength. */
export const STAGE_BEAM_LOOKS: readonly { readonly id: string; readonly label: string; readonly softness: number; readonly power: number; readonly beam: StageBeam }[] = [
  { id: "attic", label: "Dusty Attic", softness: 0.35, power: -0.8, beam: { density: 0.2, depth: 0.5, turbulence: 0.45, bleed: 0.15 } },
  { id: "cinema", label: "Sacred Cinema", softness: 0.22, power: 0, beam: { density: 0.28, depth: 0.65, turbulence: 0.1, bleed: 0.15 } },
  { id: "heaven", label: "Heaven Opens", softness: 0.48, power: 0.8, beam: { density: 0.36, depth: 0.85, turbulence: 0.2, bleed: 0.4 } },
  { id: "dream", label: "Dream", softness: 0.8, power: 0, beam: { density: 0.42, depth: 0.8, turbulence: 0.35, bleed: 0.75 } },
  { id: "haunted", label: "Haunted", softness: 0.4, power: 0.2, beam: { density: 0.6, depth: 0.6, turbulence: 0.9, bleed: 0.2, waver: 0.6 } },
];

/** Detail Light: the lights may be far too strong, and what they fall on still shows its drawing. From 0 to 1 unless it says otherwise. */
export interface StageDetailLight {
  /** Every light this many times doubled. */
  readonly power: number;
  /** How much of the drawing that the light took away comes back. */
  readonly rescue: number;
  /** How firmly bright parts are held below white. */
  readonly guard: number;
  /** The least light the room has. */
  readonly floor?: number;
  readonly shadow?: number;
  /** Brightness where the holding back starts. */
  readonly knee?: number;
  /** As bright as anything gets, 1 being white. Below 1 a lit wall keeps its plaster and colors, also under effects that brighten it further. */
  readonly top?: number;
  /** Size of the drawing that is kept, in pixels of a picture 1080 high. */
  readonly radius?: number;
  /** The most that comes back, in doublings. */
  readonly limit?: number;
  /** How much things keep their own color under colored light. */
  readonly keep?: number;
  /** How much of the light that was held back glows around instead, 0 to 2. */
  readonly glow?: number;
  /** Comes out of the dark with a hard hit, settles, and goes out again: this many seconds for the whole of it. 0 or left out: just stays. */
  readonly hit?: number;
}
export const STAGE_DETAIL: Required<StageDetailLight> = { power: 1.5, rescue: 0.72, guard: 0.8, floor: 0.18, shadow: 0.85, knee: 0.65, radius: 6, limit: 0.65, keep: 0.25, glow: 0.65, hit: 0, top: 1 };
export const STAGE_DETAIL_LOOKS: readonly { readonly id: string; readonly label: string; readonly light: StageDetailLight }[] = [
  { id: "plaster", label: "Kept Plaster", light: { power: 0, rescue: 0.7, guard: 1, floor: 0, knee: 0.3, radius: 8, shadow: 1, keep: 0, glow: 0, limit: 0.8, top: 0.72 } },
  { id: "museum", label: "Soft Museum", light: { power: 0.4, rescue: 0.45, guard: 0.68, floor: 0.35, knee: 0.75, radius: 5, shadow: 0.55, keep: 0.5, glow: 0.2, limit: 0.35, top: 0.66 } },
  { id: "cathedral", label: "Cathedral", light: { power: 1.5, rescue: 0.72, guard: 0.8, top: 0.7 } },
  { id: "interrogation", label: "Divine Interrogation", light: { power: 4.2, rescue: 0.95, guard: 1, floor: 0.06, knee: 0.48, radius: 9, shadow: 1, keep: 0.14, glow: 1.65, limit: 1.1 } },
];
/** The hit, over two seconds: time, how much of it there is, doublings, rescue, guard, glow. */
const CATHEDRAL_HIT = [[0, 0, -1, 0.72, 0.8, 0], [0.1, 1, 0.5, 0.72, 0.8, 0.25], [0.167, 1, 3.8, 0.92, 0.98, 1.3], [0.233, 1, 2.2, 0.85, 0.94, 0.9], [0.4, 1, 3, 0.9, 0.96, 1.05], [0.7, 1, 1.5, 0.72, 0.8, 0.65], [1.1, 0.85, 0.5, 0.7, 0.85, 0.3], [1.85, 0.85, 0.5, 0.7, 0.85, 0.3], [2, 0, 0, 0.72, 0.8, 0]] as const;

/** Detail Light at a moment, everything filled in, and how much light there is at all (`level`). */
export function stageDetailAt(stage: MotionStage, time: number): (Required<StageDetailLight> & { readonly level: number }) | null {
  if (!stage.detail) return null;
  const detail = { ...STAGE_DETAIL, ...stage.detail };
  if (!(detail.hit > 0)) return { ...detail, level: 1 };
  const at = (time / detail.hit) * 2, next = CATHEDRAL_HIT.findIndex((key) => key[0] > at);
  const [a, b] = next <= 0 ? [CATHEDRAL_HIT[CATHEDRAL_HIT.length - 1], CATHEDRAL_HIT[CATHEDRAL_HIT.length - 1]] : [CATHEDRAL_HIT[next - 1], CATHEDRAL_HIT[next]];
  const t = next <= 0 ? 1 : stageEase((at - a[0]) / (b[0] - a[0])), of = (i: number) => mix(a[i], b[i], t);
  // The hit is written around the ordinary strength; a stronger light makes the whole of it stronger.
  return { ...detail, level: of(1), power: of(2) + detail.power - STAGE_DETAIL.power, rescue: of(3), guard: of(4), glow: of(5) * (detail.glow / STAGE_DETAIL.glow) };
}

export interface StageDebris {
  readonly kind: "lines" | "shards" | "rain" | "dust" | "sparks";
  readonly amount: number;
  /** Units per second: towards the camera, or down for rain. For sparks: how many times a second they jump. */
  readonly speed: number;
  readonly colors: readonly string[];
}

/** What a ready-made scene was built from, so its simple controls can build it again. */
export interface StageRecipe {
  readonly cast: readonly string[];
  readonly pictures: readonly string[];
  readonly words: string;
  /** Empty: the scene's own colors. */
  readonly color: string;
  readonly every: number;
  readonly duration: number;
  /** 1 is as designed. */
  readonly light: number;
  readonly blur: number;
  readonly shake: number;
  /** Color of the letters, where the scene has its own. Empty: white. */
  readonly letters?: string;
  /** How many lines the words are split into. 0: as many as fit. */
  readonly lines?: number;
  /** One of `STAGE_LOOKS` of the scene. Empty: as designed. */
  readonly look?: string;
  /** One of `STAGE_DETAIL_LOOKS`. Empty: as designed. */
  readonly detail?: string;
  /** The light comes on like an old projector, or hits and settles again. */
  readonly opening?: boolean;
  /** For scenes made of pieces: times how many there are; when it happens, 0 to 1 through the scene; and where, in shares of the frame. */
  readonly pieces?: number;
  readonly moment?: number;
  readonly pointX?: number;
  readonly pointY?: number;
  /** As `MotionStage.wash`. */
  readonly wash?: number;
  /** One of `STAGE_CAMERA_MOVES`. Empty: the scene's own. */
  readonly camera?: string;
  /** Seconds between two hits. 0: on the beats in `beats`, or twice a second without any. */
  readonly tempo?: number;
  /** Beats of the music, in seconds from the start of the scene. */
  readonly beats?: readonly number[];
}
/** A new color for the whole room at every hit, with a short flash. */
export interface StageHits {
  readonly colors: readonly string[];
  /** Seconds, in order. */
  readonly times?: readonly number[];
  /** Or steadily, this many seconds apart. */
  readonly every?: number;
}

export interface MotionStage {
  readonly preset?: StagePresetId;
  readonly recipe?: StageRecipe;
  /** Changed by hand: building it again from the recipe would lose that. */
  readonly edited?: boolean;
  readonly seed: number;
  readonly background: string;
  /** 0 to 1. */
  readonly mist?: number;
  readonly mistColor?: string;
  readonly ambient?: number;
  readonly ambientColor?: string;
  readonly floor?: { readonly kind: "plain" | "mirror" | "tiles"; readonly color: string; readonly surface?: StageSurface; readonly relief?: number; readonly surfaceLook?: StageSurfaceLook };
  readonly items: readonly StageItem[];
  readonly lights: readonly StageLight[];
  readonly debris?: readonly StageDebris[];
  readonly camera: readonly StageCameraKey[];
  /** A move read off another video, on top of the camera's own: how the whole picture sits in the frame at each moment. */
  readonly path?: readonly StagePathKey[];
  /** 0 to 1: how much a hand-held camera wanders. */
  readonly shake?: number;
  /** 0 to 1. */
  readonly blur?: number;
  readonly glow?: number;
  readonly rays?: number;
  readonly raysFrom?: StageVector;
  /** 0 to 1: broad shafts of light hanging in the air below `raysFrom`. They grow with the distance to what the camera looks at. */
  readonly beams?: number;
  /** 0 to 1: the main light spills softly over everything, hangs as haze in front of what stands there, and never burns to flat white. */
  readonly wash?: number;
  /** Strong light keeps the drawing of what it falls on instead of burning it to white. Left out, it does. */
  readonly keepDrawing?: boolean;
  readonly detail?: StageDetailLight;
  readonly grain?: number;
  readonly vignette?: number;
  /** Turns of the color wheel per second for every light. */
  readonly rainbow?: number;
  /** Every light, the haze and flat words take the color of the last hit. */
  readonly hits?: StageHits;
  readonly pull?: StagePull;
}

export const STAGE_GEM_LOOKS: readonly { readonly id: string; readonly label: string; readonly gem: Partial<StageGem> }[] = [
  { id: "emerald", label: "Cut Emerald", gem: { clear: 0.55, glints: 0.8, facets: 8, bend: 2.27, fire: 1, tint: 1, reflect: 1, edge: 0, bounces: 3 } },
  { id: "crystal", label: "Clear Crystal", gem: { clear: 1, glints: 0.6, facets: 8, bend: 1.3, fire: 1.5, tint: 0.12, reflect: 0.8, edge: 0.1, bounces: 2 } },
  { id: "diamond", label: "Diamond Vision", gem: { clear: 0.25, glints: 1, facets: 8, bend: 2.4, fire: 2.6, tint: 0.05, reflect: 1.2, edge: 0.15, bounces: 3 } },
  { id: "prison", label: "Reality Prison", gem: { clear: 0, glints: 0.5, facets: 16, bend: 2.35, fire: 1.2, tint: 0.3, reflect: 2, edge: 0.5, bounces: 4 } },
  { id: "smooth", label: "Smooth Emerald", gem: { clear: 0.3, glints: 0.5, facets: 6, bend: 2, fire: 0.3, tint: 1, reflect: 0.7, edge: 0.1, bounces: 2, calm: 0.85, sweep: 1, sweepTime: 2.4 } },
];

/** 0 to 1, the same for the same numbers on every computer. */
export function stageRandom(seed: number, a: number, b = 0): number {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(a | 0, 0xc2b2ae35) ^ Math.imul(b | 0, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function stageEase(t: number, ease: StageEase = "smooth"): number {
  const x = Math.max(0, Math.min(1, t));
  switch (ease) {
    case "linear": return x;
    case "in": return x * x * x;
    case "out": return 1 - (1 - x) ** 3;
    case "hold": return x < 1 ? 0 : 1;
    default: return x * x * (3 - 2 * x);
  }
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const mixStage = (a: StageVector, b: StageVector, t: number): StageVector => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const apart = (a: StageVector, b: StageVector) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The frame a moment falls in. The tiny push keeps 0.1 s x 30 from landing just under 3. */
export const stageFrame = (time: number, frameRate: number) => Math.max(0, Math.floor(time * frameRate + 1e-4));

/** Which of `count` pictures shows. The order is shuffled and never shows one twice in a row. */
export function stagePick(count: number, step: number, seed: number): number {
  if (count < 2) return 0;
  const round = Math.floor(step / count), start = Math.floor(stageRandom(seed, 11) * count);
  const strides = Array.from({ length: count - 1 }, (_, i) => i + 1).filter((s) => gcd(s, count) === 1);
  const stride = strides[Math.floor(stageRandom(seed, 12) * strides.length)];
  return (start + stride * (step - round * count)) % count;
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** `x` and `y` are shares of the frame, to the right and down; `turn` is in degrees, clockwise. */
export interface StagePathKey { readonly time: number; readonly zoom?: number; readonly x?: number; readonly y?: number; readonly turn?: number }

export function stagePathAt(stage: MotionStage, time: number): Required<Omit<StagePathKey, "time">> | null {
  const keys = stage.path;
  if (!keys?.length) return null;
  const next = keys.findIndex((key) => key.time > time), b = keys[next < 0 ? keys.length - 1 : next], a = next < 0 ? b : keys[Math.max(0, next - 1)], t = a === b ? 0 : (time - a.time) / (b.time - a.time);
  return { zoom: Math.max(0.01, mix(a.zoom ?? 1, b.zoom ?? 1, t)), x: mix(a.x ?? 0, b.x ?? 0, t), y: mix(a.y ?? 0, b.y ?? 0, t), turn: mix(a.turn ?? 0, b.turn ?? 0, t) };
}

export interface StageCamera { readonly position: StageVector; readonly target: StageVector; readonly fov: number; readonly roll: number; readonly focus: number }

export function stageCameraAt(stage: MotionStage, time: number): StageCamera {
  const keys = [...stage.camera].sort((a, b) => a.time - b.time);
  const plain = (key: StageCameraKey): StageCamera => ({ position: key.position, target: key.target, fov: key.fov ?? 40, roll: key.roll ?? 0, focus: key.focus ?? apart(key.position, key.target) });
  if (!keys.length) return shaken(stage, time, { position: [0, 1.5, 7], target: [0, 1.2, 0], fov: 40, roll: 0, focus: 7 });
  const next = keys.findIndex((key) => key.time > time);
  if (next <= 0) return shaken(stage, time, plain(next === 0 ? keys[0] : keys[keys.length - 1]));
  const a = plain(keys[next - 1]), b = plain(keys[next]);
  const t = stageEase((time - keys[next - 1].time) / Math.max(1e-6, keys[next].time - keys[next - 1].time), keys[next].ease);
  return shaken(stage, time, { position: mixStage(a.position, b.position, t), target: mixStage(a.target, b.target, t), fov: mix(a.fov, b.fov, t), roll: mix(a.roll, b.roll, t), focus: mix(a.focus, b.focus, t) });
}

function shaken(stage: MotionStage, time: number, camera: StageCamera): StageCamera {
  const amount = stage.shake ?? 0;
  if (!amount) return camera;
  const wander = (salt: number) => {
    const at = stageRandom(stage.seed, salt, 7) * 6.283;
    return Math.sin(time * 1.7 + at) * 0.6 + Math.sin(time * 4.3 + at * 2.1) * 0.28 + Math.sin(time * 9.1 + at * 3.7) * 0.12;
  };
  const reach = amount * 0.03 * camera.focus;
  return { ...camera, position: [camera.position[0] + wander(1) * reach, camera.position[1] + wander(2) * reach * 0.6, camera.position[2]], roll: camera.roll + wander(3) * amount * 2 };
}

export function stageItemAt(stage: MotionStage, item: StageItem, time: number): { readonly position: StageVector; readonly rotation: StageVector } {
  const move = item.move, turn = item.rotation ?? [0, 0, 0];
  const at = stageRandom(stage.seed, item.id.length + Math.round(item.position[0] * 100), Math.round(item.position[2] * 100)) * 6.283;
  return {
    position: move ? mixStage(item.position, move.to, stageEase((time - move.start) / Math.max(1e-6, move.end - move.start), move.ease)) : item.position,
    rotation: [turn[0], turn[1], turn[2] + (item.sway ?? 0) * Math.sin(time * 2.2 + at)],
  };
}

/** The color of the room at a moment and how fresh it is: 1 right at the hit, soon 0. */
export function stageHitAt(stage: Pick<MotionStage, "hits">, time: number): { readonly color: string; readonly fresh: number } | null {
  const hits = stage.hits;
  if (!hits?.colors.length) return null;
  const at = time + 1e-4, every = Math.max(0.05, hits.every ?? 0.5);
  let count = 0, last = 0;
  if (hits.times?.length) for (const one of hits.times) { if (one > at) break; count++; last = one; }
  else { count = Math.floor(at / every); last = count * every; }
  return { color: hits.colors[count % hits.colors.length], fresh: count || !hits.times?.length ? Math.exp(-(at - last) * 7) : 0 };
}
/** What is left of a light at this frame, 0 to a bit over 1. */
export function stageLightAt(stage: MotionStage, index: number, frame: number): number {
  const light = stage.lights[index], flicker = light.flicker ?? 0;
  if (!flicker) return light.strength;
  const roll = stageRandom(stage.seed + index * 31, Math.floor(frame / Math.max(1, light.flickerEvery ?? 2)), 5);
  // Mostly bright, now and then nearly out, and sometimes far too bright.
  const level = roll < 0.34 ? 0.02 + roll * 0.7 : roll > 0.84 ? 1.7 + (roll - 0.84) * 6 : 0.55 + 0.7 * roll;
  return light.strength * mix(1, level, flicker);
}

export const STAGE_TYPE: Required<Omit<StageType, "enter" | "leave">> & Pick<StageType, "enter" | "leave"> = {
  shape: "crown", lines: 3, spacing: 1.05, shrink: 0.62, twist: 15, wave: 0.06, waveSpeed: 0.8, delay: 0.025, bevel: 0.018, side: "#a02040", edge: "#ffcb47", metal: 0.35, glow: 0.45, sparks: 35, sparkLife: 0.35, sparkFall: 2.4, spin: 0.06,
};
export const STAGE_TYPE_LOOKS: readonly { readonly id: string; readonly label: string; readonly bend: number; readonly depth: number; readonly type: StageType }[] = [
  { id: "inscription", label: "Classical Inscription", bend: 35, depth: 0.12, type: { lines: 1, side: "#5d5347", edge: "#fff1c9", metal: 0.2, glow: 0.12, sparks: 0, wave: 0, twist: 0 } },
  { id: "sermon", label: "Golden Sermon", bend: 85, depth: 0.3, type: {} },
  { id: "scripture", label: "Infinite Scripture", bend: 270, depth: 0.75, type: { shape: "tunnel", lines: 12, shrink: 1, glow: 0.8, sparks: 60 } },
];
/** The words at a moment, `depth` in stage units. `now` counts from when they start; `out` is 1 while they break up. */
export function stageTypeAt(item: StageItem, time: number): { readonly bend: number; readonly depth: number; readonly lines: number; readonly fall: number; readonly now: number; readonly out: number } {
  const type = { ...STAGE_TYPE, ...item.type }, bend = item.bend ?? 0, depth = item.depth ?? 0.3, lines = clamp(type.lines, 1, 30), now = time - (type.enter ?? 0);
  // Bend and thickness against where they settle, and how far the lines have spread: below 1 still the first one, above 1 too many.
  const keys: readonly (readonly [number, number, number, number])[] = [[0, 0, 0, 0], [0.15, 0.41, 0.55, 0], [0.3, 1.3, 1.45, 1], [0.5, 1.88, 2, 2], [0.75, 1, 1, 1]];
  let [, b, d, l] = keys[keys.length - 1];
  if (type.enter !== undefined && now < 0.75) {
    const next = Math.max(1, keys.findIndex(([at]) => at > now)), from = keys[next - 1], to = keys[next], k = stageEase(clamp((now - from[0]) / (to[0] - from[0]), 0, 1), "smooth");
    [b, d, l] = [1, 2, 3].map((i) => mix(from[i], to[i], k));
  }
  let fall = 0, out = 0;
  if (type.leave !== undefined && time > type.leave) {
    const k = clamp((time - type.leave) / 0.45, 0, 1), gone = stageEase(k, "in");
    out = k < 1 ? 1 : 0;
    if (type.shape === "collapse") fall = gone; else { b = mix(b, 3.06, gone); d = mix(d, 0.33, gone); l = mix(l, 0, gone); fall = clamp((k - 0.6) / 0.4, 0, 1); }
  }
  return { bend: clamp(bend * b, -720, 720), depth: depth * d, lines: clamp(l <= 1 ? mix(1, lines, l) : mix(lines, Math.max(lines, lines * 2), l - 1), 1, 30), fall, now, out };
}

/** How far a point of a bent item, `u` from -0.5 to 0.5 along its width, moves: x in widths, y in item heights, z in widths. */
export function stageBend(item: StageItem, u: number, time: number): StageVector {
  const a = ((item.bend ?? 0) * Math.PI) / 180;
  return [
    a ? Math.sin(a * u) / a : u,
    (item.arch ?? 0) * (1 - 4 * u * u) + (item.wave ?? 0) * Math.sin(u * 9.4 - time * 5),
    a ? (1 - Math.cos(a * u)) / Math.abs(a) : 0,
  ];
}
export const isBent = (item: StageItem) => !item.type && !!(item.bend || item.arch || item.wave);

export const STAGE_PRESETS = [
  { id: "projector-stage", label: "Projector Stage", description: "Cut-outs in a dark room with real shadows, and a new picture thrown over them every few frames", pictures: true, words: false },
  { id: "giant-and-watcher", label: "Giant and Watcher", description: "A small dark figure in front, and a huge glowing one rising out of the mist behind it", pictures: false, words: false },
  { id: "word-canyon", label: "Word Canyon", description: "The camera flies between huge letters with pictures inside them", pictures: true, words: true },
  { id: "disco-title", label: "Disco Title", description: "Words on a mirror floor of lit tiles while the room runs through the rainbow", pictures: false, words: true },
  { id: "bent-words", label: "Bent Words", description: "Thick white words with rainbow edges, curved around the camera and waving", pictures: true, words: true },
  { id: "deep-collage", label: "Deep Collage", description: "A cut-out, props and a painting at different depths, with a slow push and focus blur", pictures: true, words: false },
  { id: "glass-gem", label: "Glass Gem", description: "A big cut gem turns and glints, and the picture behind it bends inside", pictures: true, words: false },
  { id: "light-tunnel", label: "Light Tunnel", description: "Thin lines and debris rush past from one bright point", pictures: false, words: false },
  { id: "reality-accordion", label: "Reality Accordion", description: "The whole picture folds into paper panels and opens again as the next one on their backs", pictures: true, words: false },
  { id: "frame-anatomy", label: "Anatomy of a Frame", description: "A picture comes apart into hundreds of floating layers, and the camera flies between them before they close again", pictures: true, words: false },
  { id: "gravity-collapse", label: "Gravity Collapse", description: "Pictures, words and dust suddenly fall into a point you choose", pictures: true, words: true },
  { id: "impossible-room", label: "Impossible Room", description: "Walls, floors and ceilings fold open into the next room while the camera keeps moving", pictures: true, words: false },
  { id: "memory-carousel", label: "Memory Carousel", description: "Photos circle a person, and one after another comes forward and fills the screen", pictures: true, words: false },
  { id: "magnetic-alphabet", label: "Magnetic Alphabet", description: "Letters swarm, collide and snap together. Write FIRST / SECOND to turn one phrase into another", pictures: true, words: true },
  { id: "letter-flight", label: "Letter Flight", description: "The camera shoots through one giant word after another, with your clips playing inside the letters", pictures: true, words: true },
  { id: "mirror-stage", label: "Mirror Stage", description: "Chunky solid words on a wide black mirror, and the whole room changes color on every beat", pictures: false, words: true },
] as const;
export type StagePresetId = (typeof STAGE_PRESETS)[number]["id"];

export interface StageIngredients {
  /** Cut-outs with nothing around them, front to back. */
  readonly cast: readonly MotionAsset[];
  /** Whole pictures: thrown light, backdrops, what shows inside letters. */
  readonly pictures: readonly MotionAsset[];
  readonly words?: string;
  readonly color?: string;
  readonly seed: number;
  readonly duration: number;
  readonly width: number;
  readonly height: number;
  /** A new picture every this many frames. */
  readonly every?: number;
  /** Times the light, focus blur and camera shake of the scene; 1 is as designed. */
  readonly light?: number;
  readonly blur?: number;
  readonly shake?: number;
  readonly letters?: string;
  readonly lines?: number;
  readonly look?: string;
  readonly detail?: string;
  readonly opening?: boolean;
  readonly pieces?: number;
  readonly moment?: number;
  readonly pointX?: number;
  readonly pointY?: number;
  readonly wash?: number;
  readonly camera?: string;
  readonly tempo?: number;
  readonly beats?: readonly number[];
}

const shape = (asset: MotionAsset | undefined) => (asset?.width && asset.height ? asset.width / asset.height : undefined);

/** Other ways a ready-made scene can look. */
export const STAGE_LOOKS: Readonly<Partial<Record<StagePresetId, readonly { readonly id: string; readonly label: string }[]>>> = {
  "projector-stage": STAGE_BEAM_LOOKS,
  "glass-gem": STAGE_GEM_LOOKS,
  "bent-words": [...STAGE_TYPE_LOOKS, ...STAGE_TYPE_SHAPES.filter(({ id }) => id !== "crown" && id !== "tunnel")],
};
/** Gives a scene as designed one of its other looks. */
function dressed(stage: MotionStage, { look, detail: asked, opening, words = "", letters, color, duration, cast }: StageIngredients): MotionStage {
  // The projector lights plaster and drawings that must stay visible under it, however far it is turned up.
  const detail = asked || (stage.preset === "projector-stage" ? "plaster" : ""), lamp = STAGE_DETAIL_LOOKS.find(({ id }) => id === detail), beam = STAGE_BEAM_LOOKS.find(({ id }) => id === look), gem = STAGE_GEM_LOOKS.find(({ id }) => id === look);
  let next = lamp ? { ...stage, detail: { ...lamp.light, ...(opening && stage.preset !== "projector-stage" ? { hit: Math.min(2, duration) } : {}) } } : stage;
  if (stage.preset === "projector-stage") next = {
    ...next, ...(beam ? { rays: 0 } : {}),
    lights: next.lights.map((light, i) => (i ? light : { ...light, ...(beam ? { beam: beam.beam, softness: beam.softness, strength: light.strength * 2 ** beam.power } : {}), ...(opening ? { opening: 0 } : {}) })),
  };
  if (stage.preset === "glass-gem" && gem) next = { ...next, items: next.items.map((item) => (item.gem ? { ...item, gem: { ...item.gem, ...gem.gem } } : item)) };
  const type = STAGE_TYPE_LOOKS.find(({ id }) => id === look), form = STAGE_TYPE_SHAPES.find(({ id }) => id === look);
  if (stage.preset !== "bent-words" || (!type && !form)) return next;
  const said = words.trim().replace(/\s+/g, " ") || "LOOK", kind = type?.type.shape ?? form?.id ?? "crown", round = kind === "orbit" || kind === "tunnel", again = round ? 26 : kind === "spiral" ? 36 : 0;
  // Words that go all the way round are said again until the ring is full.
  const text = again ? `${said} `.repeat(Math.max(1, Math.round(again / (said.length + 1)))) : said, long = Math.max(4, text.trim().length);
  const item: StageItem = {
    id: "letters", name: said, words: text, look: "lit", color: letters || "#fff3d9", shadow: true,
    position: ({ crown: [0, -0.4, 0], orbit: [0, -0.2, -2.2], tunnel: [0, 0, 0], ribbon: [0, -0.4, 0], stairs: [0, -2.2, 1], spiral: [0, 1.6, -2.2], collapse: [0, -0.4, 0] } satisfies Record<string, StageVector>)[kind],
    height: { crown: Math.min(2.2, 13 / long), orbit: Math.min(1.5, 34 / long), tunnel: Math.min(1.2, 28 / long), ribbon: Math.min(2, 13.5 / long), stairs: Math.min(1.6, 17 / long), spiral: Math.min(1.2, 40 / long), collapse: Math.min(2.2, 13 / long) }[kind],
    bend: type?.bend ?? { crown: 85, orbit: 330, tunnel: 300, ribbon: 20, stairs: 0, spiral: 700, collapse: 85 }[kind], depth: type?.depth ?? 0.45, arch: round ? 0 : 0.2,
    type: { ...type?.type, shape: kind, ...(form && kind !== "collapse" ? { lines: 1 } : {}), ...(kind === "ribbon" ? { wave: 0.25, twist: 60 } : kind === "stairs" ? { wave: 0, twist: 0 } : {}), ...(color ? { edge: color, side: color } : {}), enter: 0, ...(kind === "collapse" ? { leave: Math.max(0.8, duration - 0.5) } : {}) },
  };
  return {
    ...next, items: [...next.items.flatMap((one) => (one.id === "backdrop" ? [{ ...one, height: one.height * 1.5, position: [0, one.position[1] - one.height * 0.25, one.position[2]] as StageVector }] : one.id.startsWith("cast-") && !round && cast.length > 0 ? [one] : [])), item], ambient: 0.35,
    ...(kind === "tunnel" ? { camera: [{ time: 0, position: [0, 0, 8] as StageVector, target: [0, 0, -4] as StageVector, fov: 52, focus: 8 }, { time: duration, position: [0.3, 0.1, 2.5] as StageVector, target: [0, 0, -9] as StageVector, fov: 56, roll: 8, focus: 7, ease: "in" as const }] } : {}),
    ...(kind === "orbit" ? { camera: [{ time: 0, position: [-1.5, 2.6, 9.5] as StageVector, target: [0, 0.2, -2] as StageVector, fov: 52, roll: -4, focus: 9 }, { time: duration, position: [1.5, 1.6, 8] as StageVector, target: [0, 0.2, -2] as StageVector, fov: 52, roll: 4, focus: 8, ease: "smooth" as const }] } : {}),
  };
}

/** Builds one of the ready-made scenes. Anything missing (no cut-out, no picture) is left out or replaced, never an error. */
export function buildStage(preset: StagePresetId, given: StageIngredients): MotionStage {
  const own = dressed(plainStage(preset, given), given), move = STAGE_CAMERA_MOVES.find(({ id }) => id === given.camera), stage = move ? { ...own, camera: move.path(own, given) } : own, light = given.light ?? 1, blur = given.blur ?? 1, shake = given.shake ?? 1;
  return {
    ...stage,
    lights: stage.lights.map((one) => ({ ...one, strength: one.strength * light })),
    blur: Math.min(1, (stage.blur ?? 0) * blur), shake: (stage.shake ?? 0) * shake,
    ...(given.wash ? { wash: Math.min(1, given.wash) } : {}),
    recipe: {
      cast: given.cast.map((asset) => asset.id), pictures: given.pictures.map((asset) => asset.id), words: given.words ?? "", color: given.color ?? "",
      every: Math.max(1, Math.round(given.every ?? 2)), duration: given.duration, light, blur, shake,
      letters: given.letters ?? "", lines: Math.max(0, Math.round(given.lines ?? 0)),
      ...(given.look ? { look: given.look } : {}), ...(given.detail ? { detail: given.detail } : {}), ...(given.opening ? { opening: true } : {}),
      ...(given.pieces !== undefined ? { pieces: given.pieces } : {}), ...(given.moment !== undefined ? { moment: given.moment } : {}), ...(given.pointX !== undefined ? { pointX: given.pointX } : {}), ...(given.pointY !== undefined ? { pointY: given.pointY } : {}), ...(given.wash ? { wash: given.wash } : {}),
      ...(given.camera ? { camera: given.camera } : {}), ...(given.tempo ? { tempo: given.tempo } : {}), ...(given.beats?.length ? { beats: given.beats } : {}),
    },
  };
}

function plainStage(preset: StagePresetId, given: StageIngredients): MotionStage {
  const { cast, pictures, seed, duration } = given;
  const words = (given.words ?? "").trim() || "LOOK", every = Math.max(1, Math.round(given.every ?? 2)), color = given.color;
  const roll = (n: number) => stageRandom(seed, n, 99), side = roll(1) < 0.5 ? -1 : 1;
  const wide = given.width / given.height;
  // A tall picture sees less to the sides, so the camera steps back to keep the same things in view.
  const back = Math.max(1, 1.5 / wide);
  const ids = pictures.map((asset) => asset.id);
  const stand = (asset: MotionAsset, index: number, at: StageVector, height: number, extra: Partial<StageItem> = {}): StageItem =>
    ({ id: `cast-${index}`, name: asset.name, assets: [asset.id], position: at, height, aspect: shape(asset), depth: 0.05, shadow: true, look: "lit", ...extra });
  const base = { preset, seed, grain: 0.35, vignette: 0.45, shake: 0.5 };

  if (preset in PIECE_SCENES) return PIECE_SCENES[preset as PieceSceneId](given, { base, words, every, side, wide, back, roll, stand });
  switch (preset) {
    case "projector-stage": {
      const spots: readonly StageVector[] = [[0, 0, 0], [-1.9, 0, -1.2], [2, 0, -1.5], [-3.7, 0, -2.8], [3.9, 0, -3], [0.6, 0, -3.6]];
      return {
        ...base, background: color ?? "#050506", mist: 0.25, mistColor: "#0b0d12", ambient: 0.05, floor: { kind: "plain", color: "#8a8784", surface: "planks", relief: 0.4 },
        items: [
          { id: "wall", name: "Wall", position: [0, -0.2, -5.4], height: 10, aspect: 3, look: "lit", color: "#8d8a86", shadow: false, surface: "plaster", relief: 0.7 },
          ...cast.slice(0, spots.length).map((asset, i) => stand(asset, i, [spots[i][0] * side, 0, spots[i][2]], 2.1 + roll(20 + i) * 0.35, { rotation: [0, -spots[i][0] * side * 5, 0] })),
        ],
        lights: [
          { color: "#ffffff", strength: 1900, position: [1.8 * side, 2.4, 8.5 * Math.min(back, 1.4)], target: [0, 1.7, -1.5], angle: 39, shadow: true, assets: ids, every, flicker: 0.85, flickerEvery: every, softness: 0.15 },
          { color: "#ffe2c0", strength: 90, position: [-4.5 * side, 5, 1], target: [0, 1, -1], angle: 34, shadow: true, flicker: 0.6, flickerEvery: 3 },
        ],
        debris: [{ kind: "dust", amount: 0.3, speed: 0.15, colors: ["#ffffff"] }],
        camera: [
          { time: 0, position: [-1.2 * side, 1.05, 4.5 * back], target: [-0.2 * side, 1.2, -0.6], fov: 38, focus: 4.6 * back },
          { time: duration, position: [0.9 * side, 1.4, 5.7 * back], target: [0.25 * side, 1.25, -0.8], fov: 38, focus: 5.8 * back, ease: "linear" },
        ],
        blur: 0.35, glow: 0.35, rays: 0.15, raysFrom: [2.6 * side, 8, -2.5], beams: 0.6, vignette: 0.8,
      };
    }
    case "giant-and-watcher": {
      const tone = color ?? ["#ff2a14", "#36ff6a", "#3a7bff", "#ff9a1f"][Math.floor(roll(2) * 4)];
      const giant = cast[cast.length - 1] ?? pictures[0], small = cast[0], rise = Math.min(1, duration * 0.6);
      return {
        ...base, background: "#030303", mist: 0.16, mistColor: tone, ambient: 0.05, ambientColor: tone, floor: { kind: "plain", color: "#141414" },
        items: [
          ...(giant ? [{ id: "giant", name: "Giant", assets: [giant.id], aspect: shape(giant), position: [0.4 * side, -7, -13] as StageVector, height: 13, look: "glow" as const, color: tone, strength: 2.4, shadow: false,
            move: { to: [0.4 * side, -1.8, -13] as StageVector, start: 0, end: rise, ease: "out" as const } }] : []),
          ...(small && (small !== giant || cast.length === 1) ? [stand(small, 0, [-0.62 * side, 0, 2.6], 1.35, { look: "shape", color: "#020202" })] : []),
        ],
        lights: [
          { color: tone, strength: 900, position: [0, 9, -15], target: [0, 0, 2], angle: 40, shadow: true, flicker: 0.8, flickerEvery: 2 },
          { color: tone, strength: 120, position: [0, 1.5, -7], target: [0, 5, -13], angle: 50, flicker: 0.8, flickerEvery: 2 },
        ],
        debris: [{ kind: "dust", amount: 0.5, speed: 0.4, colors: [tone] }],
        camera: [
          { time: 0, position: [0, 0.75, 6.4 * back], target: [0, 1.9, -4], fov: 44, focus: 7 * back },
          { time: duration, position: [0.25 * side, 0.85, 5.4 * back], target: [0, 2.2, -4], fov: 44, focus: 7 * back, ease: "linear" },
        ],
        blur: 0.15, glow: 0.8, rays: 0.55, raysFrom: [0.4 * side, 6, -13],
      };
    }
    case "word-canyon": {
      const letters = [...words.toUpperCase().replace(/\s+/g, " ")].filter((letter) => letter !== " ").slice(0, 14), step = 3.1;
      const deep = Math.max(1, letters.length - 1) * step;
      return {
        ...base, background: "#010102", mist: 0.22, mistColor: color ?? "#8fb0e8", ambient: 0.35, floor: { kind: "plain", color: "#0a0a0c" },
        items: [{ id: "end", name: "Light", words: "●", position: [0, 0.6, -deep - 34], height: 8, look: "glow", color: color ?? "#eaf1ff", strength: 9, shadow: false }, ...letters.map((letter, i): StageItem => {
          const to = i % 2 ? 1 : -1;
          return { id: `letter-${i}`, name: letter, words: letter, assets: ids.length ? [...ids.slice(i % ids.length), ...ids.slice(0, i % ids.length)] : undefined, every: every * 3,
            position: [to * side * (2.5 + roll(30 + i) * 0.5), -0.15, -i * step] as StageVector, rotation: [0, -to * side * 34, 0] as StageVector, height: 5.2, depth: 0.7, look: "glow" as const, strength: 0.95, color: ids.length ? "#ffffff" : color ?? "#e9eefc", shadow: false };
        })],
        lights: [{ color: "#ffffff", strength: 700, position: [0, 6, -deep - 9], target: [0, 1, 0], angle: 42, shadow: true }],
        debris: [{ kind: "dust", amount: 0.6, speed: 1.2, colors: ["#ffffff"] }],
        camera: [
          { time: 0, position: [0.5 * side, 1.4, 6.5 * back], target: [0, 2.2, -4], fov: 58, roll: 5 * side, focus: 7 },
          { time: duration, position: [-0.4 * side, 2.1, -deep + 1.5], target: [0.2 * side, 2.6, -deep - 9], fov: 66, roll: -6 * side, focus: 6, ease: "smooth" },
        ],
        blur: 0.3, glow: 0.5, rays: 0.95, raysFrom: [0, 4.6, -deep - 34], shake: 0.7,
      };
    }
    case "disco-title": {
      const rows = words.toUpperCase().split(/\s+/).reduce<string[]>((lines, word) => {
        const last = lines[lines.length - 1];
        if (last !== undefined && last.length + word.length < 9) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word);
        return lines;
      }, []).slice(0, 4);
      const tall = Math.min(1.5, 3.4 / rows.length, 7.4 / Math.max(...rows.map((row) => row.length)));
      const centre = Math.max(0.55, rows.length * tall * 0.5);
      return {
        ...base, background: "#050208", mist: 0.12, mistColor: "#5a3cff", ambient: 0.35, floor: { kind: "tiles", color: color ?? "#ffffff" },
        items: [
          ...rows.map((row, i) => ({ id: `row-${i}`, name: row, words: row, position: [0, 0.08 + (rows.length - 1 - i) * tall * 0.98, -i * 0.12] as StageVector, height: tall, depth: 0.5, look: "glow" as const, strength: 0.8, color: color ?? "#ffffff", shadow: false })),
          ...cast.slice(0, 2).map((asset, i) => stand(asset, i, [(i ? 3 : -3) * side, 0, -1.6], 2.3, { sway: 5 })),
        ],
        lights: [
          { color: "#ff40c0", strength: 240, position: [-5, 6, 3], target: [0, 0.8, -1], angle: 30, shadow: true, flicker: 0.4, flickerEvery: 4 },
          { color: "#40c0ff", strength: 240, position: [5, 6, 3], target: [0, 0.8, -1], angle: 30, flicker: 0.4, flickerEvery: 4 },
        ],
        debris: [{ kind: "dust", amount: 0.4, speed: 0.3, colors: ["#ffffff"] }],
        camera: [
          { time: 0, position: [-2.6 * side, 0.9, 7.4 * back], target: [0, centre, 0], fov: 40, roll: -4 * side },
          { time: duration, position: [2.4 * side, 1.7, 6 * back], target: [0, centre, 0], fov: 40, roll: 3 * side, ease: "linear" },
        ],
        blur: 0.2, glow: 0.45, rays: 0.12, raysFrom: [0, 2, -4], rainbow: 0.35,
      };
    }
    case "bent-words": {
      const split = (most: number) => words.split(/\s+/).reduce<string[]>((lines, word) => {
        const last = lines[lines.length - 1];
        if (last !== undefined && last.length + word.length < most) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word);
        return lines;
      }, []);
      const tallScreen = wide < 1;
      const wanted = Math.min(8, Math.max(0, Math.round(given.lines ?? 0)));
      let most = wanted ? 1 : tallScreen ? 6 : 13, rows = split(most);
      while (rows.length > (wanted || (tallScreen ? 5 : 3))) rows = split(++most);
      const long = Math.max(...rows.map((row) => row.length)), tall = Math.min(tallScreen ? 2.7 : 2.4, 14 / long), edge = color ? [color, "#ffffff", color] : ["#ff2fd0", "#ff2a3c", "#ffd21f", "#2fff7a", "#17e6ff", "#3a3cff"];
      return {
        ...base, background: "#020204", mist: 0.1, mistColor: "#101830", ambient: 0.3,
        items: [
          ...(ids.length ? [{ id: "backdrop", name: "Backdrop", assets: ids, every: every * 4, bend: 110, aspect: shape(pictures[0]), position: [0, -9.5, -9] as StageVector, height: Math.max(19, 31 * Math.max(1, wide / 1.78) / (shape(pictures[0]) ?? 1.78)), look: "glow" as const, strength: 0.3, shadow: false }] : []),
          ...cast.slice(0, 1).map((asset, i) => stand(asset, i, [0, -2.6, -2.2], 5.4, { sway: 1.5 })),
          ...rows.map((row, i): StageItem => ({ id: `row-${i}`, name: row, words: row, position: [0, (rows.length - 1) * tall * 0.6 - i * tall * 1.2 - tall * 0.5, 0], rotation: [0, 0, (i % 2 ? 2 : -2) * side], height: tall, depth: 0.8, edge, lean: [0, -0.2 * tall],
            bend: 95, arch: rows.length < 3 && i % 2 ? -0.22 : 0.3, wave: 0.09, look: "glow", strength: 0.92, color: given.letters || "#ffffff", shadow: false })),
        ],
        lights: [{ color: "#ffffff", strength: 160, position: [2 * side, 4, 6], target: [0, 0.4, -1.6], angle: 32 }, { color: edge[0], strength: 90, position: [-4 * side, 1, 1], target: [0, 0.4, -1.6], angle: 40, flicker: 0.6, flickerEvery: 2 }],
        debris: [{ kind: "dust", amount: 0.5, speed: 0.5, colors: ["#ffffff"] }, { kind: "sparks", amount: 0.5, speed: 12, colors: ["#ffffff"] }],
        camera: [
          { time: 0, position: [-3.4 * side, -2.4, 7.2 * back], target: [-0.2 * side, 0.1, 0], fov: 52, roll: -7 * side, focus: 7 * back },
          { time: duration, position: [2.6 * side, 2, 5.8 * back], target: [0.2 * side, 0, 0], fov: 56, roll: 5 * side, focus: 5.2 * back, ease: "smooth" },
        ],
        blur: 0.2, glow: 0.22, rays: 0.12, raysFrom: [0, 5, -8],
      };
    }
    case "glass-gem": {
      const tone = color ?? "#17b56c", height = 1.9;
      return {
        ...base, background: "#04070a", mist: 0.06, mistColor: "#101a22", ambient: 0.35,
        items: [
          ...(ids.length ? [{ id: "backdrop", name: "Backdrop", assets: ids, every: every * 6, aspect: shape(pictures[0]), position: [0, -7, -9] as StageVector, height: Math.max(17, 26 * Math.max(1, wide / 1.78) / (shape(pictures[0]) ?? 1.78)), look: "glow" as const, strength: 0.6, shadow: false }] : []),
          ...cast.slice(0, 4).map((asset, i) => stand(asset, i, [(i % 2 ? -1 : 1) * side * (2.7 + Math.floor(i / 2) * 1.5), -0.2, -1.5 - i * 0.8], 2.4, { sway: 2 })),
          { id: "gem", name: "Gem", position: [0, 0, 0], height, rotation: [10, 0, -9 * side], look: "glow", color: tone, shadow: false, gem: { spin: 0.22, clear: 0.55, glints: 0.8 } },
        ],
        lights: [{ color: "#ffffff", strength: 160, position: [3 * side, 5, 6], target: [0, 1, -1], angle: 36, shadow: true }, { color: tone, strength: 90, position: [0, 1, 1], target: [0, 1, -6], angle: 60 }],
        debris: [{ kind: "dust", amount: 0.4, speed: 0.4, colors: ["#ffffff", tone] }],
        camera: [
          { time: 0, position: [-1.1 * side, 1.9, 7.4 * back], target: [0, height * 0.5, 0], fov: 36 },
          { time: duration, position: [0.8 * side, 1.4, 5.2 * back], target: [0, height * 0.52, 0], fov: 36, ease: "linear" },
        ],
        blur: 0.35, glow: 0.5, rays: 0.1, raysFrom: [2 * side, 5, -8],
      };
    }
    case "light-tunnel": {
      const tones = color ? [color, "#ffffff"] : ["#ffffff", "#8fd3ff", "#ff5a3c"];
      return {
        ...base, background: "#000000", mist: 0.2, mistColor: "#0a1020", ambient: 0.3,
        items: [
          { id: "end", name: "Light", words: "●", position: [0, -1.5, -58], height: 6, look: "glow", color: "#ffffff", strength: 6, shadow: false },
          ...cast.slice(0, 1).map((asset, i) => stand(asset, i, [0, -1.15, -7], 2.3, { sway: 7, move: { to: [0, -1.1, -2.2], start: 0, end: duration, ease: "in" } })),
        ],
        lights: [{ color: "#ffffff", strength: 300, position: [0, 1, -20], target: [0, 0, 0], angle: 45 }, { color: tones[0], strength: 40, position: [2 * side, 2, 4], target: [0, 0, -5], angle: 40, flicker: 0.7, flickerEvery: 2 }],
        debris: [{ kind: "lines", amount: 1, speed: 46, colors: tones }, { kind: "shards", amount: 0.5, speed: 15, colors: ["#ffffff", "#101010"] }],
        camera: [{ time: 0, position: [0, 0, 4 * back], target: [0, 0, -30], fov: 62, focus: 9, roll: 0 }, { time: duration, position: [0, 0, 3 * back], target: [0, 0, -30], fov: 78, focus: 7, roll: 28 * side, ease: "in" }],
        blur: 0.2, glow: 1, rays: 0.8, raysFrom: [0, 0, -58], shake: 0.9,
      };
    }
    default: {
      const hero = cast[0], props = cast.slice(1, 6), painting = pictures[0];
      return {
        ...base, background: color ?? "#1b1712", mist: 0.18, mistColor: "#d9c7a0", ambient: 0.55,
        items: [
          ...(painting ? [{ id: "painting", name: painting.name, assets: ids.slice(0, 1), aspect: shape(painting), position: [0, -6, -9] as StageVector, height: Math.max(15, 24 * Math.max(1, wide / 1.78) / (shape(painting) ?? 1.78)), look: "glow" as const, strength: 0.75, shadow: false }] : []),
          ...(hero ? [stand(hero, 0, [0.3 * side, -0.5, 0], 2.7, { sway: 1.2 })] : []),
          ...props.map((asset, i) => {
            const to = (i % 2 ? 1 : -1) * side, near = i % 3 === 2;
            return stand(asset, i + 1, near ? [to * 1.7, -0.7, 2.7] : [to * (1.9 + i * 0.5), -0.3 + roll(40 + i) * 0.9, -1.8 - i * 1.1], near ? 1.3 : 1.6 + roll(50 + i), { rotation: [0, -to * 12, to * 6], sway: 3 });
          }),
        ],
        lights: [
          { color: "#fff0d8", strength: 90, position: [3 * side, 5, 6], target: [0, 1, -1], angle: 36, shadow: true },
          { color: "#9fc4ff", strength: 40, position: [-4 * side, 3, -2], target: [0, 1, 0], angle: 45 },
        ],
        debris: [{ kind: "dust", amount: 0.4, speed: 0.2, colors: ["#fff3d0"] }],
        camera: [
          { time: 0, position: [-0.7 * side, 1.1, 6.6 * back], target: [0, 1, -1], fov: 36, focus: 9 * back },
          { time: Math.min(1.2, duration * 0.4), position: [-0.4 * side, 1.05, 6 * back], target: [0, 1, -1], fov: 36, focus: 6 * back, ease: "smooth" },
          { time: duration, position: [0.6 * side, 0.95, 4.6 * back], target: [0.1 * side, 1, -1], fov: 36, focus: 4.6 * back, ease: "linear" },
        ],
        blur: 0.8, glow: 0.35, rays: 0.2, raysFrom: [2 * side, 5, -8],
      };
    }
  }
}

/** The scene goes on for as long as its clip does, in seconds: after its last key the camera stays where it is. */
const STAGE_LENGTH = 3600;

/** A whole scene ready for the timeline. */
export function createStageComposition(preset: StagePresetId, given: StageIngredients & { readonly frameRate: number; readonly name?: string }): MotionComposition {
  const label = given.name ?? STAGE_PRESETS.find((one) => one.id === preset)?.label ?? "3D scene";
  // Written out here, not made by motionEngine: that file brings every motion shader with it, and the timeline needs this one.
  const now = Date.now();
  const composition: MotionComposition = {
    id: `motion-${crypto.randomUUID()}`, name: label, width: given.width, height: given.height, frameRate: given.frameRate, duration: given.duration,
    backgroundColor: "#000000", layers: [], assets: [], variables: [], markers: [], guides: [], createdAt: now, modifiedAt: now,
  };
  const layer = createMotionScene3DLayer({ id: `${composition.id}-stage`, name: label, duration: given.duration, compositionWidth: given.width, compositionHeight: given.height, width: given.width, height: given.height, object: { kind: "plane" } });
  return {
    ...composition,
    assets: [...new Map([...given.cast, ...given.pictures].map((asset) => [asset.id, asset])).values()],
    layers: [{ ...layer, duration: STAGE_LENGTH, stage: buildStage(preset, given) }],
  };
}

/** A small scene to build on by hand: words on a floor, a warm and a cool light, and a camera that comes a little closer. */
export function starterStage(words: string): MotionStage {
  return {
    seed: 1, edited: true, background: "#0b0d14", ambient: 0.35, floor: { kind: "mirror", color: "#14161f" }, glow: 0.4, vignette: 0.3,
    items: [{ id: "words", words, position: [0, 0, 0], height: 1.1, depth: 0.25, look: "lit", color: "#ffffff", shadow: true }],
    lights: [
      { color: "#ffd9a8", strength: 90, position: [-4, 5, 5], target: [0, 0.6, 0], angle: 32, shadow: true },
      { color: "#7fb4ff", strength: 70, position: [5, 4, 2], target: [0, 0.6, 0], angle: 38 },
    ],
    camera: [{ time: 0, position: [0, 1.4, 8], target: [0, 0.7, 0], fov: 38 }, { time: 4, position: [0.8, 1.3, 6.5], target: [0, 0.7, 0], fov: 38, ease: "smooth" }],
  };
}

/** Every picture a stage shows, wherever it is used: on items, on the pages of a sheet, thrown by lights. */
export function stageAssetIds(stage: Pick<MotionStage, "items" | "lights">): string[] {
  return [...new Set([...stage.items.flatMap((item) => [...(item.assets ?? []), ...((item.sheet?.kind === "fold" && item.sheet.pages) || [])]), ...stage.lights.flatMap((light) => light.assets ?? [])])];
}

/** The stage of a scene, when it has one. */
export function stageOf(composition: MotionComposition): MotionStage | null {
  for (const layer of composition.layers) if (layer.type === "scene3d" && layer.stage) return layer.stage;
  return null;
}

export type StageChange = Partial<Omit<StageRecipe, "cast" | "pictures">> & {
  readonly preset?: StagePresetId;
  readonly seed?: number;
  readonly cast?: readonly MotionAsset[];
  readonly pictures?: readonly MotionAsset[];
};

/** Builds a ready-made scene again with something changed: other words, another color, another draw of the dice. */
export function rebuildStage(composition: MotionComposition, change: StageChange): MotionComposition {
  const stage = stageOf(composition), recipe = stage?.recipe, preset = change.preset ?? stage?.preset;
  if (!stage || !recipe || !preset) return composition;
  const known = (ids: readonly string[]) => ids.flatMap((id) => composition.assets.find((asset) => asset.id === id) ?? []);
  const cast = change.cast ?? known(recipe.cast), pictures = change.pictures ?? known(recipe.pictures), duration = change.duration ?? recipe.duration;
  const next = buildStage(preset, { ...recipe, ...change, color: (change.color ?? recipe.color) || undefined, cast, pictures, duration, seed: change.seed ?? stage.seed, width: composition.width, height: composition.height });
  return {
    ...composition, duration,
    assets: [...new Map([...composition.assets.filter((asset) => composition.layers.some((layer) => "assetId" in layer && layer.assetId === asset.id)), ...cast, ...pictures].map((asset) => [asset.id, asset])).values()],
    layers: composition.layers.map((layer) => (layer.type === "scene3d" && layer.stage ? { ...layer, stage: next } : layer)),
  };
}
