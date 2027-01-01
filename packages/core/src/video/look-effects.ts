/**
 * The second effects pack: light, film and television, special cameras, mirrors, water, drawings, and two that repair.
 * They share the drawing code of the Hyperjumper Style effects (hyper-effects.ts and hyper-effect-shaders.ts run them);
 * each one is whole in its own file, with the processor and the graphics card version side by side.
 */
import type { HyperParts } from "./hyper-parts";
import { LOOK_FILM, LOOK_KALEIDO, LOOK_PHOTO, LOOK_SHAKE, LOOK_TV, LOOK_VIEW, LOOK_WATER } from "./look-camera";
import { LOOK_CLEAN, LOOK_DRAWN, LOOK_SKIN } from "./look-drawn";
import { LOOK_LIMB } from "./look-limb";
import { LOOK_FLASH, LOOK_GLINTS, LOOK_GLOW, LOOK_LEAK, LOOK_SPECKS } from "./look-light";
import { LOOK_LIGHTNING, LOOK_TUNNEL } from "./look-rush";
import { LOOK_MATCH } from "./look-match";
import { LOOK_BARS, LOOK_BLOCKS, LOOK_GLOW_LINE, LOOK_HEAT, LOOK_LINES } from "./look-signal";
import { LOOK_WEATHER } from "./look-weather";
import type { ProEffectCategory } from "./pro-effects";

export const LOOK_EFFECT_TYPES = [
  "look-flash", "look-glints", "look-specks", "look-glow", "look-leak", "look-shake", "look-kaleido", "look-film", "look-tv", "look-view", "look-water", "look-drawn", "look-clean", "look-skin", "look-photo", "look-weather", "look-limb", "look-tunnel", "look-lightning",
  "look-heat", "look-lines", "look-bars", "look-blocks", "look-line", "look-match",
] as const;
export type LookEffectType = (typeof LOOK_EFFECT_TYPES)[number];
const SET: ReadonlySet<string> = new Set(LOOK_EFFECT_TYPES);
export const isLookEffectType = (type: string): type is LookEffectType => SET.has(type);

export const LOOK: Readonly<Record<LookEffectType, HyperParts & { readonly category: ProEffectCategory }>> = {
  "look-flash": { ...LOOK_FLASH, category: "Light" }, "look-glints": { ...LOOK_GLINTS, category: "Light" }, "look-specks": { ...LOOK_SPECKS, category: "Light" }, "look-glow": { ...LOOK_GLOW, category: "Light" }, "look-leak": { ...LOOK_LEAK, category: "Light" }, "look-weather": { ...LOOK_WEATHER, category: "Light" },
  "look-shake": { ...LOOK_SHAKE, category: "Distort" }, "look-kaleido": { ...LOOK_KALEIDO, category: "Distort" }, "look-water": { ...LOOK_WATER, category: "Distort" }, "look-limb": { ...LOOK_LIMB, category: "Distort" }, "look-tunnel": { ...LOOK_TUNNEL, category: "Distort" }, "look-lightning": { ...LOOK_LIGHTNING, category: "Light" },
  "look-match": { ...LOOK_MATCH, category: "Stylize" }, "look-heat": { ...LOOK_HEAT, category: "Stylize" }, "look-lines": { ...LOOK_LINES, category: "Film and TV" }, "look-bars": { ...LOOK_BARS, category: "Light" }, "look-blocks": { ...LOOK_BLOCKS, category: "Film and TV" }, "look-line": { ...LOOK_GLOW_LINE, category: "Light" },
  "look-film": { ...LOOK_FILM, category: "Film and TV" }, "look-tv": { ...LOOK_TV, category: "Film and TV" }, "look-view": { ...LOOK_VIEW, category: "Film and TV" },
  "look-drawn": { ...LOOK_DRAWN, category: "Stylize" }, "look-photo": { ...LOOK_PHOTO, category: "Stylize" }, "look-clean": { ...LOOK_CLEAN, category: "Repair" }, "look-skin": { ...LOOK_SKIN, category: "Repair" },
};

/** These move the picture itself, so the see-through parts of a title or a cut-out move along. */
export const LOOK_MOVES: readonly LookEffectType[] = ["look-shake", "look-kaleido", "look-water", "look-limb", "look-tunnel"];

type Preset = { readonly id: string; readonly type: LookEffectType; readonly label: string; readonly description: string; readonly params: Record<string, number | string | boolean> };
const preset = (type: LookEffectType, id: string, label: string, description: string, params: Preset["params"]): Preset => ({ id: `look-${id}`, type, label, description, params });
export const LOOK_PRESETS: readonly Preset[] = [
  preset("look-flash", "flash-warm", "Flash: Camera Flash", "One quick white flash", { long: 0.3, tintR: 255, tintG: 255, tintB: 255 }),
  preset("look-flash", "flash-pulse", "Flash: Pulse", "A soft warm pulse every second", { amount: 45, long: 0.9, every: 1 }),
  preset("look-glints", "glints-cross", "Glints: Night Lights", "Six-pointed stars with a touch of color", { points: 6, long: 200, rainbow: 45, angle: 30 }),
  preset("look-glints", "glints-streak", "Glints: Wide Streaks", "One long blue line through every light", { points: 2, long: 520, angle: 0, twinkle: 10, tintR: 110, tintG: 170, tintB: 255, power: 220 }),
  preset("look-specks", "specks-gold", "Specks: Golden Dust", "Many tiny golden lights", { size: 22, many: 60, speed: 0.4, otherR: 255, otherG: 235, otherB: 190 }),
  preset("look-specks", "specks-party", "Specks: Party", "Big pink and blue lights", { size: 170, many: 50, speed: 1.1, tintR: 255, tintG: 70, tintB: 170, otherR: 60, otherG: 140, otherB: 255 }),
  preset("look-glow", "glow-dream", "Glow: Dream", "Everything is a little too bright and soft", { level: 20, size: 320, power: 90 }),
  preset("look-leak", "leak-pink", "Leak: Pink Dusk", "Pink and orange light from the right", { side: "right", size: 80, tintR: 255, tintG: 60, tintB: 120, heartR: 255, heartG: 190, heartB: 120 }),
  preset("look-shake", "shake-quake", "Shake: Earthquake", "The ground does not stop moving", { long: 0, move: 4, spin: 1.5, zoom: 4, rate: 11 }),
  preset("look-shake", "shake-punch", "Shake: Heavy Punch", "One hard blow with a big jump closer", { long: 0.45, move: 14, spin: 9, zoom: 45 }),
  preset("look-shake", "shake-hand", "Shake: Handheld", "As if the camera was held in the hand", { long: 0, move: 1.6, spin: 0.8, zoom: 2, rate: 2, blur: 20 }),
  preset("look-shake", "shake-jolts", "Shake: Jolts", "Small hard jumps in place, turn and size that never glide", { long: 0, move: 3, spin: 1.6, zoom: 7, rate: 15, blur: 0, steps: true }),
  preset("look-tunnel", "tunnel-warp", "Fly Through: Light Speed", "Nothing but long streaks of the picture's own colors", { stretch: 97, speed: 2.6, twist: 0, blur: 90 }),
  preset("look-tunnel", "tunnel-drain", "Fly Through: Down the Drain", "The picture winds itself up and runs away into the middle", { stretch: 45, speed: -1.2, twist: 150, dark: 70 }),
  preset("look-lightning", "lightning-storm", "Lightning: Storm", "Four wild bolts at once", { bolts: 4, branches: 6, rate: 20, light: 70, thick: 0.6 }),
  preset("look-lightning", "lightning-spark", "Lightning: Electric Arc", "A thin arc that jumps across the frame", { fromX: 8, fromY: 55, toX: 92, toY: 45, branches: 1, rate: 30, thick: 0.25, rough: 30, light: 0 }),
  preset("look-tunnel", "tunnel-debris", "Fly Through: Debris", "Glowing bits race past faster than the walls", { bits: 55, speed: 1.2, bitSpeed: 220 }),
  preset("look-lightning", "lightning-cable", "Lightning: Loose Cable", "Soft curling strands in blue and violet", { rough: 4, curl: 75, bolts: 3, branches: 3, outer: 80, thick: 0.6, glow: 75 }),
  preset("look-match", "match-signal", "Look: Deep Blue", "Dark, with cold blue light", { look: "signal" }),
  preset("look-match", "match-theater", "Look: Old Theater", "Pale green like an old stage film", { look: "theater" }),
  preset("look-match", "match-toxic", "Look: Toxic Night", "Black and green with yellow light", { look: "toxic" }),
  preset("look-match", "match-dusk", "Look: Violet Dusk", "Violet shadows and peach-colored light", { look: "dusk" }),
  preset("look-match", "match-print", "Look: Black Print", "Hard black and white, like a photocopy", { look: "print", light: 95, glow: 10 }),
  preset("look-match", "match-memory", "Look: Faded Memory", "Soft and pale, like an old family photo", { look: "memory", texture: 70 }),
  preset("look-heat", "heat-sun", "Heat Map: Burning Sun", "Everything bright burns out in white and yellow", { heat: 72, glow: 75, detail: 45, grain: 25 }),
  preset("look-heat", "heat-ice", "Heat Map: Ice", "Black, deep blue and white", { palette: "ice", glow: 50 }),
  preset("look-heat", "heat-toxic", "Heat Map: Toxic", "Poisonous greens", { palette: "toxic", glow: 60, detail: 40 }),
  preset("look-lines", "lines-flash", "Lines: Signal Breaks", "Green and blue lines flash in the dark parts, a frame at a time", { where: "patches", reach: 60, often: 35, hue: 130, spread: 45, seed: 43 }),
  preset("look-lines", "lines-wash", "Lines: Cyan and Pink", "A flat cyan and pink picture with fine lines in it", { wash: 85, darks: false, hue: 200, spread: 20 }),
  preset("look-lines", "lines-violet", "Lines: Violet Edge", "Violet lines creep in from the right", { where: "right", reach: 35, hue: 285, spread: 25, wash: 20, oneR: 184, oneG: 76, oneB: 242, twoR: 242, twoG: 115, twoB: 230 }),
  preset("look-bars", "bars-drift", "Light Bars: Slow Drift", "Two soft bars, teal and violet", { many: 2, size: 22, soft: 60, speed: 0.12 }),
  preset("look-bars", "bars-scan", "Light Bars: Scanner", "Teal and violet take turns, fast", { many: 4, size: 12, speed: 1.8, turns: true }),
  preset("look-blocks", "blocks-left", "Color Blocks: Left Edge", "Blurred blocks jump along the left side", { where: "left", reach: 30 }),
  preset("look-blocks", "blocks-haze", "Color Blocks: Haze", "Big and so soft that only patches of color are left", { size: 220, soft: 190, many: 9, rate: 4 }),
  preset("look-line", "line-tangle", "Glow Line: Tangle", "More and more loops, until the frame is full of them", { many: 6, over: 1.2, size: 130 }),
  preset("look-line", "line-arch", "Glow Line: Arch", "One line rises and comes down again", { shape: "arch", many: 1, over: 0.35, thick: 130 }),
  preset("look-line", "line-beams", "Glow Line: Beams", "Bright beams fan out and get wider", { shape: "beam", many: 2, over: 0.15, centerX: 42, centerY: 30, angle: 22, thick: 420, widen: 260, tintR: 140, tintG: 204, tintB: 255 }),
  preset("look-kaleido", "kaleido-tiles", "Mirrors: Endless Tiles", "The shot again and again, mirrored", { kind: "tiles", many: 6 }),
  preset("look-kaleido", "kaleido-tunnel", "Mirrors: Endless Tunnel", "The shot inside itself, growing for ever", { kind: "tunnel", many: 8, speed: 0.8 }),
  preset("look-film", "film-aged", "Film: Aged", "Faded colors, dust and scratches", { tone: "faded", grain: 55, dust: 45, scratches: 40, wobble: 35, flicker: 35, edges: 50 }),
  preset("look-film", "film-super8", "Film: Super 8", "A warm home film from the seventies", { tone: "faded", grain: 85, halo: 70, dust: 25, scratches: 15, wobble: 60, flicker: 30, edges: 80, rate: 18 }),
  preset("look-film", "film-silent", "Film: Silent Movie", "Black and white with everything that breaks", { tone: "gray", grain: 80, halo: 20, dust: 75, scratches: 70, wobble: 80, flicker: 75, edges: 85, rate: 16 }),
  preset("look-tv", "tv-broken", "TV: No Signal", "Rolling, torn and full of snow", { snow: 60, tear: 90, roll: 0.35, gray: 60 }),
  preset("look-tv", "tv-eighties", "TV: Eighties", "A color television with soft lines", { gray: 0, snow: 10, tear: 4, lines: 55, ghost: 15 }),
  preset("look-view", "view-heat", "Camera: Heat", "Warm is yellow, cold is blue", { kind: "heat", noise: 15, lines: 10 }),
  preset("look-view", "view-xray", "Camera: X-ray", "Light and dark change places in cold blue", { kind: "xray", lines: 8, noise: 20 }),
  preset("look-view", "view-security", "Camera: Security", "A cheap camera in the corner of a shop", { kind: "security", noise: 45 }),
  preset("look-view", "view-finder", "Camera: Viewfinder", "The marks of a camcorder, with a blinking red light", { kind: "plain", marks: "finder", noise: 10, lines: 0, edges: 25 }),
  preset("look-water", "water-heat", "Water: Hot Air", "The air shimmers over a hot road", { kind: "heat" }),
  preset("look-water", "water-rain", "Water: Rain on Glass", "Drops run down a window in front of the shot", { kind: "rain" }),
  preset("look-water", "water-blocks", "Water: Glass Blocks", "Seen through a wall of thick glass", { kind: "blocks" }),
  preset("look-drawn", "drawn-pencil", "Drawn: Pencil", "A gray pencil drawing that is redrawn all the time", { kind: "pencil", color: 0, rate: 8 }),
  preset("look-drawn", "drawn-paint", "Drawn: Oil Painting", "Broad flat dabs of paint on cloth", { kind: "paint", size: 140 }),
  preset("look-drawn", "drawn-ink", "Drawn: Ink", "Only black and white", { kind: "ink", color: 0 }),
  preset("look-weather", "weather-embers", "Weather: Embers", "Glowing sparks rise from a fire below the shot", { kind: "embers", many: 55 }),
  preset("look-weather", "weather-smoke", "Weather: Smoke", "Thick gray smoke rises", { kind: "smoke", many: 45, tintR: 170, tintG: 172, tintB: 178 }),
  preset("look-weather", "weather-fog", "Weather: Fog", "Low fog drifts by", { kind: "fog", many: 55 }),
  preset("look-weather", "weather-snow", "Weather: Snow", "Soft flakes, near and far", { kind: "snow", many: 60 }),
  preset("look-weather", "weather-storm", "Weather: Rainstorm", "Hard rain blown by the wind", { kind: "rain", many: 90, wind: 60, speed: 1.3 }),
  preset("look-weather", "weather-inferno", "Weather: Inferno", "The whole shot is in flames", { kind: "fire", many: 95, size: 130, speed: 1.2 }),
  preset("look-limb", "limb-wave", "Limb: Wave", "Waves hello, again and again", { handX: 74, handY: 18, wave: 24, speed: 1.6 }),
  preset("look-limb", "limb-rubber", "Limb: Rubber Arm", "Stretches far beyond its own length", { handX: 95, handY: 8, wave: 0 }),
  preset("look-limb", "limb-noodle", "Limb: Noodle", "Hangs in a loose loop and swings", { handX: 58, handY: 62, wave: 35, speed: 0.6 }),
  preset("look-photo", "photo-holiday", "Photo: Holiday Print", "Smaller, more turned, on a bright background", { size: 58, turn: 8, border: 4, dark: 10, blur: 70 }),
  preset("look-clean", "clean-dark", "Clean Up: Dark Footage", "Strong, for shots made at night", { amount: 90, near: 60, color: 100, size: 9 }),
  preset("look-skin", "skin-natural", "Skin: Natural", "Hardly visible", { amount: 40, texture: 60, size: 10 }),
  preset("look-skin", "skin-studio", "Skin: Studio", "Soft and a little brighter", { amount: 80, texture: 25, size: 18, light: 30 }),
];
