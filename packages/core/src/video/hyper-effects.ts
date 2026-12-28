/**
 * The "Hyperjumper Style" effects: hard colour, liquid warps, broken signals and light, made to be cut in for a few
 * frames at a time. They plug into the pro effects library like every other effect.
 *
 *  - HYPER_EFFECT_SPECS: labels, ranges and defaults. `amount` is the Strength dial of every one; 0 changes nothing.
 *  - hyperEffectUniforms: the one mapping from settings to the numbers both paths draw with.
 *  - applyHyperEffect: the CPU version, line for line the GLSL in hyper-effect-shaders.ts.
 *
 * Changes that jump instead of glide use `rate` (changes per second) and a pure hash of (seed, step), so the preview, the
 * export and a second export are the same picture.
 */
import { evened, isLightLed, lightUniforms, onItsOwnLight } from "./clip-light";
import { ELECTRIC_MODES } from "./electric-contour";
import { isLookEffectType, LOOK, LOOK_EFFECT_TYPES, LOOK_MOVES, type LookEffectType } from "./look-effects";
import { HYPER_LIGHT, HYPER_LIGHT_TYPES, type HyperLightType } from "./hyper-light-effects";
import { FLASHY, hyperQuickLookAt } from "./hyper-quick-looks";
import { advanced, blend, choice, clamp, colorOf, disc, fract, frameOf, GOLDEN, hash, luma, mix, n, noise, num, onlyWhen, point, rate, rgb, seeded, seedOf, smooth, softLuma, softPx, stepOf, strength, TAU, timeOf, toggle, type Fetch, type HyperUniforms, type Pixel, type Shade } from "./hyper-parts";
import type { ProEffectParamSpec, ProEffectSpec, ResolvedProParams } from "./pro-effects";

export const HYPER_EFFECT_TYPES = [
  "hyper-melt", "hyper-burn", "hyper-one-color", "hyper-blocks", "hyper-tv", "hyper-drift", "hyper-lens", "hyper-light-burst",
  "hyper-stretch", "hyper-relief", "hyper-band", "hyper-fractal", "hyper-rays", "hyper-projector", "hyper-invert", "hyper-holy-glow", "hyper-cutout",
  "hyper-flicker", "hyper-outline", "hyper-quick", "hyper-pull", ...HYPER_LIGHT_TYPES,
  // Not Hyperjumper looks: spots that motion tracking moves along. They only share this drawing code.
  "spot-hide", "spot-light",
  // The second effects pack (look-effects.ts) shares it as well.
  ...LOOK_EFFECT_TYPES,
] as const;
export type HyperEffectType = (typeof HYPER_EFFECT_TYPES)[number];

const SET: ReadonlySet<string> = new Set(HYPER_EFFECT_TYPES);
export const isHyperEffectType = (type: string): type is HyperEffectType => SET.has(type);

/** Cosine colour ramps: colour = a + b * cos(2 pi (t + d)). */
const PALETTES = {
  rainbow: [0.5, 0.5, 0.5, 0.95, 0.95, 0.95, 0, 0.67, 0.33],
  fire: [0.62, 0.28, 0.06, 0.5, 0.36, 0.1, 0, 0.08, 0.16],
  candy: [0.85, 0.4, 0.8, 0.45, 0.6, 0.45, 0, 0.5, 0.2],
  acid: [0.45, 0.58, 0.12, 0.5, 0.45, 0.3, 0.2, 0, 0.5],
  ice: [0.32, 0.55, 0.75, 0.34, 0.42, 0.3, 0.1, 0.2, 0.3],
} as const;
type Palette = keyof typeof PALETTES;
const palette: ProEffectParamSpec = {
  key: "palette", label: "Colors", kind: "select", default: "rainbow", neutral: "rainbow",
  options: [["rainbow", "Rainbow"], ["fire", "Fire"], ["candy", "Candy"], ["acid", "Acid"], ["ice", "Ice"]].map(([value, label]) => ({ value, label })),
};
const paletteUniforms = (p: ResolvedProParams) => {
  const v = PALETTES[p.palette as Palette] ?? PALETTES.rainbow;
  return { flat: p.palette === "candy" ? 1 : p.palette === "acid" ? 2 : 0, pa0: v[0], pa1: v[1], pa2: v[2], pb0: v[3], pb1: v[4], pb2: v[5], pd0: v[6], pd1: v[7], pd2: v[8] };
};

const spec = (type: HyperEffectType, label: string, description: string, params: readonly ProEffectParamSpec[]): ProEffectSpec =>
  ({ type, label, description, category: "Hyperjumper", params });

const spot: readonly ProEffectParamSpec[] = [...point(50, 50), num("width", "Width", 0, 200, 0.5, 25, "%"), num("height", "Height", 0, 200, 0.5, 35, "%")];

const SPECS: Readonly<Record<HyperEffectType, ProEffectSpec>> = {
  "hyper-melt": spec("hyper-melt", "Melt", "Bands of color follow the light in the picture while it warps like liquid", [
    strength(), num("bands", "Bands", 0.5, 12, 0.1, 1.8), num("speed", "Slide speed", 0, 5, 0.05, 0.8), num("warp", "Warp", 0, 400, 1, 70, "px"),
    num("ink", "Ink", 0, 100, 1, 0, "%"), num("inkIn", "Ink arrives over", 0, 5, 0.05, 0, "s", false), num("level", "Ink level", 0, 100, 1, 45, "%"),
    num("smooth", "Smoothness", 0, 10, 0.1, 3, "%"), toggle("whites", "Keep whites", true), num("holes", "Black holes", 0, 100, 1, 0, "%"), num("shade", "Picture shading", 0, 100, 1, 0, "%"), num("gray", "Stays gray", 0, 100, 1, 0, "%"), num("edge", "Edge softness", 0, 100, 1, 0, "%"), num("turn", "Turn colors", -360, 360, 1, 0, "°/s"), palette, ...seeded]),
  "hyper-burn": spec("hyper-burn", "Two-Tone Burn", "Squeezes the picture into two hot colors and white", [
    strength(), num("contrast", "Contrast", 0, 100, 1, 75, "%"), num("fine", "Fine detail", 0, 100, 1, 0, "%"), num("grain", "Grain in the bright parts", 0, 100, 1, 0, "%"), ...advanced(num("middle", "Middle gray", 0, 100, 1, 42, "%"), ...seeded), ...rgb("dark", "Dark", [150, 0, 0]), ...rgb("light", "Light", [255, 120, 0])]),
  "hyper-one-color": spec("hyper-one-color", "One-Color World", "The whole shot in one color, with glowing brights", [
    strength(), num("glow", "Glow", 0, 100, 1, 60, "%"), num("contrast", "Contrast", 0, 100, 1, 45, "%"), ...advanced(num("middle", "Middle gray", 0, 100, 1, 45, "%")), ...rgb("tint", "Color", [255, 40, 130])]),
  "hyper-blocks": spec("hyper-blocks", "Signal Blocks", "Strips of touching color blocks and thin broken lines across a clean picture", [
    strength(70), num("strips", "Strips", 1, 6, 1, 2), num("size", "Block size", 1, 50, 0.5, 9, "%"), num("lines", "Thin lines", 0, 100, 1, 50, "%"), num("bend", "Bend", 0, 100, 1, 40, "%"), rate(12), ...seeded]),
  "hyper-tv": spec("hyper-tv", "Dying TV", "Curved glass, moire lines, scratches and split color, a little different every frame", [
    strength(), num("curve", "Curve", 0, 100, 1, 35, "%"), num("lines", "Lines", 0, 100, 1, 45, "%"), num("split", "Color split", 0, 100, 1, 10, "px"),
    num("noise", "Noise", 0, 100, 1, 25, "%"), num("flicker", "Flicker", 0, 100, 1, 25, "%"), ...seeded]),
  "hyper-drift": spec("hyper-drift", "Line Drift", "Rows of the picture slide sideways by different amounts", [
    strength(), num("shift", "Shift", 0, 800, 1, 140, "px"), num("line", "Line height", 1, 200, 1, 5, "px"), rate(12), ...seeded]),
  "hyper-lens": spec("hyper-lens", "Face Lens", "A fisheye bulge that snaps between sizes", [
    strength(70), ...point(50, 42), num("radius", "Size", 5, 200, 1, 85, "%"), rate(10, "Snaps per second"), ...seeded]),
  "hyper-light-burst": spec("hyper-light-burst", "Light Burst", "Light grows from a point, stretching the colors out until the screen is white", [
    strength(50), ...point(50, 45), num("stretch", "Stretch", 0, 100, 1, 70, "%")]),
  "hyper-stretch": spec("hyper-stretch", "Stretch Melt", "Pulls the edges of the picture into long bands and bends them around a point", [
    strength(), num("angle", "Direction", 0, 360, 1, 0, "°"), ...point(50, 50), num("edge", "Keep", 0, 100, 1, 34, "%"),
    num("bend", "Bend", -360, 360, 1, 25, "°"), num("color", "Color", 0, 100, 1, 0, "%"),
    num("streaks", "Streaks", 0, 100, 1, 60, "%"), choice("shape", "Shape", [["bands", "Long bands"], ["rays", "Out from the center"]]), num("soft", "Smooth", 0, 100, 1, 0, "%"), rate(10, "Color changes per second"), ...seeded]),
  "hyper-relief": spec("hyper-relief", "Gray Relief", "Turns the picture into smooth gray depth, with the dark parts torn out to black", [
    strength(), num("depth", "Depth", 0, 10, 0.1, 4), num("smooth", "Smoothness", 0, 40, 0.1, 5, "%"), num("edge", "Black areas", 0, 100, 1, 40, "%"), num("seed", "Seed", 0, 9999, 1, 1, undefined, false)]),
  "hyper-band": spec("hyper-band", "Color Band", "A white figure on one flat band of color between black bars", [
    strength(), num("height", "Band height", 5, 100, 1, 55, "%"), num("level", "Figure level", 0, 100, 1, 50, "%"),
    num("bow", "Bow", 0, 100, 1, 40, "%"), num("lines", "Edge lines", 0, 100, 1, 60, "%"),
    toggle("invert", "Dark figure", false), choice("order", "Color order", [["random", "Random"], ["blue", "Blue, orange, turquoise, green, blue, red"]]), rate(6, "Color changes per second"), ...seeded]),
  "hyper-fractal": spec("hyper-fractal", "Mirror Fractal", "Mirrors the picture into a hard repeating pattern", [
    strength(), num("copies", "Copies", 1, 6, 1, 3), num("angle", "Angle", 0, 360, 1, 35, "°"), num("contrast", "Black and white", 0, 100, 1, 100, "%")]),
  "hyper-rays": spec("hyper-rays", "Streak Rays", "Colored streaks shoot out from the bright parts, or thin neon lines run across", [
    strength(), choice("mode", "Look", [["light", "From the light"], ["lines", "Thin lines"]]), num("clusters", "Clusters", 0, 8, 1, 4), num("length", "Length", 0, 100, 1, 60, "%"), num("near", "Near the subject", 0, 100, 1, 0, "%"), ...point(50, 45), ...rgb("ray", "Color", [255, 60, 30]), rate(12), ...seeded]),
  "hyper-projector": spec("hyper-projector", "Old Projector", "An oval of warm light on a dark wall; every new picture starts too bright and settles", [
    strength(), num("size", "Size", 20, 160, 1, 82, "%"), num("warmth", "Warmth", 0, 100, 1, 60, "%"), num("flicker", "Flicker", 0, 100, 1, 35, "%"),
    num("dust", "Dust", 0, 100, 1, 50, "%"), rate(6, "Pictures per second"),
    num("unstable", "Instability", 0, 100, 1, 0, "%"), num("shutter", "Shutter speed", 1, 30, 0.5, 12, "Hz"), num("blackout", "Blackout depth", 0, 100, 1, 65, "%"),
    ...advanced(num("oval", "Oval frame", 0, 100, 1, 100, "%"), num("jitter", "Mechanical jitter", 0, 20, 0.1, 2, "px"), num("vary", "Exposure variation", 0, 3, 0.05, 1.2, "EV"), num("double", "Double image", 0, 100, 1, 12, "%"), num("rolling", "Rolling shadow", 0, 100, 1, 35, "%"), num("missed", "Missed frames", 0, 50, 1, 8, "%")), ...seeded]),
  "hyper-invert": spec("hyper-invert", "Inverted Hit", "Turns the picture into its negative for a hit", [strength()]),
  "hyper-holy-glow": spec("hyper-holy-glow", "Holy Glow", "Bright areas bloom and throw rays, keeping their color", [
    strength(80), num("level", "Bright level", 0, 100, 1, 50, "%"), num("size", "Glow size", 0, 100, 1, 45, "%"), num("rays", "Rays", 0, 100, 1, 60, "%"), ...point(50, 40)]),
  "hyper-cutout": spec("hyper-cutout", "Person Cut-Out", "Takes away everything but the person, so the track below shows behind them", [strength()]),
  "hyper-flicker": spec("hyper-flicker", "Light Flicker", "The brightness jumps every few frames, like a broken lamp", [
    strength(80), rate(15), choice("pattern", "Pattern", [["random", "Random"], ["blink", "Bright and dark"], ["hit", "Flash and fade"], ["burst", "Burst: wild jumps"]]), num("dark", "Darkest", 0, 100, 1, 15, "%"), num("bright", "Brightest", 100, 1000, 1, 190, "%"), toggle("whites", "Keep whites", true), num("lines", "Keep the drawing", 0, 100, 1, 0, "%"), ...seeded]),
  "hyper-outline": spec("hyper-outline", "Neon Outline", "Draws thick white outlines with a colored glow, or lets short electric lines race around the person", [
    strength(), choice("mode", "Kind", [["steady", "Whole outline"], ["runner", "Electric: racing"], ["ignition", "Electric: igniting"], ["impact", "Electric: impact"], ["heartbeat", "Electric: heartbeat"], ["reverse", "Electric: gathering"]]),
    ...onlyWhen("mode", ["steady", undefined], num("width", "Line width", 1, 40, 0.5, 7, "px")), ...onlyWhen("mode", ELECTRIC_MODES, num("lines", "Lines", 1, 100, 1, 12), num("lineLength", "Line length", 2, 400, 1, 65, "px"), num("travel", "Travel speed", -2000, 2000, 10, 380, "px/s")),
    num("glow", "Glow size", 0, 200, 1, 55, "px"), ...onlyWhen("mode", ["steady", undefined], num("level", "Edge level", 1, 100, 1, 22, "%")), num("keep", "Picture", 0, 100, 1, 35, "%"), ...onlyWhen("mode", ["steady", undefined], num("fill", "Fill", 0, 100, 1, 50, "%"), num("rings", "Rings", 0, 100, 1, 0, "%"), num("broken", "Broken", 0, 100, 1, 0, "%"), rate(12, "Breaks anew per second")), ...rgb("tint", "Color", [255, 40, 160]),
    ...onlyWhen("mode", ELECTRIC_MODES, ...rgb("other", "Second color", [0, 239, 255]), ...advanced(num("power", "Glow power", 0, 500, 5, 180, "%"), num("thick", "Line thickness", 0.5, 25, 0.5, 3, "px"), num("jitter", "Electrical jitter", 0, 20, 0.1, 2, "px"), num("sparks", "Sparks", 0, 200, 1, 15), num("offset", "Distance from the edge", -50, 50, 0.5, 2, "px"), num("life", "Line lifetime", 0.02, 3, 0.01, 0.22, "s"), num("from", "Starting point", 0, 100, 1, 0, "%"),
      choice("direction", "Direction", [["mixed", "Both ways"], ["cw", "Clockwise"], ["ccw", "Counterclockwise"]]))), ...advanced(...seeded)]),
  "hyper-quick": spec("hyper-quick", "Quick Changes", "A burst of strong looks, a new one every few frames, then a rest on the plain picture", [
    strength(), rate(10), num("burst", "Burst length", 0.2, 10, 0.1, 1, "s"), num("rest", "Rest length", 0, 10, 0.1, 1, "s"), toggle("softer", "Softer, no hard flashes", false), ...seeded]),
  "hyper-pull": spec("hyper-pull", "Liquid Pull", "Drags the inside of a face or a picture sideways in long wet streaks, in bursts", [
    strength(), num("long", "Pull length", 5, 150, 1, 60, "%"), num("streaks", "Streaks", 0, 100, 1, 55, "%"), num("bulge", "Bulge", 0, 100, 1, 40, "%"), num("often", "How often", 0, 100, 1, 75, "%"),
    choice("way", "Direction", [["mixed", "Both ways"], ["right", "To the right"], ["left", "To the left"]]), rate(9), ...advanced(num("focusSize", "Only this far from the center (0: everywhere)", 0, 100, 1, 0, "%"), ...point(50, 50)), ...seeded]),
  ...(Object.fromEntries(HYPER_LIGHT_TYPES.map((type) => [type, spec(type, HYPER_LIGHT[type].label, HYPER_LIGHT[type].description, HYPER_LIGHT[type].params)])) as Record<HyperLightType, ProEffectSpec>),
  "spot-hide": { ...spec("spot-hide", "Hide a Spot", "Blurs, pixelates or covers one part of the picture, such as a face or a number plate", [
    strength(), ...spot, choice("style", "Style", [["blur", "Blur"], ["pixels", "Pixels"], ["solid", "One color"]]), num("size", "Blur size", 5, 100, 1, 45, "%"),
    choice("shape", "Shape", [["oval", "Oval"], ["box", "Box"]]), num("edge", "Soft edge", 0, 100, 1, 15, "%"), ...rgb("tint", "Color", [0, 0, 0])]), category: "Blur" },
  "spot-light": { ...spec("spot-light", "Spotlight", "Keeps one part of the picture bright and darkens the rest", [
    strength(), ...spot, num("dim", "Darken the rest", 0, 100, 1, 65, "%"), num("gray", "Gray the rest", 0, 100, 1, 40, "%"),
    choice("shape", "Shape", [["oval", "Oval"], ["box", "Box"]]), num("edge", "Soft edge", 0, 100, 1, 35, "%")]), category: "Stylize" },
  ...(Object.fromEntries(LOOK_EFFECT_TYPES.map((type) => [type, { type, label: LOOK[type].label, description: LOOK[type].description, category: LOOK[type].category, params: LOOK[type].params }])) as Record<LookEffectType, ProEffectSpec>),
};

/** Effects led by light can be fitted to the light of the clip they are on (clip-light.ts). */
export const HYPER_EFFECT_SPECS = Object.fromEntries(Object.entries(SPECS).map(([type, one]) =>
  [type, isLightLed(type) ? { ...one, params: [...one.params, ...advanced(toggle("fit", "Fit to the clip's light", true))] } : one])) as unknown as Readonly<Record<HyperEffectType, ProEffectSpec>>;

/** The ready-made versions in the "Hyperjumper Style" folder, next to the effects themselves. */
export const HYPER_PRESETS: readonly { readonly id: string; readonly type: HyperEffectType; readonly label: string; readonly description: string; readonly params: Record<string, number | string | boolean> }[] = [
  { id: "hyper-ink-snap", type: "hyper-melt", label: "Ink Snap", description: "Melt that collapses to pure black and white shapes", params: { ink: 100, inkIn: 0.4, bands: 2.5, warp: 110 } },
  { id: "hyper-melt-fire", type: "hyper-melt", label: "Fire Melt", description: "Melt in hot colors with few, wide bands", params: { palette: "fire", bands: 1.6, warp: 90 } },
  { id: "hyper-world-green", type: "hyper-one-color", label: "Green World", description: "The whole shot in one glowing green", params: { tintR: 40, tintG: 255, tintB: 90 } },
  { id: "hyper-world-gold", type: "hyper-one-color", label: "Gold World", description: "The whole shot in one glowing gold", params: { tintR: 255, tintG: 180, tintB: 30 } },
  { id: "hyper-world-red", type: "hyper-one-color", label: "Red World", description: "The whole shot in one glowing red", params: { tintR: 255, tintG: 20, tintB: 20 } },
  { id: "hyper-stretch-color", type: "hyper-stretch", label: "Stretch Melt Color", description: "Stretch Melt with a new color map every few frames", params: { color: 100, bend: 30 } },
  { id: "hyper-stretch-rays", type: "hyper-stretch", label: "Stretch Melt Rays", description: "Colored streaks run out from one point while the middle stays sharp", params: { color: 100, bend: 12, shape: "rays", edge: 34 } },
  { id: "hyper-melt-false", type: "hyper-melt", label: "False Color Map", description: "Loud colors drawn only by the light and dark of the picture, with some of it left gray", params: { warp: 0, speed: 0, smooth: 0.6, bands: 2.2, gray: 35, whites: false, shade: 25 } },
  { id: "hyper-melt-turning", type: "hyper-melt", label: "Turning Colors", description: "False colors with soft borders that move around the color wheel", params: { warp: 25, speed: 0.15, smooth: 0.8, bands: 1.6, edge: 75, turn: 90 } },
  { id: "hyper-melt-holes", type: "hyper-melt", label: "Black Hole Melt", description: "Melt with parts of the bands cut out to pure black", params: { holes: 60, bands: 2.4, palette: "candy" } },
  { id: "hyper-neon-glow", type: "hyper-holy-glow", label: "Neon Glow", description: "A wide, strong glow in the picture's own colors", params: { amount: 100, rays: 0, size: 70, level: 8 } },
  { id: "hyper-neon-rings", type: "hyper-outline", label: "Neon Rings", description: "A neon outline with fine red and purple lines spreading from it, for one or two frames", params: { rings: 85, fill: 60, glow: 40 } },
  { id: "hyper-neon-broken", type: "hyper-outline", label: "Broken Neon", description: "The outline is eaten away in small blocks, different ones every few frames", params: { broken: 45, fill: 25, glow: 70 } },
  { id: "hyper-burn-plasma", type: "hyper-burn", label: "Plasma", description: "Two hot colors that keep every crack and thread of the picture, with grain in the bright parts", params: { contrast: 55, fine: 70, grain: 35 } },
  { id: "hyper-neon-lines", type: "hyper-rays", label: "Neon Lines", description: "Clusters of sharp neon lines and small boxes behind the person", params: { mode: "lines", onlyOn: "background" } },
  { id: "hyper-pull-face", type: "hyper-pull", label: "Face Stretch", description: "A person's face slides and stretches sideways, a new way every few frames", params: { long: 45, bulge: 70, often: 85, rate: 12, onlyOn: "subject" } },
  { id: "hyper-pull-head", type: "hyper-pull", label: "Head Pull", description: "Only the head is dragged into ragged wet streaks, and the rest of the shot stays still", params: { long: 76, streaks: 65, bulge: 90, often: 85, rate: 12, focusSize: 34 } },
  { id: "hyper-pull-smear", type: "hyper-pull", label: "Wet Streaks", description: "The whole picture is dragged into long thin streaks", params: { long: 130, streaks: 90, bulge: 20, often: 100, rate: 12 } },
  { id: "hyper-wild-light", type: "hyper-flicker", label: "Wild Light", description: "The light jumps from nearly black to nearly white, almost every frame", params: { amount: 100, pattern: "burst", rate: 30, dark: 12, bright: 550, lines: 80 } },
  { id: "hyper-threads-red", type: "hyper-threads", label: "Red Threads", description: "Red glowing threads that slide over a dark shot", params: {} },
  { id: "hyper-threads-grid", type: "hyper-threads", label: "Laser Grid", description: "Thick red beams in front, thin ones behind, crossing each other", params: { pattern: "grid", count: 7, width: 12, glow: 90, wave: 0, angle: 9, slide: 4, vary: 90, depth: 80, power: 140, white: 5 } },
  { id: "hyper-word-glow-violet", type: "hyper-word-glow", label: "Burning Words", description: "Words in white light with a wide violet glow and sparks", params: {} },
  { id: "hyper-word-glow-soft", type: "hyper-word-glow", label: "Quiet Words", description: "Small white words with a little light around them", params: { size: 45, power: 80, tintR: 255, tintG: 250, tintB: 240, sparks: 0 } },
  { id: "hyper-shutter-family", type: "hyper-projector", label: "Family Film", description: "An old home film whose light breathes a little", params: { amount: 80, oval: 0, warmth: 40, flicker: 10, rate: 0, dust: 30, unstable: 25, shutter: 6, blackout: 20, missed: 4 } },
  { id: "hyper-shutter-forgotten", type: "hyper-projector", label: "Forgotten Cinema", description: "A worn projector: uneven light, a passing shadow and frames that go missing", params: { amount: 100, oval: 0, warmth: 15, flicker: 0, rate: 0, dust: 35, unstable: 75, shutter: 12, blackout: 65 } },
  { id: "hyper-shutter-failure", type: "hyper-projector", label: "Projector Failure", description: "The light nearly dies and comes back with a jolt", params: { amount: 100, oval: 0, warmth: 15, flicker: 0, rate: 0, dust: 45, unstable: 100, shutter: 19, blackout: 95, missed: 22, vary: 2, jitter: 5, double: 30, rolling: 60 } },
  { id: "hyper-gem-clear", type: "hyper-gem", label: "Clear Crystal", description: "A small, quiet crystal in front of the shot", params: { amount: 85, size: 30, bend: 1.25, facets: 6, fire: 20 } },
  { id: "hyper-gem-diamond", type: "hyper-gem", label: "Diamond Vision", description: "A turning diamond that shows the face in many pieces", params: { size: 60 } },
  { id: "hyper-gem-prison", type: "hyper-gem", label: "Reality Prison", description: "The whole shot caught in a huge, many-sided gem", params: { size: 90, bend: 2.35, facets: 16, fire: 80, hops: 3 } },
  { id: "hyper-electric-static", type: "hyper-outline", label: "Static Charge", description: "A few small sparks of light along the edge of the person", params: { mode: "ignition", amount: 75, keep: 100, lines: 5, lineLength: 35, travel: 180, glow: 12, tintR: 0, tintG: 239, tintB: 255, otherR: 255, otherG: 35, otherB: 138 } },
  { id: "hyper-electric-witness", type: "hyper-outline", label: "Electric Witness", description: "Short electric lines race around the person", params: { mode: "runner", keep: 70, lines: 12, lineLength: 65, travel: 380, glow: 15, tintR: 0, tintG: 239, tintB: 255, otherR: 255, otherG: 35, otherB: 138 } },
  { id: "hyper-electric-overload", type: "hyper-outline", label: "Overloaded", description: "Far too much power: long lines, wide glow and sparks", params: { mode: "runner", keep: 45, lines: 34, lineLength: 130, travel: 1150, glow: 18, power: 170, thick: 3.5, jitter: 5, sparks: 50, tintR: 0, tintG: 239, tintB: 255, otherR: 255, otherG: 35, otherB: 138 } },
  { id: "hyper-light-museum", type: "hyper-detail-light", label: "Soft Museum", description: "A quiet light on the picture, as in a gallery", params: { amount: 60, power: 0.4, rescue: 45, guard: 68, floor: 35, knee: 75, radius: 5, shadow: 55, keep: 50, glow: 20, limit: 0.35 } },
  { id: "hyper-light-interrogation", type: "hyper-detail-light", label: "Divine Interrogation", description: "A far too strong light out of the dark that still shows every line of a face", params: { power: 4.2, rescue: 95, guard: 100, floor: 6, knee: 48, radius: 9, shadow: 100, keep: 14, glow: 165, vary: 38, limit: 1.1 } },
  { id: "hyper-plaster-gallery", type: "hyper-plaster", label: "Gallery Wall", description: "A finely plastered wall with hardly any damage", params: { amount: 80, rough: 30, grain: 80, catch: 70, cracks: 0, loss: 3, pits: 12, height: 45, shine: 5 } },
  { id: "hyper-plaster-cathedral", type: "hyper-plaster", label: "Abandoned Cathedral", description: "Peeling paint and cracks with light almost along the wall", params: { rough: 62, grain: 125, catch: 125, cracks: 48, crackWidth: 2.4, loss: 44, pits: 28, height: 26, occlusion: 55, tintMix: 25 } },
  { id: "hyper-plaster-fossil", type: "hyper-plaster", label: "The Fossil Room", description: "The picture pressed into black volcanic stone", params: { kind: "stone", rough: 72, grain: 190, catch: 150, cracks: 62, crackWidth: 4, pits: 60, bumps: 95, height: 22, occlusion: 70, shadows: 90, warp: 65, tintR: 120, tintG: 104, tintB: 96, tintMix: 55 } },
];

/** Quick Changes is not drawn itself: at every moment it is one of the other effects. Needs `time` to be the clip's own. */
export function resolveQuickChanges<T extends { type: string; params: Record<string, unknown> }>(effect: T): T {
  if (effect.type !== "hyper-quick") return effect;
  const of = (key: string, def: number) => { const v = effect.params[key]; return typeof v === "number" && Number.isFinite(v) ? v : def; };
  const look = hyperQuickLookAt(of("time", 0), { rate: of("rate", 10), burst: Math.max(0.05, of("burst", 1)), rest: of("rest", 1), seed: Math.floor(of("seed", 1)), softer: effect.params.softer === true });
  if (!look) return { ...effect, params: { ...effect.params, amount: 0 } };
  const { onlyOn, clipLight } = effect.params;
  return { ...effect, type: look.type, params: { ...look.params, amount: (Number(look.params.amount) * of("amount", 100)) / 100, time: of("time", 0), ...(onlyOn !== undefined ? { onlyOn } : {}), ...(clipLight !== undefined ? { clipLight } : {}) } };
}

/** A lamp that goes mad: a new level nearly every step, mostly very dark or very bright, and now and then one that stays for two. Levels are even in exposure, as the eye sees them. */
function burstLight(seed: number, step: number, dark: number, bright: number): number {
  const stays = (at: number) => at > 0 && hash(seed, at, 62) < 0.3, from = stays(step) && !stays(step - 1) ? step - 1 : step;
  const roll = hash(seed, from, 61), far = roll < 0.5 ? 0.5 * (2 * roll) ** 1.7 : 1 - 0.5 * (2 - 2 * roll) ** 1.7, low = Math.max(0.03, dark);
  return low * (Math.max(low, bright) / low) ** far;
}

/** About how many times in one second this effect flashes the whole picture. */
export function hyperEffectFlashes({ type, enabled, params }: { readonly type: string; readonly enabled?: boolean; readonly params: Readonly<Record<string, unknown>> }): number {
  if (enabled === false || (type !== "hyper-quick" && type !== "hyper-flicker")) return 0;
  const p = Object.fromEntries(HYPER_EFFECT_SPECS[type].params.map(({ key, default: def }) => [key, params[key] ?? def])), rate = Number(p.rate);
  if (Number(p.amount) < 25 || rate <= 0) return 0;
  if (type === "hyper-flicker") return Number(p.bright) - Number(p.dark) < 25 ? 0 : Math.round(rate * (p.pattern === "hit" ? 1 : p.pattern === "blink" ? 0.5 : p.pattern === "burst" ? 0.4 : 0.35));
  // Every hard look comes and goes: one flash.
  let flashes = 0;
  for (let i = 0; i < rate; i++) if (FLASHY.has(resolveQuickChanges({ type, params: { ...p, time: i / rate } }).type)) flashes++;
  return flashes;
}

/** Effects whose picture depends on the clip's own time; the renderer adds it to `time`. */
export const HYPER_TIME_DRIVEN: readonly HyperEffectType[] =
  HYPER_EFFECT_TYPES.filter((type) => HYPER_EFFECT_SPECS[type].params.some((param) => param.key === "time"));

export const isHyperNeutral = (p: ResolvedProParams): boolean => n(p, "amount") <= 0;

/** How far the lens is open at each snap: mostly wide, sometimes pinched. */
const LENS_SNAPS = [1, 0.25, -0.45, 0.7, 0.1, 0.9, -0.2];
/** How bright the projector's lamp is on this frame. A little flicker trembles; a lot of it jumps between nearly out and far too bright. */
const lampOf = (flicker: number, roll: number): number =>
  mix(1 + flicker * (roll - 0.7), roll < 0.36 ? 0.14 + roll * 0.7 : roll > 0.78 ? 2 + (roll - 0.78) * 9 : 0.4 + roll * 0.9, smooth(0.4, 1, flicker));

export function hyperEffectUniforms(type: HyperEffectType, p: ResolvedProParams): HyperUniforms {
  const amount = Math.min(1, Math.max(0, n(p, "amount") / 100)), own = ownUniforms(type, p, amount);
  return isLightLed(type) ? { ...own, ...lightUniforms(type, p, amount) } : own;
}

/** A turn around the color wheel that keeps how light a color is. */
const hueTurn = (degrees: number) => { const a = ((degrees % 360) * Math.PI) / 180; return { hueCos: Math.cos(a), hueSin: Math.sin(a) }; };

function ownUniforms(type: HyperEffectType, p: ResolvedProParams, amount: number): HyperUniforms {
  const pct = (key: string) => n(p, key) / 100;
  const rad = (key: string) => (n(p, key) * Math.PI) / 180;
  if (isLookEffectType(type)) return LOOK[type].uniforms(p, amount);
  switch (type) {
    case "hyper-melt":
      // The slide wraps after a whole turn, so long clips keep their precision on the graphics card.
      return { amount, bands: n(p, "bands"), slide: (timeOf(p) * n(p, "speed")) % 1, flow: timeOf(p) % 4096, warp: n(p, "warp"), level: pct("level"), seed: seedOf(p),
        // In eighths, so the ink cuts from one picture to the next and never glides.
        ink: Math.ceil(amount * pct("ink") * (n(p, "inkIn") > 0 ? Math.min(1, timeOf(p) / n(p, "inkIn")) : 1) * 8 - 1e-6) / 8,
        smooth: pct("smooth"), whites: p.whites === false ? 0 : 1, holes: pct("holes"), shade: pct("shade"), gray: pct("gray"), edge: pct("edge"), ...hueTurn(timeOf(p) * n(p, "turn")), ...paletteUniforms(p) };
    case "hyper-burn":
      return { amount, middle: pct("middle"), contrast: 1 + pct("contrast") * 5, fine: pct("fine"), grain: pct("grain"), frame: frameOf(p) % 4096, seed: seedOf(p), ...colorOf(p, "dark", "a"), ...colorOf(p, "light", "b") };
    case "hyper-one-color":
      return { amount, glow: pct("glow"), middle: pct("middle"), contrast: 1 + pct("contrast") * 2, ...colorOf(p, "tint", "c") };
    case "hyper-blocks":
      return { amount, strips: Math.round(n(p, "strips")), size: pct("size"), lines: pct("lines"), bend: pct("bend"), step: stepOf(p), seed: seedOf(p) };
    case "hyper-tv":
      return { amount, curve: pct("curve") * amount, lines: pct("lines") * amount, split: n(p, "split") * amount, noise: pct("noise") * amount,
        gain: 1 + pct("flicker") * amount * (hash(seedOf(p), frameOf(p), 5) - 0.6), frame: frameOf(p), seed: seedOf(p) };
    case "hyper-drift":
      return { shift: n(p, "shift") * amount, line: Math.max(1, n(p, "line")), step: stepOf(p), seed: seedOf(p) };
    case "hyper-lens": {
      const snap = n(p, "rate") > 0 ? LENS_SNAPS[Math.floor(hash(seedOf(p), stepOf(p), 1) * LENS_SNAPS.length)] : 1;
      const a = amount * snap;
      return { e: a >= 0 ? 1 + a * 1.6 : 1 / (1 - a * 1.6), cx: pct("centerX"), cy: pct("centerY"), radius: pct("radius") };
    }
    case "hyper-light-burst":
      return { amount, cx: pct("centerX"), cy: pct("centerY"), stretch: pct("stretch") };
    case "hyper-stretch":
      return { amount, dx: Math.cos(rad("angle")), dy: Math.sin(rad("angle")), cx: pct("centerX"), cy: pct("centerY"), edge: pct("edge"), bend: rad("bend") * amount,
        color: pct("color"), streaks: pct("streaks"), soft: pct("soft"), rays: p.shape === "rays" ? 1 : 0, seed: seedOf(p), hue: hash(seedOf(p), stepOf(p), 2), bands: 1 + 3 * hash(seedOf(p), stepOf(p), 3) };
    case "hyper-relief":
      return { amount, depth: n(p, "depth"), smooth: pct("smooth"), edge: pct("edge"), seed: seedOf(p) };
    case "hyper-band": {
      const step = stepOf(p);
      // Never the same colour twice in a row.
      const pick = p.order === "blue" ? BAND_ORDER[step % BAND_ORDER.length] : (seedOf(p) + step * 2 + (hash(seedOf(p), step >> 1, 4) > 0.5 ? 0 : 5)) % BAND_COLORS.length;
      const [c0, c1, c2] = BAND_COLORS[pick];
      return { amount, half: pct("height") / 2, level: pct("level"), bow: pct("bow"), lines: pct("lines"), step, seed: seedOf(p), invert: p.invert === true ? 1 : 0, c0, c1, c2 };
    }
    case "hyper-fractal":
      return { amount, copies: Math.round(n(p, "copies")), ca: Math.cos(rad("angle")), sa: Math.sin(rad("angle")), contrast: pct("contrast") };
    case "hyper-rays":
      return { amount, thin: p.mode === "lines" ? 1 : 0, clusters: n(p, "clusters"), length: pct("length"), near: pct("near"), cx: pct("centerX"), cy: pct("centerY"), ...colorOf(p, "ray", "c"), step: stepOf(p), seed: seedOf(p) };
    case "hyper-projector": {
      const since = n(p, "rate") > 0 ? timeOf(p) - stepOf(p) / n(p, "rate") : 1;
      const wild = pct("unstable"), t = timeOf(p), seed = seedOf(p), hz = n(p, "shutter");
      // The shutter's own rhythm: its turns come early and late, so it never beats evenly.
      const turn = (at: number) => { const i = Math.floor(at), late = 0.55 * hash(seed, i, 81); return at - i < late ? i - 1 : i; }, event = turn(t * hz), roll = hash(seed, event, 82);
      const shut = roll < pct("missed") + 0.25 * wild * pct("missed"), light = shut ? 1 - pct("blackout") : Math.pow(2, (hash(seed, event, 83) * 2 - 1.25) * n(p, "vary"));
      const at = (salt: number) => (hash(seed, event, salt) * 2 - 1) * n(p, "jitter") * wild, twice = hash(seed, event, 86) < 0.45 ? 1 : 0.25;
      return { amount, size: pct("size"), warmth: pct("warmth"), dust: pct("dust"), frame: frameOf(p), seed, oval: pct("oval"), jx: at(84), jy: at(85) * 1.6 + (hash(seed, event, 87) < 0.1 * wild ? n(p, "jitter") * 6 : 0),
        double: pct("double") * wild * twice, dx: (hash(seed, event, 88) - 0.5) * 0.03, dy: 0.012 + 0.03 * hash(seed, event, 89), rolling: pct("rolling") * wild, roll: (((t * hz * 0.31 + 0.6 * noise(t * 1.7, 0.5, seed)) % 1) + 1) % 1,
        gain: (1 + 1.2 * Math.exp(-Math.max(0, since) * 24)) * lampOf(pct("flicker"), hash(seed, frameOf(p), 6)) * mix(1, light, wild) };
    }
    case "hyper-holy-glow":
      return { amount, level: pct("level"), size: pct("size"), rays: pct("rays"), cx: pct("centerX"), cy: pct("centerY") };
    case "hyper-flicker": {
      const step = stepOf(p), since = n(p, "rate") > 0 ? timeOf(p) * n(p, "rate") - step : 0, dark = pct("dark"), bright = pct("bright");
      const roll = hash(seedOf(p), step, 61), at = p.pattern === "blink" ? (step + seedOf(p)) % 2 : p.pattern === "hit" ? 1 - Math.min(1, Math.max(0, since)) : roll;
      if (p.pattern === "burst") return { white: 0.55, whites: p.whites === false ? 0 : 1, lines: pct("lines"), gain: 1 + (burstLight(seedOf(p), step, dark, bright) - 1) * amount };
      return { white: 0.72, whites: p.whites === false ? 0 : 1, lines: pct("lines"), gain: 1 + (dark + (bright - dark) * at - 1) * amount };
    }
    case "hyper-pull": {
      const step = stepOf(p), since = n(p, "rate") > 0 ? timeOf(p) * n(p, "rate") - step : 1, eased = 1 - (1 - Math.min(1, Math.max(0, since))) ** 2;
      // It keeps sliding while one burst holds; between bursts the picture is plain. The first moment always pulls.
      return { cx: pct("centerX"), cy: pct("centerY"), focusSize: pct("focusSize"), flip: hash(seedOf(p), step, 92) > 0.5 ? 1 : 0, pull: (step === 0 ? pct("often") > 0 : hash(seedOf(p), step, 91) < pct("often")) ? amount * mix(0.6, 1, eased) : 0, long: pct("long"), streaks: pct("streaks"), bulge: pct("bulge"), way: p.way === "right" ? 1 : p.way === "left" ? -1 : 0, step, seed: seedOf(p) };
    }
    case "hyper-outline":
      return { amount, width: n(p, "width"), glow: n(p, "glow"), level: pct("level"), keep: pct("keep"), fill: pct("fill"), rings: pct("rings"), broken: pct("broken"), step: stepOf(p) % 4096, seed: seedOf(p), ...colorOf(p, "tint", "c") };
    case "spot-hide":
      return { amount, cx: pct("centerX"), cy: pct("centerY"), hw: pct("width") / 2, hh: pct("height") / 2, box: p.shape === "box" ? 1 : 0, edge: pct("edge") * 0.5 + 0.004,
        style: p.style === "solid" ? 2 : p.style === "pixels" ? 1 : 0, size: pct("size"), ...colorOf(p, "tint", "c") };
    case "spot-light":
      return { amount, cx: pct("centerX"), cy: pct("centerY"), hw: pct("width") / 2, hh: pct("height") / 2, box: p.shape === "box" ? 1 : 0, edge: pct("edge") + 0.004, dim: pct("dim"), gray: pct("gray") };
    case "hyper-detail-light":
    case "hyper-plaster":
    case "hyper-gem":
    case "hyper-threads":
    case "hyper-word-glow":
      return HYPER_LIGHT[type].uniforms(p, amount);
    case "hyper-quick":
    case "hyper-invert":
    case "hyper-cutout":
      return { amount };
  }
}

const BAND_COLORS: readonly (readonly [number, number, number])[] = [
  [0.93, 0.07, 0.12], [0.05, 0.2, 0.95], [0.98, 0.82, 0.05], [0.05, 0.72, 0.3], [0.97, 0.2, 0.62], [0.98, 0.45, 0.05], [0.45, 0.1, 0.85], [0.04, 0.85, 0.75],
];

const BAND_ORDER = [1, 5, 7, 3, 1, 0] as const;

export type { HyperUniforms } from "./hyper-parts";

/* ---------------------------------------------- the CPU version ---------------------------------------------- */

const ramp = (t: number, u: HyperUniforms): Pixel => [
  clamp(u.pa0 + u.pb0 * Math.cos(TAU * (t + u.pd0)), 0, 1), clamp(u.pa1 + u.pb1 * Math.cos(TAU * (t + u.pd1)), 0, 1), clamp(u.pa2 + u.pb2 * Math.cos(TAU * (t + u.pd2)), 0, 1)];
/** Candy and acid: six flat colors a turn. */
const FLAT: readonly (readonly Pixel[])[] = [
  [[1, 1, 0], [0, 1, 1], [1, 0, 0.9], [1, 1, 0], [1, 0.25, 0.75], [0.15, 0.85, 1]],
  [[1, 0.92, 0], [1, 0.5, 0], [1, 1, 0.1], [0, 0.95, 0.95], [0.75, 1, 0], [1, 0.68, 0]],
];
/** How far inside a round dot a point is; one dot of its own size in every square of the grid. */
const dots = (x: number, y: number, salt: number): number => {
  const xi = Math.floor(x), yi = Math.floor(y), r = 0.08 + 0.4 * hash(xi, yi, salt) * hash(xi, yi, salt + 1);
  return r - Math.hypot(x - xi - mix(r, 1 - r, hash(xi, yi, salt + 2)), y - yi - mix(r, 1 - r, hash(xi, yi, salt + 3)));
};
/** Deep blue, cyan, white, magenta and a little yellow. */
const neon = (t: number): Pixel => {
  t = fract(t);
  let c: Pixel = [0.1, 0, 0.72];
  c = blend(c, [0, 1, 1], smooth(0.14, 0.22, t));
  c = blend(c, [1, 1, 1], smooth(0.38, 0.44, t));
  c = blend(c, [1, 0.08, 0.9], smooth(0.54, 0.62, t));
  c = blend(c, [1, 1, 0.1], smooth(0.8, 0.83, t));
  return blend(c, [0.1, 0, 0.72], smooth(0.88, 0.96, t));
};
/** The colors of a broken signal: red, green, blue, yellow, pink, white, black, cyan. */
const signal = (kind: number): Pixel =>
  kind < 1 ? [1, 0, 0] : kind < 2 ? [0, 1, 0] : kind < 3 ? [0, 0, 1] : kind < 4 ? [1, 1, 0] : kind < 5 ? [1, 0, 0.6] : kind < 6 ? [1, 1, 1] : kind < 7 ? [0, 0, 0] : [0, 1, 1];
/** One thin line made of colored pieces with gaps, drawn over `c`; some pieces take the color `own`. Lines thinner than a pixel fade instead. */
const brokenLine = (c: Pixel, x: number, off: number, w: number, h: number, salt: number, step: number, thick = 1, own: Pixel | null = null): Pixel => {
  const tall = (h / 1080) * (1.5 + 3.5 * hash(salt, step, 71)) * thick;
  if (Math.abs(off) > Math.max(0.5, tall / 2)) return c;
  const long = h * (0.03 + 0.12 * hash(salt, step, 72)), piece = Math.floor(x / long), from = (hash(salt, step, 73) * 1.3 - 0.3) * w, id = salt * 37 + piece;
  if (x < from || x > from + w * (0.25 + 0.6 * hash(salt, step, 74)) || hash(id, step, 75) < 0.22) return c;
  const color = own && hash(id, step, 79) < 0.45 ? own : signal([7, 4, 0, 1, 5, 7, 2, 3][Math.floor(hash(id, step, 76) * 8)]);
  return blend(c, color, Math.min(1, tall));
};

/** 1 inside a spot, 0 outside. The soft edge lies outside, so what the spot covers is covered whole. */
const spotAt = (x: number, y: number, w: number, h: number, u: HyperUniforms): number => {
  const dx = Math.abs((x + 0.5) / w - u.cx) / Math.max(u.hw, 1e-4), dy = Math.abs((y + 0.5) / h - u.cy) / Math.max(u.hh, 1e-4);
  const d = u.box > 0.5 ? Math.max(dx, dy) : Math.hypot(dx, dy);
  return 1 - smooth(1, 1 + u.edge, d);
};

/** Of the six colors of a turn, these lose theirs one after the other. */
const GRAY_ORDER = [3, 0, 5, 2, 4, 1];
const grayBand = (band: number, share: number) => clamp(share * 6 - GRAY_ORDER[((band % 6) + 6) % 6], 0, 1);

const SHADE: Record<HyperEffectType, Shade> = {
  "hyper-melt": (x, y, own, fetch, _w, h, u) => {
    const s = h * 0.2, f = u.flow;
    const wx = noise(x / s + f * 0.31, y / s - f * 0.23, u.seed) + 0.5 * noise((x * 2.3) / s - f * 0.4, (y * 2.3) / s, u.seed + 1) - 0.75;
    const wy = noise(x / s - f * 0.27, y / s + f * 0.35, u.seed + 2) + 0.5 * noise((x * 2.3) / s, (y * 2.3) / s + f * 0.45, u.seed + 3) - 0.75;
    const k = u.warp * u.amount * 1.6, qx = x + wx * k, qy = y + wy * k, c = fetch(qx, qy), sharp = softLuma(fetch, qx, qy, h * 0.003);
    const l = u.smooth > 0 ? disc(fetch, qx, qy, h * u.smooth * 1.5, 0, h * u.smooth * 0.25)[0] * 0.8 + sharp * 0.2 : sharp;
    // Six pure colors a turn, each held flat, so the lines crowd together only where the light changes.
    const phase = l * u.bands - u.slide, six = phase * 6, part = fract(six), lo = mix(0.42, 0, u.edge), hi = 1 - lo, held = (Math.floor(six) + smooth(mix(0.2, 0, u.edge), mix(0.8, 1, u.edge), part)) / 6;
    const v = mix(1, 0.3 + 0.8 * Math.sqrt(clamp(l, 0, 1)), u.shade);
    let col = ramp(held, u);
    if (u.flat > 0) {
      // Flat islands with a thin violet line around each.
      const colors = FLAT[u.flat - 1], k = Math.floor(six) + 12, edge = (1 - smooth(0.03, 0.1, Math.abs(part - 0.5))) * (1 - u.edge);
      col = blend(blend(colors[((k % 6) + 6) % 6], colors[(((k + 1) % 6) + 6) % 6], smooth(lo, hi, part)), u.flat > 1.5 ? [0.1, 0.35, 0.3] : [0.45, 0.1, 0.85], edge * 0.9);
    }
    if (u.hueCos < 1) {
      const mid = (col[0] + col[1] + col[2]) / 3 * (1 - u.hueCos), k = u.hueSin / Math.sqrt(3), [r, g, b] = col;
      col = [clamp(r * u.hueCos + (b - g) * k + mid, 0, 1), clamp(g * u.hueCos + (r - b) * k + mid, 0, 1), clamp(b * u.hueCos + (g - r) * k + mid, 0, 1)];
    }
    if (u.gray > 0) {
      const at = Math.floor(six), from = grayBand(at, u.gray), to = grayBand(at + 1, u.gray), g = clamp(l * 1.1, 0, 1);
      col = blend(col, [g, g, g], mix(from, to, smooth(lo, hi, part)));
    }
    const hole = fract(l * u.bands * 0.6) < u.holes * 0.6 ? 0 : 1, white = u.whites * Math.max(smooth(0.8, 0.9, sharp), smooth(0.68, 0.92, l) * 0.8);
    const out = blend(u.warp > 0 ? c : own, [0, 1, 2].map((i) => clamp(mix(col[i] * v * hole, 1, Math.max(white, u.whites * 0.45 * smooth(0.5, 0.85, l))), 0, 1)), u.amount);
    if (u.ink <= 0) return out;
    // Every point flips by itself: specks and thin lines first, then they grow into the whole shape.
    const grain = h * mix(0.012, 0.05, u.ink * u.ink);
    if (noise(x / (h * 0.07), y / (h * 0.07), u.seed + 9) > 0.62 + u.ink * 1.2) return out;
    const mx = mix(x, qx, 0.4), my = mix(y, qy, 0.4), big = grain * 2.6, small = grain * 1.1;
    const specks = Math.max(Math.max(dots(mx / big, my / big, u.seed + 5), dots(mx / small, my / small, u.seed + 25)) - 0.08, noise(qx / grain, qy / grain, u.seed + 5) - mix(1, 0.7, u.ink));
    const lines = 0.009 - Math.abs(noise(qx / (h * 0.11), qy / (h * 0.07), u.seed + 6) - 0.5);
    const shape = mix(l, 0.5 + 0.5 * Math.sin(TAU * phase), 0.3) - u.level, ink = mix(Math.max(specks * 2, lines * 4), shape * 2, u.ink * u.ink) > 0 ? 1 : 0;
    return [ink, ink, ink];
  },
  "hyper-burn": (x, y, own, fetch, _w, h, u) => {
    const l = clamp((luma(own) - u.middle) * u.contrast + 0.42, 0, 1);
    const a: Pixel = [u.a0, u.a1, u.a2], b: Pixel = [u.b0, u.b1, u.b2];
    const c = l < 0.5 ? blend([a[0] * 0.25, a[1] * 0.25, a[2] * 0.25], b, smooth(0, 0.5, l) * 0.999) : blend(b, [1, 1, 1], smooth(0.62, 0.95, l));
    const d = l < 0.5 ? blend(c, a, 1 - Math.abs(l - 0.25) * 4) : c;
    if (u.fine > 0 || u.grain > 0) {
      // The cracks and threads the two colors swallowed, laid back on top.
      const at = luma(own), lost = u.fine > 0 ? ((at - softLuma(fetch, x, y, h * 0.0025)) * 2.4 + (at - softLuma(fetch, x, y, h * 0.007)) * 1.6) * u.fine : 0;
      const add = clamp(lost, -0.75, 0.75) + (hash(x, y, u.seed + u.frame) - 0.5) * u.grain * 0.55 * smooth(0.3, 0.7, l);
      for (let k = 0; k < 3; k++) d[k] = clamp(d[k] * (1 + Math.min(0, add)) + Math.max(0, add) * mix(b[k], 1, 0.5), 0, 1);
    }
    return blend(own, d, u.amount);
  },
  "hyper-one-color": (x, y, own, fetch, _w, h, u) => {
    let g = 0;
    if (u.glow > 0) for (let i = 0; i < 32; i++) {
      const r = h * 0.09 * Math.sqrt((i + 0.5) / 32), t = i * GOLDEN;
      g += Math.max(0, luma(fetch(x + r * Math.cos(t), y + r * Math.sin(t))) - 0.55);
    }
    const l = clamp((luma(own) - u.middle) * u.contrast + 0.45, 0, 1), glow = (g / 32) * u.glow * 2.6, top = smooth(0.7, 1, l) * 0.85;
    const c = [u.c0, u.c1, u.c2].map((v) => clamp(mix(v * l * 1.15, 1, top) + v * glow, 0, 1)) as Pixel;
    return blend(own, c, u.amount);
  },
  "hyper-blocks": (x, y, own, fetch, w, h, u) => {
    const s = u.size * h, across = ((x + 0.5) / w - 0.5) * 2;
    let c: Pixel = [own[0], own[1], own[2]];
    for (let i = 0; i < 6; i++) {
      if (i >= u.strips) break;
      const id = u.seed + i * 17, rows = 1 + Math.floor(hash(id, u.step, 11) * 2.6), arc = (hash(id, u.step, 12) * 2 - 1) * u.bend * h * 0.12 * across * across;
      let at = y + arc - (hash(id, u.step, 13) * 1.06 - 0.03) * h + rows * u.size * h * 0.5, row = -1;
      // Every row has its own height.
      for (let r = 0; r < rows && at >= 0; r++) {
        const tall = u.size * h * mix(0.3, 1.9, hash(id * 5 + r, u.step, 20));
        if (at < tall) { row = r; break; }
        at -= tall;
      }
      if (row < 0) continue;
      const cut = id * 131 + row, long = u.amount * (0.45 + 0.9 * hash(cut, u.step, 14)), from = hash(cut, u.step, 15) * Math.max(0, 1 - long), along = (x + 0.5) / w;
      if (along < from || along > from + long) continue;
      const place = (x + hash(cut, u.step, 16) * s * 3) / (s * (1 + Math.floor(hash(cut, u.step, 17) * 3))), col = Math.floor(place), kind = Math.floor(hash(cut * 7 + col, u.step, 18) * 9.5);
      c = kind < 8 ? signal(kind) : (fetch((x + w * (0.2 + 0.6 * hash(cut * 7 + col, u.step, 19))) % w, y).slice(0, 3) as Pixel);
      // A few strips run their colors into each other.
      if (hash(cut, u.step, 24) < 0.25) c = blend(c, signal(Math.min(7, Math.floor(hash(cut * 7 + col + 1, u.step, 18) * 9.5))), smooth(0.35, 1, place - col));
    }
    for (let i = 0; i < 10; i++) {
      if (i >= u.lines * u.amount * 10) break;
      const id = u.seed + 200 + i, arc = (hash(id, u.step, 12) * 2 - 1) * u.bend * h * 0.12 * across * across;
      c = brokenLine(c, x, y + arc - hash(id, u.step, 13) * h, w, h, id, u.step);
    }
    return c;
  },
  "hyper-tv": (x, y, _own, fetch, w, h, u) => {
    let dx = ((x + 0.5) / w - 0.5) * 2, dy = ((y + 0.5) / h - 0.5) * 2;
    const r2 = dx * dx + dy * dy, bow = 1 + u.curve * 0.16 * r2;
    dx *= bow; dy *= bow;
    const qx = (dx / 2 + 0.5) * w - 0.5, qy = (dy / 2 + 0.5) * h - 0.5, s = u.split * (0.3 + r2);
    const inside = 1 - smooth(0.985, 1.005, Math.max(Math.abs(dx), Math.abs(dy)));
    const wobble = (noise(qy / (h * 0.03), u.frame, u.seed) - 0.5) * u.noise * h * 0.006;
    const c = [fetch(qx + s + wobble, qy)[0], fetch(qx + wobble, qy)[1], fetch(qx - s + wobble, qy)[2]];
    // 270 lines, but never thinner than a pixel can show; how they beat against each other follows the picture's height.
    const p = h / 270, at = (TAU * qy) / Math.max(3, p), a = 0.5 + 0.5 * Math.sin(at), b = 0.5 + 0.5 * Math.sin(at + (TAU * (qy * 0.035 + qx * 0.012 + u.frame * 0.7)) / p);
    let gain = (1 - u.lines * 0.55 * a * (0.6 + 0.4 * b) + u.lines * 0.18) * u.gain * (1 - u.curve * 0.35 * smooth(0.6, 2, r2));
    const cell = Math.max(1, h / 540);
    let add = (hash(Math.floor(x / cell) + u.seed, Math.floor(y / cell), u.frame) - 0.5) * u.noise * 0.6 * Math.min(1, h / 540);
    for (let i = 0; i < 3; i++) {
      const at = hash(u.seed + i, Math.floor(u.frame / 2), 21) * w, on = hash(u.seed + i, Math.floor(u.frame / 2), 22) < u.noise * 1.2;
      if (on && Math.abs(x - at) < Math.max(0.6, w * 0.0006)) add += 0.45 * noise(y / (h * 0.2), i, u.frame);
    }
    gain *= inside; add *= inside;
    return [clamp(c[0] * gain + add, 0, 1), clamp(c[1] * gain + add, 0, 1), clamp(c[2] * gain + add, 0, 1)];
  },
  "hyper-drift": (x, y, _own, fetch, w, _h, u) => {
    const row = Math.floor(y / u.line);
    const slow = noise(row * 0.09, u.step * 7.3, u.seed) * 2 - 1, quick = hash(u.seed + row, u.step, 31) * 2 - 1;
    const d = (slow * Math.abs(slow) * 1.5 + quick * 0.22) * u.shift, q = x + d;
    return fetch(((q % w) + w) % w, y).slice(0, 3) as Pixel;
  },
  "hyper-lens": (x, y, own, fetch, w, h, u) => {
    const cx = u.cx * (w - 1), cy = u.cy * (h - 1), R = (u.radius * Math.min(w, h)) / 2, dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
    if (r >= R || r === 0) return [own[0], own[1], own[2]];
    const k = (R * Math.pow(r / R, u.e)) / r;
    return fetch(cx + dx * k, cy + dy * k).slice(0, 3) as Pixel;
  },
  "hyper-light-burst": (x, y, own, fetch, w, h, u) => {
    const cx = u.cx * (w - 1), cy = u.cy * (h - 1), dx = x - cx, dy = y - cy, far = Math.hypot(dx, dy) / h, sum: Pixel = [0, 0, 0];
    for (let i = 0; i < 24; i++) {
      const c = fetch(cx + dx * (1 - (u.stretch * u.amount * 0.92 * (i + 0.5)) / 24), cy + dy * (1 - (u.stretch * u.amount * 0.92 * (i + 0.5)) / 24));
      for (let k = 0; k < 3; k++) sum[k] += Math.max(c[k], own[k] * 0.4) / 24;
    }
    const a = u.amount, light = clamp(a * a * a * a * 1.7 - far * (1.6 - 1.6 * a), 0, 1), gain = 1 + a * 1.1, mixIn = smooth(0, 0.25, a);
    return [0, 1, 2].map((k) => clamp(mix(own[k], sum[k] * gain, mixIn) + light, 0, 1)) as Pixel;
  },
  "hyper-stretch": (x, y, _own, fetch, w, h, u) => {
    const cx = u.cx * (w - 1), cy = u.cy * (h - 1), px = (x - cx) / h, py = (y - cy) / h, r = Math.hypot(px, py);
    const turn = u.bend * smooth(u.edge * 0.5, 1.1, r), c = Math.cos(turn), s = Math.sin(turn), bx = px * c - py * s, by = px * s + py * c;
    const e = u.edge * 0.5, pull = 1 - 0.985 * u.amount;
    let qx: number, qy: number, ax: number, ay: number, lx: number, ly: number, beyond: number;
    if (u.rays > 0.5) {
      const m = Math.max(r, 1e-6), at = r > e ? e + (r - e) * pull : r, nx = bx / m, ny = by / m;
      qx = nx * at; qy = ny * at; ax = -ny; ay = nx; lx = nx * 9 + 90; ly = ny * 9 + 90; beyond = smooth(e, e + 0.12, r);
    } else {
      const a = bx * u.dx + by * u.dy, b = -bx * u.dy + by * u.dx, at = Math.abs(a) > e ? Math.sign(a) * (e + (Math.abs(a) - e) * pull) : a;
      qx = at * u.dx - b * u.dy; qy = at * u.dy + b * u.dx; ax = -u.dy; ay = u.dx; lx = b * 9 + 90; ly = 0.5; beyond = smooth(e, e + 0.12, Math.abs(a));
    }
    // Mostly wide soft bands; thin lines only here and there.
    const some = smooth(0.55, 0.75, noise(lx * 0.7 + 30, ly * 0.7 + 30, u.seed + 3)), fine = noise(lx * 14, ly * 14, u.seed + 1);
    const side = noise(lx, ly, u.seed + 2) * 0.7 + noise(lx * 3, ly * 3, u.seed + 4) * 0.3 + (fine - 0.5) * some * (1 - u.soft);
    let o = fetch(cx + qx * h, cy + qy * h).slice(0, 3);
    const wide = beyond * (1 - some * 0.8) * 0.018 * u.streaks, blurred = u.soft * 0.075 * mix(0.25, 1, beyond);
    if (blurred > 0) {
      // The picture is softened before it is pulled, so it gives broad bands instead of many thin lines.
      o = [0, 0, 0];
      for (let i = 0; i < 24; i++) {
        const at = Math.sqrt((i + 0.5) / 24) * blurred * h, t = i * GOLDEN, one = softPx(fetch, cx + qx * h + Math.cos(t) * at, cy + qy * h + Math.sin(t) * at, blurred * h * 0.2);
        for (let j = 0; j < 3; j++) o[j] += one[j] / 24;
      }
    } else if (wide > 0) {
      o = o.map((v) => v * 0.25);
      [0.18, 0.125, 0.07].forEach((k, i) => {
        const d = ((wide * (i + 1)) / 3) * 1.6, one = fetch(cx + (qx + ax * d) * h, cy + (qy + ay * d) * h), two = fetch(cx + (qx - ax * d) * h, cy + (qy - ay * d) * h);
        o = o.map((v, j) => v + (one[j] + two[j]) * k);
      });
    }
    const l = luma(o), hot = neon(l * u.bands * 0.7 + u.hue + (side - 0.5) * u.streaks * beyond * 1.3), lit = mix(0.6, 1, smooth(0, 0.08, l)), white = smooth(0.8, 0.93, l);
    const out = blend(o, [mix(hot[0] * lit, 1, white), mix(hot[1] * lit, 1, white), mix(hot[2] * lit, 1, white)], u.color * u.amount);
    const shine = u.rays * u.color * u.amount * smooth(0.62, 0, r) * smooth(e * 0.5, e + 0.08, r) * mix(0.35, 1, noise(lx * 2.5, ly * 2.5, u.seed + 5));
    return blend(out, [1, 1, 1], clamp(shine * 1.1, 0, 1));
  },
  "hyper-relief": (x, y, own, fetch, w, h, u) => {
    const [l, gx, gy] = disc(fetch, x, y, h * u.smooth + 0.5, 0, h * u.smooth * 0.17 + 0.5), slope = (gx * 0.6 + gy * 0.8) * u.depth * 0.16;
    let v = 0.3 + 0.4 * l - (slope * 0.8) / (1 + Math.abs(slope) * 9) + clamp((u.smooth > 0.06 ? disc(fetch, x, y, h * u.smooth * 0.22, 0, h * u.smooth * 0.05)[0] : softLuma(fetch, x, y, h * 0.002)) - l, -0.09, 0.09) * 0.7;
    if (u.edge > 0) {
      // Black only where the picture is dark over a large area, sooner toward the edges of the frame, with a finely torn rim.
      const rim = smooth(0.35, 1.05, Math.max(Math.abs((x + 0.5) / w - 0.5) * 2, Math.abs((y + 0.5) / h - 0.5) * 1.6)), big = disc(fetch, x, y, h * 0.11, 0.7)[0];
      const rough = (size: number, salt: number, amount: number) => (noise(x / size, y / size, u.seed + salt) - 0.5) * amount;
      const torn = rough(h * 0.16, 0, 0.3) + rough(h * 0.03, 2, 0.09) + rough(h * 0.007, 1, 0.05) + rough(Math.max(1, h * 0.0022), 3, 0.03), cut = u.edge * 1.1 * (0.12 + 0.62 * rim);
      v *= smooth(cut - 0.006, cut + 0.006, big * 0.75 + l * 0.25 + torn);
    }
    v = clamp(v, 0, 1);
    return blend(own, [v, v, v], u.amount);
  },
  "hyper-band": (x, y, own, fetch, w, h, u) => {
    const across = ((x + 0.5) / w - 0.5) * 2, half = u.half * (1 + (across * across - 0.5) * u.bow * 0.4), at = Math.abs((y + 0.5) / h - 0.5), r = h * 0.004;
    const l = (luma(own) * 2 + luma(fetch(x + r, y)) + luma(fetch(x - r, y)) + luma(fetch(x, y + r)) + luma(fetch(x, y - r))) / 6;
    const lit = smooth(u.level - 0.03, u.level + 0.03, l), figure = u.invert > 0.5 ? 1 - lit : lit;
    const tone: Pixel = [u.c0, u.c1, u.c2], grit = Math.max(1, h * 0.004), worn = 0.8 + 0.12 * noise(x / (h * 0.05), y / (h * 0.02), u.seed + 7) + 0.14 * noise(x / grit, y / grit, u.seed + 8);
    let c: Pixel = at > half ? [0, 0, 0] : blend([tone[0] * worn, tone[1] * worn, tone[2] * worn], [1, 1, 1], figure);
    for (let i = 0; i < 24; i++) {
      if (i >= u.lines * 24) break;
      const id = u.seed + 300 + i, below = i % 2 === 0 ? 1 : -1, big = hash(id, u.step, 80);
      c = brokenLine(c, x, (y + 0.5) - h * (0.5 + below * (half + hash(id, u.step, 77) * hash(id, u.step, 78) * 0.2)), w, h, id, u.step, 1 + 5 * big * big, tone);
    }
    return blend(own, c, u.amount);
  },
  "hyper-fractal": (x, y, own, fetch, w, h, u) => {
    let px = ((x + 0.5) / w - 0.5) * (w / h), py = (y + 0.5) / h - 0.5;
    for (let i = 0; i < 6; i++) {
      if (i >= u.copies) break;
      px = Math.abs(px) - 0.23; py = Math.abs(py) - 0.17;
      const nx = (px * u.ca - py * u.sa) * 1.45; py = (px * u.sa + py * u.ca) * 1.45; px = nx;
    }
    // The pattern can leave the picture, so it folds back in.
    const fold = (v: number) => 1 - Math.abs(fract(v * 0.5) * 2 - 1);
    const c = fetch(fold((px * h) / w + 0.5) * (w - 1), fold(py + 0.5) * (h - 1)), l = luma(c) > 0.45 ? 1 : 0;
    return blend(own, blend(c, [l, l, l], u.contrast), u.amount);
  },
  "hyper-rays": (x, y, own, fetch, w, h, u) => {
    if (u.thin > 0.5) {
      if (u.clusters > 0) {
        let c: readonly number[] = own;
        const hairline = Math.max(1, h / 540);
        for (let i = 0; i < 8 && i < u.clusters; i++) {
          const k = u.seed + 400 + i * 13, tall = Math.max(1, Math.round((h / 540) * (1 + 3 * hash(k, u.step, 91)))), high = h * mix(0.03, 0.16, hash(k, u.step, 92));
          let px = hash(k, u.step, 94), py = hash(k, u.step, 93);
          if (u.near > 0) {
            // Of a few places around the center, the one with the hardest edge in the picture: that is mostly the outline.
            let best = -1, bx = 0, by = 0;
            for (let j = 0; j < 7; j++) {
              const tx = clamp(u.cx + (hash(k + j * 97, u.step, 101) - 0.5) * 0.7, 0, 1), ty = clamp(u.cy + (hash(k + j * 97, u.step, 102) - 0.5) * 0.9, 0, 1), r = h * 0.03;
              const hard = Math.abs(luma(fetch(tx * w + r, ty * h)) - luma(fetch(tx * w - r, ty * h))) + Math.abs(luma(fetch(tx * w, ty * h + r)) - luma(fetch(tx * w, ty * h - r)));
              if (hard > best) { best = hard; bx = tx; by = ty; }
            }
            px = mix(px, bx, u.near); py = mix(py, by, u.near);
          }
          const oy = y - py * h, ox = x - px * w, reach = w * (0.03 + 0.53 * u.length) * mix(0.5, 1.3, hash(k, u.step, 95));
          if (Math.abs(oy) < high) {
            const row = Math.floor(oy / tall), id = k * 7 + row, from = (hash(id, u.step, 83) * 2 - 1) * reach, long = reach * mix(0.15, 1, hash(id, u.step, 84));
            if (hash(id, u.step, 81) < 0.95 * (1 - Math.abs(oy) / high) + 0.1 && ox > from - long && ox < from + long && hash(id, Math.floor(ox / (w * 0.05)), 85) > 0.12) {
              const kind = hash(Math.floor(id / 2), u.step, 82);
              c = kind < 0.4 ? [0, 1, 0.85] : kind < 0.6 ? [0.1, 1, 0.3] : kind < 0.8 ? [1, 0.1, 0.8] : [u.c0, u.c1, u.c2];
            }
          }
          // Two small outlined boxes beside each cluster.
          for (let j = 0; j < 2; j++) {
            const b = k + j * 5, bx = h * mix(0.02, 0.14, hash(b, u.step, 96)), by = h * mix(0.012, 0.06, hash(b, u.step, 97));
            const line = Math.max(Math.abs(ox - (hash(b, u.step, 98) * 2 - 1) * reach) - bx, Math.abs(oy - (hash(b, u.step, 99) * 2 - 1) * high * 1.5) - by);
            if (line <= 0 && line > -hairline) c = hash(b, u.step, 100) < 0.6 ? [0, 1, 0.85] : [1, 0.1, 0.8];
          }
        }
        return blend(own, c, u.amount);
      }
      const tall = Math.max(1, Math.round(h / 360)), row = Math.floor(y / tall), id = u.seed + row, group = noise(row * 0.045, u.step * 5.1, u.seed + 3);
      if (hash(id, u.step, 81) > smooth(0.35, 0.8, group) * 0.9) return [own[0], own[1], own[2]];
      const run = noise(x / (w * mix(0.05, 0.3, u.length)) + row * 7.7 + 40, u.step * 2.3, u.seed + 4), kind = hash(id, u.step, 82);
      const c: Pixel = kind < 0.4 ? [0, 1, 0.85] : kind < 0.6 ? [0.1, 1, 0.3] : kind < 0.8 ? [1, 0.1, 0.8] : [u.c0, u.c1, u.c2];
      return blend(own, c, (run > 0.48 ? 1 : 0) * u.amount);
    }
    const cx = u.cx * (w - 1), cy = u.cy * (h - 1), dx = x - cx, dy = y - cy, turn = Math.atan2(dy, dx) / TAU + 0.5;
    const spoke = noise(turn * 90, u.step * 3.7, u.seed) * noise(turn * 23, u.step * 1.9, u.seed + 1);
    let sum = 0;
    for (let i = 0; i < 28; i++) {
      const t = 1 - (u.length * 0.9 * (i + 0.5)) / 28;
      sum += smooth(0.45, 0.8, luma(fetch(cx + dx * t, cy + dy * t))) * (1 - (i / 28) * 0.7);
    }
    const ray = clamp((sum / 28) * smooth(0.12, 0.45, spoke) * 3.2, 0, 1) * u.amount, white = ray * ray * 0.5;
    return [clamp(own[0] + (u.c0 + white) * ray, 0, 1), clamp(own[1] + (u.c1 + white) * ray, 0, 1), clamp(own[2] + (u.c2 + white) * ray, 0, 1)];
  },
  "hyper-projector": (x, y, own, fetch, w, h, u) => {
    // A dark bar that the shutter leaves behind, soft at both ends.
    const bar = Math.abs(((((y + 0.5) / h - u.roll) % 1) + 1.5) % 1 - 0.5), shade = 1 - u.rolling * 0.85 * (1 - smooth(0.04, 0.26, bar));
    const half = (h * u.size) / 2, ox = (x + 0.5 - w / 2) / (half * 1.28), oy = (y + 0.5 - h / 2) / half, d = Math.hypot(ox, oy);
    const zoom = mix(1, Math.max((half * 2.56) / w, (half * 2) / h), u.oval), px = w / 2 + (x + 0.5 - w / 2) / zoom - 0.5 + u.jx, py = h / 2 + (y + 0.5 - h / 2) / zoom - 0.5 + u.jy;
    let c: number[] = fetch(px, py);
    if (u.double > 0) { const other = fetch(px + u.dx * w, py + u.dy * h); c = c.map((v, k) => mix(v, other[k], u.double)); }
    const l = luma(c);
    const wall = 0.012 * noise(x / (h * 0.01), y / (h * 0.01), u.seed);
    const lit = mix(1, 1 - smooth(0.25, 1.12, d), u.oval);
    let spot = 0;
    for (let i = 0; i < 10; i++) {
      const sx = hash(u.seed + i, u.frame, 41) * w, sy = hash(u.seed + i, u.frame, 42) * h, r = h * (0.0015 + 0.006 * hash(u.seed + i, u.frame, 43));
      if (hash(u.seed + i, u.frame, 44) < u.dust) spot = Math.max(spot, 1 - smooth(r * 0.6, r, Math.hypot(x - sx, y - sy)));
    }
    const warm: Pixel = [1, 0.7, 0.38];
    return [0, 1, 2].map((k) => {
      const tint = mix(1, warm[k], Math.min(1, u.warmth * 1.5)), flat = mix(c[k], l, Math.min(1, u.warmth * 1.2));
      // Dark pictures stay dark: the contrast is always there, and more of it the warmer it is.
      const pic = 1 - Math.exp(-Math.max(0, mix(flat, (flat - 0.4) * 1.45 + 0.4, mix(0.5, 1, Math.min(1, u.warmth)))) * tint * u.gain * 1.7);
      const v = (pic * (1 - spot * 0.85) * shade + 0.03 * u.oval * Math.min(1.5, u.gain) * tint) * lit + wall * u.oval * tint;
      return mix(own[k], clamp(v, 0, 1), u.amount);
    }) as Pixel;
  },
  "hyper-pull": (x, y, own, fetch, w, h, u) => {
    if (u.pull <= 0) return [own[0], own[1], own[2]];
    // In local mode magnify the middle and drag alternating strips sideways.
    // The quadratic falloff pins both position and slope at the rim.
    if (u.focusSize > 0) {
      const r = u.focusSize * Math.min(w, h);
      const dx = (x + 0.5 - u.cx * w) / r, dy = (y + 0.5 - u.cy * h) / r;
      const fall = Math.max(0, 1 - dx * dx - dy * dy);
      if (!fall) return [own[0], own[1], own[2]];
      const k = r * fall * fall * u.pull, dir = u.way || (u.flip ? 1 : -1);
      // Wide pulls with finer streaks on them, never an even wave.
      const at = 40 + u.step * 5.7;
      const ripple = (noise(at, dy * (2 + 5 * u.streaks) + 48, u.seed + 5) * 2 - 1) * 1.5 + (noise(at, dy * (12 + 24 * u.streaks) + 48, u.seed + 6) * 2 - 1) * 0.6;
      const drag = dir * u.long * (0.36 + 0.42 * u.streaks * ripple);
      return fetch(x - k * (dx * u.bulge + drag), y - k * dy * u.bulge * 0.78).slice(0, 3) as Pixel;
    }
    const t = u.step * 5.7, big = u.bulge * u.pull * h;
    const qx = x + (noise((x / h) * 2.2 + 40, (y / h) * 2.2 + t, u.seed + 1) - 0.5) * big * 0.42, qy = y + (noise((x / h) * 2.6 + 40, (y / h) * 2.6 + t, u.seed + 2) - 0.5) * big * 0.24, v = qy / h + 8;
    // Which rows are caught, how hard each one is, and which way it goes.
    const caught = smooth(0.36, 0.56, noise(v * 3.4, t, u.seed + 3) * 0.75 + noise(v * 10, t, u.seed + 4) * 0.25), hair = noise(v * 140, t, u.seed + 5) * 0.55 + noise(v * 38, t, u.seed + 6) * 0.45;
    const lean = u.way !== 0 ? u.way : clamp((noise(v * 1.9, t, u.seed + 7) - 0.5) * 10, -1, 1), pull = u.pull * caught * Math.abs(lean) * mix(1, 0.25 + hair, u.streaks), way = lean < 0 ? -1 : 1;
    // From a point inside the picture on, one thin slice of it is drawn out over the length of the pull; the rest is pushed along.
    const at = w * (0.2 + 0.6 * noise(v * 1.4, t, u.seed + 8)), d = (qx - at) * way, long = u.long * w * mix(1, 0.4 + 1.2 * hair, u.streaks), k = 0.985 * Math.min(1, pull);
    return fetch(at + (d <= 0 ? d : d < long ? d * (1 - k) : d - long * k) * way, qy).slice(0, 3) as Pixel;
  },
  "hyper-quick": (_x, _y, own) => [own[0], own[1], own[2]],
  "hyper-invert": (_x, _y, own, _f, _w, _h, u) => blend(own, [1 - own[0], 1 - own[1], 1 - own[2]], u.amount),
  "hyper-holy-glow": (x, y, own, fetch, w, h, u) => {
    const cx = u.cx * (w - 1), cy = u.cy * (h - 1), dx = x - cx, dy = y - cy, sum: Pixel = [0, 0, 0];
    const take = (c: number[], weight: number) => {
      const bright = smooth(u.level, u.level + 0.3, luma(c)) * weight, top = Math.max(c[0], c[1], c[2], 0.001);
      for (let k = 0; k < 3; k++) sum[k] += bright * mix(c[k] / top, 1, 0.12);
    };
    for (let i = 0; i < 40; i++) {
      const at = (i + 0.5) / 40, r = h * (0.02 + 0.28 * u.size) * at, t = i * GOLDEN;
      take(softPx(fetch, x + r * Math.cos(t), y + r * Math.sin(t), r * 0.24), (1 - at) * 0.075 * (0.4 + u.size));
    }
    for (let i = 0; i < 32; i++) {
      const at = (i + 0.5) / 32;
      take(fetch(cx + dx * (1 - 0.85 * at), cy + dy * (1 - 0.85 * at)), (1 - at) * 0.07 * u.rays);
    }
    // Added like light, so white stays white and color stays color.
    return [0, 1, 2].map((k) => clamp(1 - (1 - own[k]) * Math.exp(-sum[k] * u.amount * 1.3), 0, 1)) as Pixel;
  },
  "hyper-flicker": (_x, _y, own, _f, _w, _h, u) => {
    const gain = mix(u.gain, 1, u.gain < 1 ? u.whites * smooth(u.white, u.white + 0.2, luma(own)) : 0);
    // Bright light is rolled off, so dark lines stay darker than what they are drawn on. What was near white still ends up white.
    const roll = gain > 1 ? u.lines * (1 - u.whites * smooth(0.6, 0.85, luma(own))) : 0;
    return own.slice(0, 3).map((c) => mix(clamp(c * gain, 0, 1), (c * gain) / (1 + c * Math.max(0, gain - 1)), roll)) as unknown as Pixel;
  },
  "hyper-outline": (x, y, own, fetch, w, h, u) => {
    let line = smooth(u.level * 0.6, u.level, disc(fetch, x, y, u.width)[3] * 2), halo = 0;
    if (u.glow > 0) {
      // How mixed light and dark are around the point, near ones counting most: it fades to nothing by itself.
      let sum = 0, sq = 0, all = 0;
      const R = u.width + u.glow;
      for (let i = 0; i < 56; i++) {
        const at = Math.sqrt((i + 0.5) / 56), t = i * GOLDEN, k = Math.exp(-2.5 * at * at), l = softLuma(fetch, x + Math.cos(t) * at * R, y + Math.sin(t) * at * R, R * 0.26);
        sum += l * k; sq += l * l * k; all += k;
      }
      sum /= all; halo = 1 - Math.exp((-Math.max(0, sq / all - sum * sum) / (u.level * u.level)) * 0.9);
    }
    if (u.broken > 0) {
      // Eaten away in small blocks that come in patches, so whole stretches go and others stay.
      const bx = Math.floor(x / (h * 0.022)), by = Math.floor(y / (h * 0.011)), salt = u.seed + u.step * 13, left = noise(bx / 5, by / 7, salt) * 0.65 + hash(bx, by, salt + 1) * 0.35 < 0.12 + u.broken * 0.75 ? 0 : 1;
      line *= left; halo *= mix(0.45, 1, left);
    }
    const l = softLuma(fetch, x, y, 1), white = Math.max(line, Math.min(1, u.fill * 2) * smooth(0.55, 0.72, l)), body = smooth(0.2, 0.55, l) * 0.9;
    const c = [u.c0, u.c1, u.c2].map((v, i) => clamp(mix(mix(own[i] * u.keep, v * body, Math.min(1, u.fill * 1.5)) + v * halo, 1, white), 0, 1));
    if (u.rings > 0) {
      // Fine lines that follow the soft shape of the figure and spread from it, like light waves crossing.
      const [big] = disc(fetch, x, y, h * 0.13, 0.7), away = Math.hypot(x - w * 0.5, (y - h * 0.5) * 1.15) / h;
      const wave = Math.cos((away * 52 + big * 15) * TAU) * 0.6 + Math.cos((away * 41 - big * 22) * TAU) * 0.4;
      const ring = smooth(0.05, 0.75, wave) * u.rings * (1 - white) * mix(1, 0.35, smooth(0.35, 1, away)), kind = smooth(0.35, 0.65, noise(x / (h * 0.28), y / (h * 0.28), 77));
      [mix(1, 0.52, kind), mix(0.03, 0.08, kind), mix(0.14, 1, kind)].forEach((v, i) => { c[i] = clamp(c[i] + v * ring, 0, 1); });
    }
    return blend(own, c, u.amount);
  },
  "hyper-detail-light": HYPER_LIGHT["hyper-detail-light"].shade,
  "hyper-plaster": HYPER_LIGHT["hyper-plaster"].shade,
  "hyper-gem": HYPER_LIGHT["hyper-gem"].shade,
  "hyper-threads": HYPER_LIGHT["hyper-threads"].shade,
  "hyper-word-glow": HYPER_LIGHT["hyper-word-glow"].shade,
  "hyper-cutout": (_x, _y, own) => [own[0], own[1], own[2]],
  "spot-hide": (x, y, own, fetch, w, h, u) => {
    const k = spotAt(x, y, w, h, u) * u.amount;
    if (k <= 0) return [own[0], own[1], own[2]];
    if (u.style > 1.5) return blend(own, [u.c0, u.c1, u.c2], k);
    const reach = Math.min(u.hw * w, u.hh * h) * u.size, sum: Pixel = [0, 0, 0];
    if (u.style > 0.5) {
      // The squares hang on the spot's middle, so they travel with it.
      const cell = Math.max(2, reach * 0.8), ox = u.cx * w - 0.5, oy = u.cy * h - 0.5, left = ox + Math.floor((x - ox) / cell) * cell, top = oy + Math.floor((y - oy) / cell) * cell;
      for (let i = 0; i < 25; i++) { const c = fetch(left + (((i % 5) + 0.5) / 5) * cell, top + ((Math.floor(i / 5) + 0.5) / 5) * cell); for (let j = 0; j < 3; j++) sum[j] += c[j] / 25; }
      return blend(own, sum, k);
    }
    let all = 0;
    for (let i = 0; i < 48; i++) {
      const at = Math.sqrt((i + 0.5) / 48), t = i * GOLDEN, weight = Math.exp(-2 * at * at), c = softPx(fetch, x + Math.cos(t) * at * reach, y + Math.sin(t) * at * reach, reach * 0.14);
      for (let j = 0; j < 3; j++) sum[j] += c[j] * weight;
      all += weight;
    }
    return blend(own, [sum[0] / all, sum[1] / all, sum[2] / all], k);
  },
  "spot-light": (x, y, own, _f, w, h, u) => {
    const k = (1 - spotAt(x, y, w, h, u)) * u.amount, l = luma(own);
    return [0, 1, 2].map((j) => mix(own[j], l, k * u.gray) * (1 - k * u.dim)) as Pixel;
  },
  ...(Object.fromEntries(LOOK_EFFECT_TYPES.map((type) => [type, LOOK[type].shade])) as Record<LookEffectType, Shade>),
};

/** Effects that add light. On a clip with a see-through background the light also shows beside the picture, over the track below. */
const ADDS_LIGHT: ReadonlySet<string> = new Set<HyperEffectType>(["hyper-outline", "hyper-threads", "hyper-word-glow", "look-glints", "look-glow", "look-lightning", "look-bars", "look-blocks", "look-line"]);
const MOVES: ReadonlySet<string> = new Set(LOOK_MOVES);
/** Effects that move the see-through parts along with the picture. */
export const hyperMovesAlpha = (type: string): boolean => MOVES.has(type);
export const hyperAddsLight = (type: string): boolean => ADDS_LIGHT.has(type);

export function applyHyperEffect(type: HyperEffectType, p: ResolvedProParams, data: Uint8ClampedArray, width: number, height: number): void {
  if (isHyperNeutral(p)) return;
  const src = new Uint8ClampedArray(data), u = hyperEffectUniforms(type, p), shade = SHADE[type], moves = hyperMovesAlpha(type), adds = hyperAddsLight(type) || moves;
  const even = u.fitMix > 0 ? (v: number) => evened(v, u) : (v: number) => v;
  // The light is worked out as if the picture lay on black: what is see-through counts as dark.
  const cover = (o: number) => (adds ? src[o + 3] / 255 : 1);
  const fetch: Fetch = (x, y) => {
    x = clamp(x, 0, width - 1); y = clamp(y, 0, height - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1), fx = x - x0, fy = y - y0;
    const at = [(y0 * width + x0) * 4, (y0 * width + x1) * 4, (y1 * width + x0) * 4, (y1 * width + x1) * 4];
    // Movers weigh every point by how solid it is, or a cut-out would get a dark rim.
    // The fourth number is how solid it is, for one that lays a part of the picture over another.
    if (moves) return [...[0, 1, 2].map((k) => mix(mix(src[at[0] + k] * cover(at[0]), src[at[1] + k] * cover(at[1]), fx), mix(src[at[2] + k] * cover(at[2]), src[at[3] + k] * cover(at[3]), fx), fy) / 255), mix(mix(cover(at[0]), cover(at[1]), fx), mix(cover(at[2]), cover(at[3]), fx), fy)];
    const there = adds ? mix(mix(cover(at[0]), cover(at[1]), fx), mix(cover(at[2]), cover(at[3]), fx), fy) : 1;
    return [0, 1, 2].map((k) => even((mix(mix(src[at[0] + k], src[at[1] + k], fx), mix(src[at[2] + k], src[at[3] + k], fx), fy) / 255) * there));
  };
  const there: Fetch = (x, y) => {
    x = clamp(x, 0, width - 1); y = clamp(y, 0, height - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1), at = (px: number, py: number) => src[(py * width + px) * 4 + 3] / 255, a = mix(mix(at(x0, y0), at(x1, y0), x - x0), mix(at(x0, y1), at(x1, y1), x - x0), y - y0);
    return [a, a, a, a];
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4;
    const own = [(src[o] / 255) * cover(o), (src[o + 1] / 255) * cover(o), (src[o + 2] / 255) * cover(o)] as const, lit = [even(own[0]), even(own[1]), even(own[2])] as const;
    const c = shade(x, y, lit, fetch, width, height, u);
    if (u.fitAdds > 0) for (let k = 0; k < 3; k++) c[k] = onItsOwnLight(clamp(c[k], 0, 1), own[k], lit[k], u);
    if (moves) {
      // The same movement again for how solid the picture is.
      const full = src[o + 3] / 255, solid = clamp(shade(x, y, [full, full, full], there, width, height, { ...u, solid: 1 })[0], 0, 1);
      for (let k = 0; k < 3; k++) data[o + k] = solid > 0 ? Math.round(clamp(c[k] / solid, 0, 1) * 255) : 0;
      data[o + 3] = Math.round(solid * 255);
      continue;
    }
    if (adds && src[o + 3] < 255) {
      const alpha = Math.max(src[o + 3] / 255, clamp(Math.max(c[0], c[1], c[2]), 0, 1));
      for (let k = 0; k < 3; k++) data[o + k] = alpha > 0 ? Math.round(Math.min(1, c[k] / alpha) * 255) : 0;
      data[o + 3] = Math.round(alpha * 255);
      continue;
    }
    data[o] = Math.round(c[0] * 255); data[o + 1] = Math.round(c[1] * 255); data[o + 2] = Math.round(c[2] * 255);
    if (type === "hyper-cutout") data[o + 3] = Math.round(src[o + 3] * (1 - u.amount));
  }
}

/** The shared pieces, for other effect packs that draw the same way (lab-effects.ts). */
export const hyperKit = { num, strength, point, rgb, toggle, choice, seeded, seedOf, timeOf, colorOf, hash, noise, clamp, mix, fract, smooth, luma, softPx, GOLDEN, TAU };
