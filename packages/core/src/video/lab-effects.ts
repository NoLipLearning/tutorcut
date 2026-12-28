/**
 * The "Effects Lab" effects: time, liquid, shadow, plaster and sound. They plug into the pro effects library like the
 * Hyperjumper ones, and keep the same rules: everything is a pure function of the settings, the seed and the clip's own
 * time, so the preview, the export and a second export are the same picture.
 *
 *  - LAB_EFFECT_SPECS: labels, ranges and defaults. `amount` is the Strength dial of every one; 0 changes nothing.
 *  - labEffectUniforms: the one mapping from settings to the numbers both paths draw with.
 *  - applyLabEffect: the CPU version, line for line the GLSL in lab-effect-shaders.ts. Change the two together.
 *
 * Some of them need more than the picture at hand: other moments of the clip, or where the person is. lab-pictures.ts
 * collects those into one sheet (see LabSheet); without a sheet an effect draws what it can from the picture alone.
 */
import { hyperKit, type HyperUniforms } from "./hyper-effects";
import type { ProEffectParamSpec, ProEffectSpec, ResolvedProParams } from "./pro-effects";
import { readSoundPeaks } from "./lab-sound";
import { LAB_EFFECT_TYPES, labNeedsMoments, type LabEffectType } from "./lab-types";

const { num, strength, point, rgb, toggle, choice, seeded, seedOf, timeOf, colorOf, hash, noise, clamp, mix, fract, smooth, luma, softPx, GOLDEN, TAU } = hyperKit;

export { LAB_EFFECT_TYPES, isLabEffectType, type LabEffectType } from "./lab-types";

const spec = (type: LabEffectType, label: string, description: string, params: readonly ProEffectParamSpec[]): ProEffectSpec =>
  ({ type, label, description, category: "Hyperjumper", params });
/** How far a reveal has come: by itself over some seconds, times the Spread dial, which can have keys. */
const spreading = (over: number): readonly ProEffectParamSpec[] => [
  num("grow", "Spreads over", 0, 20, 0.1, over, "s"), num("spread", "Spread", 0, 100, 1, 100, "%"), num("start", "Starts after", 0, 60, 0.1, 0, "s"),
];
const spot = (x: number, y: number, w: number, h: number): readonly ProEffectParamSpec[] =>
  [...point(x, y), num("width", "Width", 1, 200, 0.5, w, "%"), num("height", "Height", 1, 200, 0.5, h, "%"), num("edge", "Soft edge", 0, 100, 1, 30, "%")];

/** Most pictures of the clip one frame may need, its own included. */
export const LAB_MAX_CELLS = 13;
export const LAB_MAX_RINGS = 16;

export const LAB_EFFECT_SPECS: Readonly<Record<LabEffectType, ProEffectSpec>> = {
  "lab-time-cathedral": spec("lab-time-cathedral", "Time Cathedral", "Earlier and later versions of the person stand along the nave of a 3D cathedral", [
    strength(), num("copies", "Copies", 1, LAB_MAX_CELLS - 1, 1, 8), num("gap", "Time between copies", 0.03, 5, 0.01, 0.4, "s"), num("size", "Size", 30, 250, 1, 100, "%"),
    choice("which", "Moments", [["both", "Earlier and later"], ["earlier", "Earlier"], ["later", "Later"]]),
    choice("layout", "Standing", [["nave", "Two rows"], ["circle", "In a circle"], ["line", "One line"]]),
    choice("room", "Place", [["hall", "Cathedral"], ["own", "Your own picture"]]),
    num("depth", "Distance between copies", 20, 400, 1, 100, "%"), num("move", "Camera move", 0, 100, 1, 45, "%"), num("light", "Window light", 0, 200, 1, 100, "%"), num("fade", "Fade with distance", 0, 100, 1, 45, "%"),
    ...rgb("tint", "Light", [255, 176, 92]), ...seeded]),
  "lab-liquid-portrait": spec("lab-liquid-portrait", "Liquid Portrait", "Part of the person runs like thick liquid while the rest stays perfectly still", [
    strength(), num("stretch", "Run length", 0, 800, 1, 190, "px"), num("speed", "Speed", 0, 3, 0.01, 0.35), num("thick", "Thickness", 0, 100, 1, 50, "%"),
    choice("what", "What runs", [["person", "The person, except the spot"], ["spot", "Only the spot"], ["dark", "Dark parts"], ["bright", "Bright parts"]]),
    num("angle", "Direction", 0, 360, 1, 90, "°"), num("gloss", "Shine", 0, 100, 1, 45, "%"), ...spot(50, 36, 26, 38), ...seeded]),
  "lab-shadow-rebellion": spec("lab-shadow-rebellion", "Shadow Rebellion", "The person's shadow comes loose and moves late, backwards or by itself", [
    strength(), choice("act", "The shadow moves", [["late", "Late"], ["backwards", "Backwards"], ["alone", "By itself"]]), num("delay", "Delay", 0, 5, 0.01, 0.6, "s"), num("wander", "Wander", 0, 100, 1, 30, "%"),
    num("dark", "Darkness", 0, 100, 1, 78, "%"), num("size", "Size", 30, 400, 1, 128, "%"), num("lean", "Lean", -70, 70, 1, 14, "°"), num("shiftX", "Shift X", -1500, 1500, 1, 150, "px"), num("shiftY", "Shift Y", -1500, 1500, 1, 0, "px"),
    num("blur", "Blur", 0, 150, 1, 16, "px"), toggle("flip", "Mirrored", false), ...rgb("tint", "Color", [10, 8, 24]), ...seeded]),
  "lab-perspective-theft": spec("lab-perspective-theft", "Perspective Theft", "Pulls the person or one object out of the picture and makes it huge, and fills the place it left", [
    strength(), num("grow", "Grow", 50, 600, 1, 185, "%"), num("turn", "Turn", -70, 70, 1, 22, "°"), num("bulge", "Wide angle", 0, 100, 1, 35, "%"),
    choice("what", "What is taken", [["person", "Person"], ["oval", "Oval spot"], ["box", "Box spot"]]), num("tip", "Tip", -60, 60, 1, -8, "°"), num("shiftX", "Shift X", -2000, 2000, 1, 0, "px"), num("shiftY", "Shift Y", -2000, 2000, 1, 40, "px"),
    num("over", "Comes out over", 0, 10, 0.05, 0.7, "s"), num("start", "Starts after", 0, 60, 0.1, 0, "s"), num("shadow", "Shadow", 0, 100, 1, 55, "%"), toggle("fill", "Fill the gap", true), ...spot(50, 50, 30, 45), num("time", "Time offset", 0, 3600, 0.1, 0, "s", false)]),
  "lab-time-slits": spec("lab-time-slits", "Time Slits", "Cuts the person into moving strips that each show another moment", [
    strength(), num("strips", "Strips", 2, 80, 1, 18), num("gap", "Time between strips", 0.01, 2, 0.01, 0.09, "s"), num("speed", "Strip speed", -10, 10, 0.1, 0.6),
    num("moments", "Moments", 2, LAB_MAX_CELLS, 1, 8), choice("where", "Apply to", [["person", "Person only"], ["all", "Everything"]]),
    choice("order", "Order", [["sweep", "One after the other"], ["middle", "From the middle"], ["random", "Random"]]), num("angle", "Direction", 0, 360, 1, 0, "°"),
    num("shift", "Shift", 0, 500, 1, 14, "px"), num("depth", "Strip shading", 0, 100, 1, 35, "%"), num("line", "Gap between strips", 0, 60, 0.5, 0, "px"), ...seeded]),
  "lab-wet-fresco": spec("lab-wet-fresco", "Wet Fresco", "The picture soaks into wet plaster, spreading as pigment from several places", [
    strength(), ...spreading(3), num("drops", "Starting places", 1, 12, 1, 6), num("rough", "Ragged edge", 0, 100, 1, 55, "%"), num("pool", "Paint edge", 0, 100, 1, 60, "%"), num("wet", "Wetness", 0, 100, 1, 55, "%"),
    num("keep", "Plaster that stays", 0, 100, 1, 30, "%"), choice("under", "Before the paint", [["plaster", "Plaster"], ["clear", "The track below"]]), ...rgb("wall", "Plaster", [222, 212, 194]), ...seeded]),
  "lab-chemical-bloom": spec("lab-chemical-bloom", "Chemical Bloom", "Photo chemicals spread over the picture, developing, dissolving and recoloring it", [
    strength(), ...spreading(4), num("blooms", "Blooms", 1, 10, 1, 6), num("size", "Bloom size", 5, 200, 1, 70, "%"), num("develop", "Develop", 0, 100, 1, 60, "%"), num("dissolve", "Dissolve", 0, 100, 1, 30, "%"), num("recolor", "Recolor", 0, 100, 1, 80, "%"),
    num("rough", "Fingers", 0, 100, 1, 55, "%"), num("rings", "Rings", 0, 100, 1, 55, "%"), ...rgb("dark", "Dark", [8, 38, 92]), ...rgb("light", "Light", [255, 214, 158]), ...seeded]),
  "lab-elastic-horizon": spec("lab-elastic-horizon", "Elastic Horizon", "Stretches the scene around a horizon you can move, while the person keeps their shape", [
    strength(), num("horizon", "Horizon", 0, 100, 0.5, 50, "%"), num("stretch", "Stretch", -100, 300, 1, 130, "%"), num("bend", "Bend", -100, 100, 1, 25, "%"),
    num("tilt", "Tilt", -60, 60, 0.5, 0, "°"), num("wide", "Widen", 0, 300, 1, 60, "%"), num("bounce", "Bounce", 0, 100, 1, 25, "%"), num("rate", "Bounces per second", 0, 5, 0.05, 0.4),
    choice("what", "Stays the same", [["person", "Person"], ["oval", "Oval spot"], ["box", "Box spot"], ["none", "Nothing"]]), ...spot(50, 55, 30, 60), num("time", "Time offset", 0, 3600, 0.1, 0, "s", false)]),
  "lab-sound-fossils": spec("lab-sound-fossils", "Sound Fossils", "Every loud hit in the sound becomes a stone ring that stays hanging around the person", [
    strength(), num("rings", "Most rings", 1, LAB_MAX_RINGS, 1, 10), num("size", "Size", 10, 200, 1, 104, "%"), num("ridge", "Ridges", 0, 100, 1, 55, "%"),
    choice("layout", "Shape", [["flat", "Rings in rings"], ["tower", "Tower"], ["shell", "Shell"]]), num("level", "Only louder than", 0, 100, 1, 22, "%"), num("tilt", "Tilt", 8, 90, 1, 24, "°"), num("turn", "Turn", -180, 180, 1, 8, "°/s"),
    num("tall", "Height", 0, 200, 1, 80, "%"), num("thick", "Thickness", 5, 200, 1, 60, "%"), num("glow", "Glow when new", 0, 100, 1, 60, "%"), num("beat", "Rings per second without sound", 0, 8, 0.1, 2),
    ...point(50, 60), ...rgb("tint", "Color", [226, 208, 178]), ...seeded]),
};

/** Three ready-made looks of every effect: a quiet one, the normal one (the defaults) and a wild one. */
export const LAB_LOOKS: Readonly<Record<LabEffectType, readonly { readonly label: string; readonly params: Readonly<Record<string, number | string | boolean>> }[]>> = {
  "lab-time-cathedral": [{ label: "Side Chapel", params: { copies: 4, gap: 0.6, move: 20, light: 70, fade: 65 } }, { label: "Nave of Hours", params: {} }, { label: "Endless Mass", params: { copies: 12, gap: 0.22, layout: "circle", move: 100, light: 170, fade: 15, tintR: 120, tintG: 150, tintB: 255 } }],
  "lab-liquid-portrait": [{ label: "Slow Wax", params: { stretch: 70, speed: 0.15, thick: 80, gloss: 25 } }, { label: "Running Paint", params: {} }, { label: "Meltdown", params: { stretch: 520, speed: 0.8, thick: 25, gloss: 80, width: 15, height: 12 } }],
  "lab-shadow-rebellion": [{ label: "Half a Second Late", params: { delay: 0.35, wander: 0, size: 112, lean: 8, dark: 60, shiftX: 90, blur: 24 } }, { label: "Loose Shadow", params: {} }, { label: "Mutiny", params: { act: "alone", wander: 100, size: 210, lean: -24, dark: 95, shiftX: -220, blur: 6, tintR: 90, tintG: 0, tintB: 20 } }],
  "lab-perspective-theft": [{ label: "Step Forward", params: { grow: 130, turn: 8, tip: 0, bulge: 10, shadow: 35 } }, { label: "Stolen", params: {} }, { label: "Giant", params: { grow: 340, turn: -38, tip: -20, bulge: 90, shadow: 80, over: 0.35, shiftY: 200 } }],
  "lab-time-slits": [{ label: "Venetian Blind", params: { strips: 10, gap: 0.05, speed: 0.2, shift: 0, depth: 15 } }, { label: "Sliced Seconds", params: {} }, { label: "Shredder", params: { strips: 46, gap: 0.16, moments: 12, order: "random", speed: 3, shift: 60, depth: 60, line: 2 } }],
  "lab-wet-fresco": [{ label: "Chapel Wall", params: { grow: 5, drops: 3, rough: 35, pool: 35, wet: 30, keep: 45 } }, { label: "Fresh Fresco", params: {} }, { label: "Flooded Wall", params: { grow: 1.2, drops: 12, rough: 100, pool: 100, wet: 100, keep: 10 } }],
  "lab-chemical-bloom": [{ label: "Darkroom", params: { blooms: 3, size: 90, develop: 90, dissolve: 0, recolor: 30, rough: 35, rings: 30 } }, { label: "Spilled Developer", params: {} }, { label: "Acid Bath", params: { grow: 1.8, blooms: 10, size: 75, dissolve: 45, recolor: 100, rough: 100, rings: 100, darkR: 70, darkG: 0, darkB: 110, lightR: 190, lightG: 255, lightB: 40 } }],
  "lab-elastic-horizon": [{ label: "Long Road", params: { stretch: 60, bend: 0, wide: 25, bounce: 0 } }, { label: "Rubber World", params: {} }, { label: "Snap", params: { stretch: 290, bend: 90, wide: 220, bounce: 90, rate: 1.6, tilt: 12 } }],
  "lab-sound-fossils": [{ label: "Tree Rings", params: { rings: 6, ridge: 25, tall: 35, thick: 35, glow: 20, turn: 0 } }, { label: "Stone Echo", params: {} }, { label: "Bone Tower", params: { layout: "tower", rings: 16, ridge: 100, tall: 150, thick: 90, level: 8, turn: 40, glow: 100 } }],
};

export const LAB_TIME_DRIVEN: readonly LabEffectType[] = LAB_EFFECT_TYPES;

const n = (p: ResolvedProParams, key: string) => p[key] as number;
export const isLabNeutral = (p: ResolvedProParams): boolean => n(p, "amount") <= 0;

/* ------------------------------------------- other moments and the person ------------------------------------------- */

/** A time outside the clip bounces back into it, so there is always a moment to show. */
export function insideClip(time: number, duration: number): number {
  const last = Math.max(0, duration - 1e-3);
  if (last <= 0) return 0;
  const turn = ((time % (2 * last)) + 2 * last) % (2 * last);
  return turn > last ? 2 * last - turn : turn;
}

/** The other moments this frame shows, in clip time: picture 1, 2 and so on. Picture 0 is always the frame itself. */
export function labMoments(type: string, params: Readonly<Record<string, unknown>>, localTime: number, duration: number): number[] {
  if (!labNeedsMoments(type)) return [];
  const defaults = Object.fromEntries(LAB_EFFECT_SPECS[type as LabEffectType].params.map((param) => [param.key, param.default]));
  const of = (key: string) => { const v = params[key]; return typeof v === "number" && Number.isFinite(v) ? v : (defaults[key] as number); };
  if (type === "lab-shadow-rebellion") {
    const time = params.act === "backwards" ? duration - localTime : params.act === "alone" ? localTime * 0.6 + of("delay") + 0.5 * Math.sin(localTime * 0.9) : localTime - of("delay");
    return [insideClip(time, duration)];
  }
  if (type === "lab-time-slits") return Array.from({ length: clamp(Math.round(of("moments")), 2, LAB_MAX_CELLS) - 1 }, (_, i) => insideClip(localTime - (i + 1) * of("gap"), duration));
  return Array.from({ length: clamp(Math.round(of("copies")), 1, LAB_MAX_CELLS - 1) }, (_, i) => {
    const step = params.which === "earlier" ? -(i + 1) : params.which === "later" ? i + 1 : (i % 2 ? 1 : -1) * (Math.floor(i / 2) + 1);
    return insideClip(localTime + step * of("gap"), duration);
  });
}

/**
 * One big picture with everything extra an effect needs: the other moments in a grid (picture 1 first), and below them
 * a grid of small masks, white where the person is (mask 0, of the frame itself, first).
 */
export interface LabSheet {
  readonly canvas?: OffscreenCanvas;
  readonly pixels: { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number };
  readonly uniforms: LabSheetUniforms;
}
export interface LabSheetUniforms {
  /** Pictures of the clip, the frame itself included; 0 without a sheet. */
  readonly cells: number;
  readonly cols: number;
  readonly cw: number;
  readonly ch: number;
  /** Row of the sheet where the masks start, and their size. */
  readonly mt: number;
  readonly mw: number;
  readonly mh: number;
  /** 1 when somebody was found in the frame itself. */
  readonly person: number;
  /** 1 when picture 1 is the scene without the person, and mask 1 the part of it that was made up. */
  readonly filled: number;
  /** The box around the person in mask 0 and in mask 1, as shares of the frame. */
  readonly al: number; readonly at: number; readonly ar: number; readonly ab: number;
  readonly bl: number; readonly bt: number; readonly br: number; readonly bb: number;
}
export const NO_SHEET: LabSheetUniforms = { cells: 0, cols: 1, cw: 1, ch: 1, mt: 0, mw: 1, mh: 1, person: 0, filled: 0, al: 0, at: 0, ar: 1, ab: 1, bl: 0, bt: 0, br: 1, bb: 1 };

/* --------------------------------------------------- the numbers --------------------------------------------------- */

const ease = (v: number) => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };
/** 0 to 1 over `over` seconds after `start`. */
const since = (p: ResolvedProParams, over: string) => { const at = timeOf(p) - n(p, "start"); return at < 0 ? 0 : n(p, over) > 0 ? Math.min(1, at / n(p, over)) : 1; };
/** A slow wandering number between -1 and 1. */
const drift = (time: number, seed: number, salt: number) => noise(time, 0.5, seed + salt) * 2 - 1;
const list = (name: string, count: number, of: (i: number) => number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`${name}${i}`, of(i)]));

export function labEffectUniforms(type: LabEffectType, p: ResolvedProParams, raw: Readonly<Record<string, unknown>> = {}): HyperUniforms {
  const amount = clamp(n(p, "amount") / 100, 0, 1), time = timeOf(p);
  const pct = (key: string) => n(p, key) / 100, rad = (key: string) => (n(p, key) * Math.PI) / 180;
  const spotted = () => ({ cx: pct("centerX"), cy: pct("centerY"), hw: pct("width") / 2, hh: pct("height") / 2, edge: pct("edge") + 0.004 });
  /** Where the subject comes from: 0 the person, 1 an oval, 2 a box, 3 nothing. */
  const what = p.what === "oval" ? 1 : p.what === "box" ? 2 : p.what === "none" ? 3 : 0;
  switch (type) {
    case "lab-time-cathedral": {
      const copies = clamp(Math.round(n(p, "copies")), 1, LAB_MAX_CELLS - 1), far = 1.15 * pct("depth"), nave = p.layout === "nave", circle = p.layout === "circle";
      const all = Array.from({ length: LAB_MAX_CELLS }, (_, i) => {
        if (i > copies) return { x: 0, z: -1e3, cell: -1 };
        if (i === 0) return { x: 0, z: 0, cell: 0 };
        // Earlier ones stand on the left, later ones on the right; with only one kind they take turns.
        const side = i % 2 ? -1 : 1, row = Math.ceil(i / 2);
        if (circle) { const a = (i / (copies + 1)) * TAU + time * 0.12 * pct("move"); return { x: Math.sin(a) * 1.75, z: -2.2 * far * (1 - Math.cos(a)), cell: i }; }
        return nave ? { x: side * 1.3, z: -row * far, cell: i } : { x: side * 0.32 * row, z: -i * far * 0.6, cell: i };
      }).sort((a, b) => b.z - a.z);
      return { amount, count: copies + 1, size: pct("size"), own: p.room === "own" ? 1 : 0, light: pct("light"), fade: pct("fade"), seed: seedOf(p), ...colorOf(p, "tint", "c"),
        camx: Math.sin(time * 0.42) * 0.75 * pct("move"), camy: 1.2 + Math.sin(time * 0.31) * 0.16 * pct("move"), camz: 3.1 - (1 - Math.cos(time * 0.27)) * 0.45 * pct("move"),
        ...list("x", LAB_MAX_CELLS, (i) => all[i].x), ...list("z", LAB_MAX_CELLS, (i) => all[i].z), ...list("i", LAB_MAX_CELLS, (i) => all[i].cell) };
    }
    case "lab-liquid-portrait":
      return { amount, dx: Math.cos(rad("angle")), dy: Math.sin(rad("angle")), stretch: n(p, "stretch"), flow: (time * n(p, "speed")) % 4096, scale: mix(2.2, 0.7, pct("thick")), gloss: pct("gloss"),
        what: p.what === "spot" ? 1 : p.what === "dark" ? 2 : p.what === "bright" ? 3 : 0, seed: seedOf(p), ...spotted() };
    case "lab-shadow-rebellion": {
      const w = pct("wander") * (p.act === "alone" ? 1.6 : 1), s = seedOf(p);
      return { amount, dark: pct("dark"), size: pct("size") * (1 + 0.18 * w * drift(time * 0.7, s, 1)), lean: Math.tan(rad("lean") + 0.35 * w * drift(time * 0.8, s, 2)), turn: 0.3 * w * drift(time * 0.6, s, 3),
        sx: n(p, "shiftX"), sy: n(p, "shiftY"), roam: 0.3 * w * drift(time * 0.5, s, 4), wave: w * 0.035, phase: (time * 4) % TAU, blur: n(p, "blur"), flip: p.flip === true ? -1 : 1, ...colorOf(p, "tint", "c") };
    }
    case "lab-perspective-theft": {
      // Comes out fast, goes a little too far and settles.
      const t = since(p, "over"), out = amount * (t >= 1 ? 1 : 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2);
      return { amount: Math.max(0, out), grow: 1 + (pct("grow") - 1) * out, ct: Math.cos(rad("turn") * out), st: Math.sin(rad("turn") * out), cp: Math.cos(rad("tip") * out), sp: Math.sin(rad("tip") * out), bulge: pct("bulge") * out,
        sx: n(p, "shiftX") * out, sy: n(p, "shiftY") * out, shadow: pct("shadow"), fill: p.fill === false ? 0 : 1, what, ...spotted() };
    }
    case "lab-time-slits":
      return { amount, strips: Math.max(2, Math.round(n(p, "strips"))), slide: (time * n(p, "speed")) % 4096, dx: Math.cos(rad("angle")), dy: Math.sin(rad("angle")), all: p.where === "all" ? 1 : 0,
        order: p.order === "middle" ? 1 : p.order === "random" ? 2 : 0, shift: n(p, "shift"), depth: pct("depth"), line: n(p, "line"), seed: seedOf(p) };
    case "lab-wet-fresco":
      return { amount, at: ease(since(p, "grow")) * pct("spread"), drops: Math.round(n(p, "drops")), rough: pct("rough"), pool: pct("pool"), wet: pct("wet"), keep: pct("keep"), clear: p.under === "clear" ? 1 : 0, ...colorOf(p, "wall", "c"), seed: seedOf(p) };
    case "lab-chemical-bloom":
      return { amount, at: since(p, "grow") * pct("spread"), blooms: Math.round(n(p, "blooms")), size: pct("size"), develop: pct("develop"), dissolve: pct("dissolve"), recolor: pct("recolor"), rough: pct("rough"), rings: pct("rings"),
        ...colorOf(p, "dark", "a"), ...colorOf(p, "light", "b"), seed: seedOf(p) };
    case "lab-elastic-horizon": {
      const k = pct("stretch") * amount * (1 + 0.8 * pct("bounce") * Math.sin(time * n(p, "rate") * TAU));
      return { amount, y: pct("horizon"), e: k >= 0 ? 1 + k : 1 / (1 - k * 1.5), slope: Math.tan(rad("tilt")) * amount, bend: pct("bend") * amount * (1 + 0.5 * pct("bounce") * Math.sin(time * n(p, "rate") * TAU + 1)), wide: pct("wide") * amount, what, ...spotted() };
    }
    case "lab-sound-fossils": {
      const peaks = readSoundPeaks(raw.peaks), beat = n(p, "beat"), most = clamp(Math.round(n(p, "rings")), 1, LAB_MAX_RINGS), s = seedOf(p);
      const heard = peaks.length ? peaks.filter((peak) => peak.level * 100 >= n(p, "level") && peak.time <= time)
        : beat > 0 ? Array.from({ length: Math.min(4096, Math.floor(time * beat + 1e-4) + 1) }, (_, i) => ({ time: i / beat, level: 0.35 + 0.65 * hash(s, i, 91) })) : [];
      // Every ring keeps its place for good; when all places are taken the oldest one gives way.
      const rings = Array.from({ length: LAB_MAX_RINGS }, () => ({ age: -1, level: 0 }));
      heard.slice(-most).forEach((peak, i, last) => { rings[(heard.length - last.length + i) % most] = { age: time - peak.time, level: peak.level }; });
      return { amount, most, size: pct("size"), ridge: pct("ridge"), layout: p.layout === "tower" ? 1 : p.layout === "shell" ? 2 : 0, ct: Math.cos(rad("tilt")), st: Math.sin(rad("tilt")), turn: (rad("turn") * time) % TAU,
        tall: pct("tall"), thick: pct("thick"), glow: pct("glow"), cx: pct("centerX"), cy: pct("centerY"), ...colorOf(p, "tint", "c"), seed: s,
        // How far it has come out (it shoots out and stops dead), how loud it was, and how hot it still is.
        ...list("g", LAB_MAX_RINGS, (i) => (rings[i].age < 0 ? 0 : 1 - (1 - Math.min(1, rings[i].age / 0.4 + 0.02)) ** 3)), ...list("l", LAB_MAX_RINGS, (i) => rings[i].level), ...list("h", LAB_MAX_RINGS, (i) => (rings[i].age < 0 ? 0 : Math.exp(-rings[i].age * 3))) };
    }
  }
}

/** Everything the shader is told: the settings, and the sheet with `s_` in front. */
export function labGpuUniforms(type: LabEffectType, p: ResolvedProParams, raw: Readonly<Record<string, unknown>> = {}, sheet: LabSheetUniforms = NO_SHEET): HyperUniforms {
  return { ...labEffectUniforms(type, p, raw), ...Object.fromEntries(Object.entries(sheet).map(([key, value]) => [`s_${key}`, value])) };
}

/* -------------------------------------------------- the CPU version -------------------------------------------------- */

type Rgb = [number, number, number];
interface Look {
  /** Color at a point in pixels. */
  readonly px: (x: number, y: number) => number[];
  /** Color of picture `i` at a share of the frame. */
  readonly cell: (i: number, qx: number, qy: number) => number[];
  /** How much of the person is at a share of the frame in picture `i`. */
  readonly mask: (i: number, qx: number, qy: number) => number;
  readonly s: LabSheetUniforms;
}
/** Red, green, blue and, for the ones that let the track below through, how solid it is. */
type Shade = (x: number, y: number, own: readonly number[], look: Look, w: number, h: number, u: HyperUniforms) => readonly number[];

const blend = (a: readonly number[], b: readonly number[], t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const times = (a: readonly number[], k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];

/** Looked for a person and found none: effects that change the person leave the picture as it is. */
const nobody = (look: Look) => look.s.cells > 0.5 && look.s.person < 0.5;
const spotAt = (qx: number, qy: number, box: boolean, u: HyperUniforms): number => {
  const dx = Math.abs(qx - u.cx) / Math.max(u.hw, 1e-4), dy = Math.abs(qy - u.cy) / Math.max(u.hh, 1e-4);
  return 1 - smooth(1, 1 + u.edge, box ? Math.max(dx, dy) : Math.sqrt(dx * dx + dy * dy));
};
/** How much of the subject is at a point: the person, or the chosen spot. */
const subject = (qx: number, qy: number, look: Look, u: HyperUniforms): number =>
  u.what > 2.5 ? 0 : u.what > 0.5 ? spotAt(qx, qy, u.what > 1.5, u) : look.mask(0, qx, qy);
/** What could be behind the subject. For a person the sheet has it, as picture 1; else it is the picture around the spot, near parts counting most. */
const behind = (qx: number, qy: number, own: readonly number[], look: Look, w: number, h: number, u: HyperUniforms): Rgb => {
  if (look.s.filled > 0.5) { const c = look.cell(1, qx, qy); return [c[0], c[1], c[2]]; }
  const S = Math.min(w, h), sum: Rgb = [0, 0, 0];
  let all = 0;
  for (let i = 0; i < 48; i++) {
    const at = (i + 0.5) / 48, r = at * 0.75 * S, t = i * GOLDEN, x = qx + (Math.cos(t) * r) / w, y = qy + (Math.sin(t) * r) / h;
    if (x < 0 || x > 1 || y < 0 || y > 1) continue;
    const k = (1 - smooth(0.02, 0.2, subject(x, y, look, u))) / (0.01 + at * at);
    if (k <= 0) continue;
    const c = softPx(look.px, x * w - 0.5, y * h - 0.5, r * 0.16 + 1);
    for (let j = 0; j < 3; j++) sum[j] += c[j] * k;
    all += k;
  }
  return all > 0.02 ? times(sum, 1 / all) : [own[0], own[1], own[2]];
};
/** Where the background has to be made up: a little more than the subject itself. */
const gapAt = (qx: number, qy: number, look: Look, u: HyperUniforms): number => (look.s.filled > 0.5 ? look.mask(1, qx, qy) : smooth(0.03, 0.25, subject(qx, qy, look, u)));
const fbm = (x: number, y: number, salt: number) => noise(x, y, salt) * 0.55 + noise(x * 2.7, y * 2.7, salt + 1) * 0.29 + noise(x * 7.1, y * 7.1, salt + 2) * 0.16;

/** The cathedral: the color of the first wall, floor or window a ray meets, and how far away that is. */
function hall(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, u: HyperUniforms): { c: Rgb; far: number; floor: boolean } {
  const A = 2.7, H = 3.1, L = 24, tint: Rgb = [u.c0, u.c1, u.c2];
  const te = (-L - oz) / dz;
  let far = te, kind = 0;
  if (dy < -1e-5 && -oy / dy < far) { far = -oy / dy; kind = 1; }
  if (Math.abs(dx) > 1e-5) { const t = ((dx > 0 ? A : -A) - ox) / dx; if (t < far && oy + dy * t < H) { far = t; kind = 2; } }
  const qa = dx * dx + dy * dy, qb = ox * dx + (oy - H) * dy, qc = ox * ox + (oy - H) * (oy - H) - A * A, disc = qb * qb - qa * qc;
  if (qa > 1e-8 && disc > 0) { const t = (-qb + Math.sqrt(disc)) / qa; if (t > 0 && t < far && oy + dy * t >= H) { far = t; kind = 3; } }
  const x = ox + dx * far, y = oy + dy * far, z = oz + dz * far, bay = z / 2.6 + 0.5, f = Math.abs(fract(bay) - 0.5), b = Math.floor(bay);
  const stone = 0.75 + 0.5 * fbm((kind === 2 ? z : x) * 2.2, (kind === 1 ? z : y) * 2.2, u.seed + 7);
  const glass = (gx: number, gy: number, salt: number): Rgb => {
    const cx = Math.floor(gx), cy = Math.floor(gy), k = hash(cx, cy, u.seed + salt), lead = smooth(0.0, 0.14, Math.min(fract(gx), 1 - fract(gx), fract(gy), 1 - fract(gy)));
    const hue: Rgb = k < 0.55 ? tint : k < 0.8 ? [tint[2], tint[0] * 0.55, tint[1]] : [tint[1] * 0.5, tint[2], tint[0]];
    return times(hue, (0.55 + 0.75 * hash(cx, cy, u.seed + salt + 1)) * lead * u.light);
  };
  let c: Rgb;
  if (kind === 0) {
    const ry = y - 2.7, r = Math.sqrt(x * x + ry * ry), a = (r < 1e-5 ? 0 : Math.atan2(ry, x)) / TAU + 0.5;
    c = r < 1.9 ? times(glass(a * 12, r * 2.4, 60), 1.9) : times([0.1, 0.095, 0.09], stone);
  } else if (kind === 1) {
    const tile = (Math.floor(x * 1.4) + Math.floor(z * 1.4)) % 2 === 0 ? 0.15 : 0.085, side = Math.abs(x) - 1.5;
    c = times([1, 0.95, 0.9], tile * stone);
    // Colored light from the windows lies on the floor.
    const pool = Math.exp(-side * side * 1.6) * smooth(0.36, 0.12, f) * 0.3 * u.light;
    c = [c[0] + tint[0] * pool, c[1] + tint[1] * pool, c[2] + tint[2] * pool];
  } else if (kind === 2) {
    const up = clamp((y - 1.7) / 1.15, 0, 1), open = 0.27 * Math.sqrt(1 - up * up);
    if (y > 0.75 && y < 2.85 && f < open) c = times(glass(fract(bay) * 11 + b * 3, y * 3.6, 40), 1.15);
    else { const pillar = smooth(0.34, 0.5, f); c = times([0.27, 0.255, 0.235], stone * (0.45 + 1.5 * pillar * (1 - 0.6 * pillar) + 0.35 * smooth(0.03, 0.0, Math.abs(f - open - 0.02)))); }
  } else {
    const rib = smooth(0.42, 0.46, f), a = Math.atan2(y - H, x), cross = smooth(0.035, 0.015, Math.abs(f - Math.abs(a - Math.PI / 2) * 0.318));
    c = times([0.2, 0.19, 0.175], stone * (0.5 + 1.3 * Math.max(rib, cross)));
  }
  return { c, far, floor: kind === 1 };
}

const SHADE: Record<LabEffectType, Shade> = {
  "lab-time-cathedral": (x, y, own, look, w, h, u) => {
    const S = Math.min(w, h), qx = (x + 0.5) / w, qy = (y + 0.5) / h, tint: Rgb = [u.c0, u.c1, u.c2], mid = look.s.person > 0.5 ? (look.s.al + look.s.ar) / 2 : 0.5;
    // How solid a copy is at a point: the person cut out, or the whole picture as a pane when there is nobody.
    const solid = (i: number, a: number, b: number) => (a < 0 || a > 1 || b < 0 || b > 1 ? 0 : look.s.person > 0.5 ? smooth(0.3, 0.7, look.mask(i, a, b)) : 1);
    if (u.own > 0.5) {
      let c: Rgb = [own[0], own[1], own[2]], left = 1;
      const sum: Rgb = [0, 0, 0], front = look.s.person > 0.5 ? solid(0, qx, qy) : 0;
      if (front > 0) { for (let k = 0; k < 3; k++) sum[k] += own[k] * front; left -= front; }
      for (let j = 0; j < LAB_MAX_CELLS && left > 0.01; j++) {
        const i = u[`i${j}`];
        if (j >= u.count || i < 0.5 || i >= look.s.cells) continue;
        const s = u.size / (1 - u[`z${j}`] * 0.2), a = (qx - mid - u[`x${j}`] * 0.2) / s + mid, b = 1 - (1 - qy) / s, k = solid(i, a, b) * left * (1 - u.fade * (1 - Math.exp(u[`z${j}`] * 0.35)));
        if (k <= 0) continue;
        const v = look.cell(i, a, b);
        for (let m = 0; m < 3; m++) sum[m] += v[m] * k;
        left -= k;
      }
      c = [sum[0] + c[0] * left, sum[1] + c[1] * left, sum[2] + c[2] * left];
      return blend(own, c, u.amount);
    }
    const tall = 2.15 * u.size, wide = (tall * w) / h, dx = (x + 0.5 - w / 2) / S, dy = -(y + 0.5 - h / 2) / S, dz = -1.15;
    const place = hall(u.camx, u.camy, u.camz, dx, dy, dz, u), fogOf = (z: number) => 1 - Math.exp(-(u.camz - z) * 0.12 * u.fade), sum: Rgb = [0, 0, 0];
    const fog = times(tint, 0.16 * u.light + 0.03);
    let left = 1, c = place.c;
    const hx = u.camx + dx * place.far, hz = u.camz + dz * place.far;
    /** The copies a ray meets, nearest first, over what is behind them. */
    const people = (ox: number, oy: number, oz: number, ry: number, most: number, gain: number) => {
      for (let j = 0; j < LAB_MAX_CELLS && left > 0.01; j++) {
        const i = u[`i${j}`], z = u[`z${j}`];
        if (j >= u.count || i < 0 || i >= Math.max(1, look.s.cells)) continue;
        const t = (z - oz) / dz;
        if (t <= 0 || t >= most) continue;
        const a = (ox + dx * t - u[`x${j}`]) / wide + mid, b = 1 - (oy + ry * t) / tall, k = solid(i, a, b) * left * gain;
        if (k <= 0) continue;
        const v = look.cell(i, a, b), far = i < 0.5 ? 0 : fogOf(z), lit = i < 0.5 ? 1 : 0.92;
        for (let m = 0; m < 3; m++) sum[m] += mix(v[m] * mix(1, 0.55 + 0.6 * tint[m], 0.45) * lit, fog[m], far) * k;
        left -= k;
      }
    };
    people(u.camx, u.camy, u.camz, dy, place.far, 1);
    if (left > 0.01) {
      if (place.floor) {
        let shade = 0;
        for (let j = 0; j < LAB_MAX_CELLS; j++) if (j < u.count) { const a = hx - u[`x${j}`], b = hz - u[`z${j}`]; shade = Math.max(shade, Math.exp(-a * a * 2.5 - b * b * 9)); }
        c = times(c, 1 - 0.75 * shade);
        // The polished floor shows them upside down, as part of the floor.
        people(hx, 0, hz, -dy, 1e6, 0.3);
      }
      const deep = fogOf(hz);
      for (let k = 0; k < 3; k++) sum[k] += mix(c[k], fog[k], deep) * left;
    }
    // The great window shines into the room.
    const gx = dx - ((0 - u.camx) / (u.camz + 24)) * 1.15, gy = dy - ((2.7 - u.camy) / (u.camz + 24)) * 1.15, r = Math.sqrt(gx * gx + gy * gy);
    const shine = (Math.exp(-r * 5) * 0.35 + Math.exp(-r * 1.9) * 0.24 * noise((r < 1e-5 ? 0 : gx / r) * 6 + 20, (r < 1e-5 ? 0 : gy / r) * 6 + 20, u.seed + 3)) * u.light;
    return blend(own, [clamp(sum[0] + tint[0] * shine, 0, 1), clamp(sum[1] + tint[1] * shine, 0, 1), clamp(sum[2] + tint[2] * shine, 0, 1)], u.amount);
  },
  "lab-liquid-portrait": (x, y, own, look, w, h, u) => {
    const S = Math.min(w, h), qx = (x + 0.5) / w, qy = (y + 0.5) / h, still = u.what > 0.5 && u.what < 1.5 ? 0 : spotAt(qx, qy, false, u);
    if (still >= 1 || u.stretch <= 0 || (nobody(look) && !(u.what > 0.5 && u.what < 1.5))) return own;
    const runs = (a: number, b: number): number => {
      const s = spotAt(a, b, false, u);
      if (u.what > 0.5 && u.what < 1.5) return s;
      const m = (look.s.person > 0.5 ? smooth(0.25, 0.75, look.mask(0, a, b)) : 1) * (1 - s);
      if (u.what < 0.5 || m <= 0) return m;
      const l = luma(look.cell(0, a, b));
      return m * (u.what < 2.5 ? smooth(0.5, 0.25, l) : smooth(0.5, 0.75, l));
    };
    const across = ((-x * u.dy + y * u.dx) / S) * u.scale, along = ((x * u.dx + y * u.dy) / S) * u.scale;
    // Every run has its own length, and the lengths travel down with the flow.
    const finger = smooth(0.22, 0.78, noise(across * 9 + 50, along * 0.7 - u.flow + 4200, u.seed)), slow = noise(across * 3 + 20, along * 0.5 - u.flow * 0.6 + 4200, u.seed + 1);
    const side = (noise(across * 4 + 20, along * 2.2 - u.flow * 1.2 + 9000, u.seed + 5) - 0.5) * 0.22, long = u.stretch * u.amount * (0.12 + 0.55 * finger + 0.33 * slow);
    const at = (d: number): [number, number] => [x - (u.dx + u.dy * side) * d, y - (u.dy - u.dx * side) * d];
    const wetAt = (d: number) => { const [a, b] = at(d); return runs((a + 0.5) / w, (b + 0.5) / h); };
    let d = long;
    if (wetAt(0) > 0.5) {
      // Near its own upper edge the liquid is stretched, so nothing from beyond that edge is pulled in.
      let near = 0, far = 0;
      for (let i = 1; i <= 10; i++) { const t = (long * 3 * i) / 10; if (wetAt(t) < 0.6) { far = t; break; } near = t; }
      if (far > 0) {
        for (let i = 0; i < 6; i++) { const half = (near + far) / 2; if (wetAt(half) < 0.6) far = half; else near = half; }
        const t = near / (long * 3);
        d = long * t * (2 - t);
      }
    }
    const wet = Math.max(wetAt(d), wetAt(0) > 0.5 ? smooth(0.5, 0.75, wetAt(0)) : 0) * (1 - still), sum = blend(own, look.px(...at(d)), wet);
    // Light glides over the thick surface.
    const e = 0.05, top = (a: number, b: number) => noise(a * 7 + 50, b * 1.6 - u.flow * 1.3 + 90, u.seed + 11), t0 = top(across, along);
    const lean = (top(across + e, along) - t0) * 0.8 + (top(across, along + e * 3) - t0) * 0.6, shine = smooth(0.1, 0.24, lean) * u.gloss * wet * u.amount;
    return sum.map((v) => clamp(v * (1 + lean * 0.9 * u.gloss * wet * u.amount) + shine * 0.4, 0, 1));
  },
  "lab-shadow-rebellion": (x, y, own, look, w, h, u) => {
    if (look.s.person < 0.5) return own;
    const S = Math.min(w, h), i = look.s.cells > 1.5 ? 1 : 0, foot = ((look.s.bl + look.s.br) / 2) * w, floor = look.s.bb * h, high = Math.max(1, (look.s.bb - look.s.bt) * h);
    let vx = x + 0.5 - foot - u.sx - u.roam * S, vy = y + 0.5 - floor - u.sy;
    const co = Math.cos(u.turn), si = Math.sin(u.turn), up = clamp(-vy / (high * u.size), 0, 1.5);
    vx += vy * u.lean + Math.sin((vy / S) * 7 + u.phase) * u.wave * S * up;
    const ax = ((vx * co - vy * si) / u.size) * u.flip, ay = (vx * si + vy * co) / u.size, soft = ((u.blur * (0.4 + up)) / u.size) + 0.5;
    let dark = 0;
    for (let k = 0; k < 28; k++) {
      const r = Math.sqrt((k + 0.5) / 28) * soft, t = k * GOLDEN, a = (foot + ax + Math.cos(t) * r) / w, b = (floor + ay + Math.sin(t) * r) / h;
      if (a >= 0 && a <= 1 && b >= 0 && b <= 1) dark += smooth(0.3, 0.7, look.mask(i, a, b)) / 28;
    }
    // It lies on what is behind the person, never on the person.
    dark *= (1 - smooth(0.3, 0.7, look.mask(0, (x + 0.5) / w, (y + 0.5) / h))) * u.dark * u.amount;
    return [own[0] * mix(1, u.c0, dark), own[1] * mix(1, u.c1, dark), own[2] * mix(1, u.c2, dark)];
  },
  "lab-perspective-theft": (x, y, own, look, w, h, u) => {
    if (u.what < 0.5 && look.s.person < 0.5) return own;
    const S = Math.min(w, h), F = 1.5, person = u.what < 0.5, ox = (person ? (look.s.al + look.s.ar) / 2 : u.cx) * w, oy = (person ? mix(look.s.at, look.s.ab, 0.12) : u.cy) * h, qx = (x + 0.5) / w, qy = (y + 0.5) / h;
    /** Where a point of the screen lies on the thing that was taken out, as a share of the frame. */
    const back = (px: number, py: number): [number, number] => {
      const vx = (px - ox - u.sx) / S, vy = (py - oy - u.sy) / S, a = (vx * F) / Math.max(0.15, F * u.ct - vx * u.st), b = (vy * (F + a * u.st)) / F;
      const d = (b * F) / Math.max(0.15, F * u.cp - b * u.sp), e = (a * (F + d * u.sp)) / F, near = u.grow * (1 + u.bulge * 0.6 * Math.exp(-(e * e + d * d) * 5));
      return [(ox + (e / near) * S) / w, (oy + (d / near) * S) / h];
    };
    const at = (a: number, b: number) => (a < 0 || a > 1 || b < 0 || b > 1 ? 0 : smooth(0.3, 0.7, subject(a, b, look, u)));
    let c: Rgb = [own[0], own[1], own[2]];
    const gap = gapAt(qx, qy, look, u) * u.fill * smooth(0, 0.12, u.amount);
    if (gap > 0) c = blend(c, behind(qx, qy, own, look, w, h, u), gap);
    let dark = 0;
    if (u.shadow > 0) for (let i = 0; i < 16; i++) {
      const r = Math.sqrt((i + 0.5) / 16) * 0.05 * S * u.amount, t = i * GOLDEN, q = back(x + 0.5 - 0.045 * S * u.amount + Math.cos(t) * r, y + 0.5 - 0.05 * S * u.amount + Math.sin(t) * r);
      dark += at(q[0], q[1]) / 16;
    }
    c = times(c, 1 - dark * u.shadow * Math.min(1, u.amount));
    const q = back(x + 0.5, y + 0.5), k = at(q[0], q[1]);
    return k > 0 ? blend(c, look.cell(0, q[0], q[1]), k) : c;
  },
  "lab-time-slits": (x, y, own, look, w, h, u) => {
    if (u.all < 0.5 && nobody(look)) return own;
    const many = Math.max(1, look.s.cells), wide = (w * Math.abs(u.dx) + h * Math.abs(u.dy)) / u.strips;
    const s = ((x + 0.5 - w / 2) * u.dx + (y + 0.5 - h / 2) * u.dy) / wide + u.strips / 2 + u.slide, id = Math.floor(s), f = s - id;
    const step = u.order > 0.5 && u.order < 1.5 ? Math.abs(id - Math.floor(u.strips / 2 + u.slide)) : id, loop = Math.max(1, 2 * (many - 1)), m = step - Math.floor(step / loop) * loop;
    const k = u.order > 1.5 ? Math.min(many - 1, Math.floor(hash(id, 3, u.seed) * many)) : m > many - 1 ? loop - m : m;
    const off = (hash(id, 7, u.seed) * 2 - 1) * u.shift * u.amount, a = (x + 0.5 - u.dy * off) / w, b = (y + 0.5 + u.dx * off) / h;
    const here = u.all > 0.5 || look.s.person < 0.5 ? 1 : Math.max(smooth(0.15, 0.5, look.mask(0, (x + 0.5) / w, (y + 0.5) / h)), smooth(0.15, 0.5, look.mask(k, a, b)));
    if (here <= 0) return own;
    const rim = Math.abs(f - 0.5) * 2, line = u.line > 0 ? smooth(u.line * 0.5 + 0.5, u.line * 0.5 - 0.5, Math.min(f, 1 - f) * wide) : 0;
    // Each strip bows a little: light on one side, dark on the other.
    const light = (1 + (0.5 - f) * 0.5 * u.depth - rim ** 6 * 0.5 * u.depth) * (1 - line);
    return blend(own, times(look.cell(k, a, b), light).map((v) => clamp(v, 0, 1)), here * u.amount);
  },
  "lab-wet-fresco": (x, y, own, _look, w, h, u) => {
    const S = Math.min(w, h), ax = (x + 0.5) / S, ay = (y + 0.5) / S;
    let f = 9;
    for (let i = 0; i < 12; i++) {
      if (i >= u.drops) break;
      const dx = ax - (hash(i, 1, u.seed) * w) / S, dy = ay - (hash(i, 2, u.seed) * h) / S;
      f = Math.min(f, Math.sqrt(dx * dx + dy * dy) / (0.7 + 0.6 * hash(i, 3, u.seed)) + 0.18 * hash(i, 4, u.seed));
    }
    const thin = fbm(ax * 5, ay * 5, u.seed + 20) - 0.5, fine = fbm(ax * 26, ay * 26, u.seed + 30) - 0.5;
    const e = u.at * (1.15 + 0.5 * u.rough) - f - (thin * 0.75 + fine * 0.22) * u.rough - 0.02, done = smooth(0.92, 1, u.at), cover = Math.max(done, smooth(0, 0.035, e)), age = Math.max(done, smooth(0, 0.42, e));
    // Plaster: broad trowel marks and fine sand, lit from the top left.
    const up = (a: number, b: number) => noise(a * 8 + b * 3, b * 3.4 - a + 9, u.seed + 40) * 0.5 + noise(a * 16.6 + b * 13.2 + 50, b * 16.6 - a * 13.2 + 50, u.seed + 41) * 0.2 + noise(a * 31 - b * 52 + 90, b * 31 + a * 52 + 90, u.seed + 42) * 0.07 + noise(a * 210 + b * 40, b * 210 - a * 40 + 99, u.seed + 43) * 0.035;
    const t0 = up(ax, ay), bump = (t0 - up(ax + 0.004, ay + 0.004)) * 4.2;
    const damp = u.wet * Math.exp(-Math.max(0, -e) * 14) * (1 - done), grain = 1 + clamp(bump, -0.22, 0.22) + (t0 - 0.4) * 0.3;
    const wall: Rgb = [u.c0 * grain * (1 - 0.32 * damp), u.c1 * grain * (1 - 0.34 * damp), u.c2 * grain * (1 - 0.38 * damp)];
    const pool = u.pool * Math.exp(-(((e - 0.018) / 0.016) ** 2)) * (1 - done), stay = mix(1, grain, mix(1, u.keep, age));
    const c = [0, 1, 2].map((k) => {
      const stain = wall[k] * mix(1, own[k], 0.75), paint = mix(stain, own[k] * stay, age) * (1 - 0.18 * u.wet * (1 - age));
      return clamp(mix(mix(wall[k], paint, cover), own[k] * own[k] * 0.55, pool), 0, 1);
    });
    const solid = u.clear > 0.5 ? Math.max(cover, pool) : 1;
    return [...blend(own, c, u.amount), mix(1, solid, u.amount)];
  },
  "lab-chemical-bloom": (x, y, own, _look, w, h, u) => {
    const S = Math.min(w, h), ax = (x + 0.5) / S, ay = (y + 0.5) / S, rag = (fbm(ax * 4, ay * 4, u.seed + 20) - 0.5) * 0.42 * u.rough + (fbm(ax * 17, ay * 17, u.seed + 30) - 0.5) * 0.13 * u.rough;
    let c: Rgb = [own[0], own[1], own[2]];
    const l0 = luma(own), grain = noise((x + 0.5) / Math.max(1, S / 540), (y + 0.5) / Math.max(1, S / 540), u.seed + 9) - 0.5;
    for (let i = 0; i < 10; i++) {
      if (i >= u.blooms) break;
      // One after the other, each fast at first and slower as the liquid runs out.
      const t = clamp((u.at - (i / u.blooms) * 0.55) / 0.45, 0, 1), dx = ax - (hash(i, 11, u.seed) * w) / S, dy = ay - (hash(i, 12, u.seed) * h) / S;
      if (t <= 0) continue;
      const reach = u.size * (0.55 + 0.6 * hash(i, 13, u.seed)) * Math.sqrt(t), e = reach - Math.sqrt(dx * dx + dy * dy) - rag * Math.min(1, reach * 3);
      if (e <= -0.02) continue;
      const cover = smooth(0, 0.012, e), age = smooth(0, 0.3, e), roll = fract(hash(1, 14, u.seed) + i * 0.618034) * (u.develop + u.dissolve + u.recolor);
      let v: Rgb;
      if (roll < u.develop) {
        // Developing: a silver negative at the front, turning into a rich print.
        const k = smooth(0.15, 0.85, age), rich = (a: number) => clamp((a - 0.45) * 1.3 + 0.45, 0, 1);
        v = blend([mix(1 - c[0], 1 - l0, 0.6), mix(1 - c[1], 1 - l0, 0.6), mix(1 - c[2], 1 - l0, 0.55)], [rich(c[0]), rich(c[1]), rich(c[2])], k);
        v = blend(c, v, Math.min(1, u.develop * 1.4));
      } else if (roll < u.develop + u.dissolve) {
        // Dissolving: light parts lift off first, only the darkest marks stay.
        const k = smooth(0.0, 0.35, l0 + age * 0.9 - 0.35 + grain * 0.25);
        v = blend(c, [0.95, 0.91, 0.82], k * Math.min(1, u.dissolve * 1.4) * 0.85);
      } else {
        const l = clamp((luma(c) - 0.45) * 1.15 + 0.48, 0, 1);
        v = blend(c, blend([u.a0, u.a1, u.a2], [u.b0, u.b1, u.b2], l), Math.min(1, u.recolor * 1.2) * smooth(0, 0.5, age + 0.25));
      }
      const ring = u.rings * (Math.exp(-(((e - 0.007) / 0.006) ** 2)) * 0.75 + (0.5 + 0.5 * Math.cos(e * 190)) * Math.exp(-Math.max(0, e) * 22) * 0.3);
      c = blend(c, times(v, 1 - clamp(ring, 0, 1)), cover);
    }
    return blend(own, c, u.amount);
  },
  "lab-elastic-horizon": (x, y, own, look, w, h, u) => {
    const S = Math.min(w, h), mx = (x + 0.5) / w - 0.5, line = u.y * h + u.slope * mx * w + u.bend * (mx * mx * 4 - 0.33) * 0.3 * S, d = y + 0.5 - line, room = Math.max(1, d < 0 ? line : h - line), near = Math.min(1, Math.abs(d) / room);
    const sy = line + (d < 0 ? -1 : 1) * Math.pow(near, u.e) * room, sx = w / 2 + (mx * w) / (1 + u.wide * (1 - near * near) * (1 - near * near)), a = sx / w, b = clamp(sy / h, 0, 1);
    let c: readonly number[] = look.px(sx - 0.5, sy - 0.5);
    const front = smooth(0.3, 0.7, subject((x + 0.5) / w, (y + 0.5) / h, look, u));
    if (front >= 1) return own;
    // The person is lifted off the scene, so the stretched scene must not show them a second time.
    const twice = gapAt(clamp(a, 0, 1), b, look, u);
    if (twice > 0) c = blend(c, behind(clamp(a, 0, 1), b, c, look, w, h, u), twice);
    return blend(c, own, front);
  },
  "lab-sound-fossils": (x, y, own, look, w, h, u) => {
    const S = Math.min(w, h), R = u.size * 0.5, reach = R / u.most, flat = u.layout < 0.5, tower = u.layout > 0.5 && u.layout < 1.5, sum: Rgb = [0, 0, 0];
    const front = look.s.person > 0.5 ? smooth(0.3, 0.7, look.mask(0, (x + 0.5) / w, (y + 0.5) / h)) : 0;
    let seen = 0;
    // Four looks into every pixel, for clean edges.
    for (let q = 0; q < 4; q++) {
      const X = (x + 0.25 + 0.5 * (q % 2) - u.cx * w) / S, V = (y + 0.25 + 0.5 * Math.floor(q / 2) - u.cy * h) / S;
      let best = -9, c: Rgb = [0, 0, 0];
      for (let i = 0; i < LAB_MAX_RINGS; i++) {
        const g = u[`g${i}`], l = u[`l${i}`], salt = u.seed + i * 3;
        if (i >= u.most || g <= 0) continue;
        const at = (i + 0.7) / u.most, radius = R * (flat ? 0.36 + 0.64 * at : tower ? 0.5 + 0.35 * l : 0.3 + 0.7 * at) * g;
        const base = R * u.tall * (flat ? 0 : tower ? (at - 0.35) * 1.5 : (1 - at) * (1 - at) * 0.9), half = Math.max(0.0012, reach * 0.42 * u.thick * (0.5 + 0.7 * l) * g * (flat ? 0.64 : 1)), high = (0.02 + 0.16 * l) * u.tall * g * (flat ? 1 : 0.55) + 0.002;
        if (Math.abs(X) > (radius + half) * 1.2) continue;
        // The sound's own shape runs around the ring: it is wider and higher where the wave is up.
        const wave = (a: number) => noise(Math.cos(a) * 9 + 20, Math.sin(a) * 9 + 20, salt) - 0.5 + (noise(Math.cos(a) * 19 + 60, Math.sin(a) * 19 + 60, salt + 1) - 0.5) * 0.4;
        const wide = (v: number) => 1 + v * 0.07 * u.ridge * (0.4 + l), rise = (v: number) => high * (1 - 0.7 * u.ridge * clamp(0.5 - v, 0, 1));
        for (let part = 0; part < 3; part++) {
          let Y = base + high, Z = 0, v = 0, a = 0, r = 0;
          if (part < 2) {
            // The outer wall in front, and the inner wall behind it.
            if (u.ct < 0.03) continue;
            const side = part === 0 ? 1 : -1, r0 = radius + side * half;
            r = r0;
            for (let k = 0; k < 3; k++) { Z = side * Math.sqrt(Math.max(0, r * r - X * X)); a = Math.atan2(Z, X) + u.turn; v = wave(a); r = r0 * wide(v); }
            if (Math.abs(X) >= r) continue;
            Z = side * Math.sqrt(r * r - X * X); Y = (Z * u.st - V) / u.ct;
            if (Y < base || Y > base + rise(v)) continue;
          } else {
            for (let k = 0; k < 4; k++) { Z = (V + Y * u.ct) / u.st; a = Math.atan2(Z, X) + u.turn; v = wave(a); Y = base + rise(v); }
            r = Math.sqrt(X * X + Z * Z);
            if (Math.abs(r / wide(v) - radius) > half) continue;
          }
          const deep = Z * u.ct + Y * u.st;
          if (deep <= best) continue;
          best = deep;
          const out = part === 0 ? 1 : part === 1 ? -1 : 0, up = (Y - base) / high, n = Math.max(r, 1e-5);
          const diff = part === 2 ? 0.72 : Math.max(0, ((X / n) * -0.5 + (Z / n) * 0.48) * out + 0.12), layers = part === 2 ? 0.86 + 0.14 * Math.sin(((r - radius) / half) * 7) : (0.8 + 0.2 * Math.sin(up * 24 + v * 5)) * (0.6 + 0.4 * up);
          const stone = 0.72 + 0.56 * noise(Math.cos(a) * r * 60 + Y * 45 + 90, Math.sin(a) * r * 60 + 90, u.seed + 80), lit = (0.24 + 0.95 * diff) * layers * stone, hot = u[`h${i}`] * u.glow;
          c = [clamp(u.c0 * lit + hot * 0.9, 0, 1), clamp(u.c1 * lit + hot * 0.62, 0, 1), clamp(u.c2 * lit + hot * 0.3, 0, 1)];
        }
      }
      // The far half passes behind the person.
      const k = best < -8 ? 0 : best < 0 ? 1 - front : 1;
      for (let m = 0; m < 3; m++) sum[m] += (c[m] * k) / 4;
      seen += k / 4;
    }
    return seen <= 0 ? own : blend(own, [sum[0] + own[0] * (1 - seen), sum[1] + own[1] * (1 - seen), sum[2] + own[2] * (1 - seen)], u.amount);
  },
};

const LETS_THROUGH: ReadonlySet<string> = new Set(["lab-wet-fresco"]);
export const LAB_EFFECTS_WRITING_ALPHA: readonly LabEffectType[] = ["lab-wet-fresco"];

export function applyLabEffect(type: LabEffectType, p: ResolvedProParams, raw: Readonly<Record<string, unknown>>, data: Uint8ClampedArray, width: number, height: number, sheet?: LabSheet | null): void {
  if (isLabNeutral(p)) return;
  const src = new Uint8ClampedArray(data), u = labEffectUniforms(type, p, raw), shade = SHADE[type], s = sheet?.uniforms ?? NO_SHEET;
  const read = (from: Uint8ClampedArray, w: number, h: number) => (x: number, y: number, left: number, top: number, wide: number, high: number): number[] => {
    x = left + clamp(x, 0, wide - 1); y = top + clamp(y, 0, high - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0;
    const at = [(y0 * w + x0) * 4, (y0 * w + x1) * 4, (y1 * w + x0) * 4, (y1 * w + x1) * 4];
    return [0, 1, 2].map((k) => mix(mix(from[at[0] + k], from[at[1] + k], fx), mix(from[at[2] + k], from[at[3] + k], fx), fy) / 255);
  };
  const frame = read(src, width, height), extra = sheet ? read(sheet.pixels.data, sheet.pixels.width, sheet.pixels.height) : null;
  const look: Look = {
    s,
    px: (x, y) => frame(x, y, 0, 0, width, height),
    cell: (i, qx, qy) => (i < 0.5 || !extra ? frame(qx * width - 0.5, qy * height - 0.5, 0, 0, width, height)
      : extra(qx * s.cw - 0.5, qy * s.ch - 0.5, ((i - 1) % s.cols) * s.cw, Math.floor((i - 1) / s.cols) * s.ch, s.cw, s.ch)),
    mask: (i, qx, qy) => (extra ? extra(qx * s.mw - 0.5, qy * s.mh - 0.5, (i % s.cols) * s.mw, s.mt + Math.floor(i / s.cols) * s.mh, s.mw, s.mh)[0] : 0),
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4, c = shade(x, y, [src[o] / 255, src[o + 1] / 255, src[o + 2] / 255], look, width, height, u);
    data[o] = Math.round(c[0] * 255); data[o + 1] = Math.round(c[1] * 255); data[o + 2] = Math.round(c[2] * 255);
    if (LETS_THROUGH.has(type)) data[o + 3] = Math.round(src[o + 3] * c[3]);
  }
}
