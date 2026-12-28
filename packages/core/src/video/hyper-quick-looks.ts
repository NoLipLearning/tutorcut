/**
 * The quick looks of the Hyperjumper style: one strong effect for a few frames, drawn from a seed. The Auto-Edit button
 * dresses its bursts with them, and the Quick Changes effect steps through them on any clip.
 */

type Params = Record<string, number | string | boolean>;
export interface HyperLook { readonly type: string; readonly params: Params }

export interface HyperPerson {
  /** Middle of the head, as shares of the picture. */
  readonly x: number;
  readonly y: number;
  /** Share of the picture the person fills. */
  readonly area: number;
  /** The outline is good enough to cut them out. */
  readonly clean: boolean;
}

/** What a quick look needs to know about the picture. */
export interface QuickMoment {
  readonly brightness: number;
  readonly person?: HyperPerson;
  readonly light?: { readonly x: number; readonly y: number };
  /** Where the eye goes when nobody is there: what moves, or stands out. */
  readonly spot?: { readonly x: number; readonly y: number };
  /** There is hardly anything to see: an empty road, a bare wall. */
  readonly plain?: boolean;
}

/** Looks that add light: nothing is left of a page or a white wall under them. */
export const TOO_BRIGHT = 0.72;
const LIGHTENS: ReadonlySet<string> = new Set(["hyper-rays", "hyper-light-burst", "hyper-holy-glow", "look-bars"]);
/** Looks that color by light alone: an empty picture becomes one flat color. */
const NEEDS_SHAPES: ReadonlySet<string> = new Set(["hyper-melt", "hyper-burn", "hyper-one-color", "hyper-band", "hyper-relief", "hyper-outline", "look-heat"]);

/** Whether a look leaves something to see on this moment. */
export const suitsMoment = (type: string, moment: { readonly brightness: number; readonly plain?: boolean }) =>
  !(moment.brightness > TOO_BRIGHT && LIGHTENS.has(type)) && !(moment.plain && NEEDS_SHAPES.has(type));

export function hyperRandom(seed: number): () => number {
  let a = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** One color for a whole section. */
export const SECTION_COLORS: readonly { tint: [number, number, number]; dark: [number, number, number]; light: [number, number, number]; palette: string; look: string; heat: string }[] = [
  { tint: [255, 40, 130], dark: [120, 0, 90], light: [255, 90, 170], palette: "candy", look: "dusk", heat: "violet" },
  { tint: [255, 25, 25], dark: [150, 0, 0], light: [255, 120, 0], palette: "fire", look: "furnace", heat: "fire" },
  { tint: [40, 255, 90], dark: [0, 70, 20], light: [120, 255, 60], palette: "acid", look: "toxic", heat: "toxic" },
  { tint: [255, 180, 30], dark: [120, 50, 0], light: [255, 200, 60], palette: "fire", look: "furnace", heat: "fire" },
  { tint: [60, 140, 255], dark: [0, 20, 120], light: [90, 200, 255], palette: "ice", look: "signal", heat: "ice" },
];

/** Left out of a softer edit. */
export const FLASHY: ReadonlySet<string> = new Set(["hyper-invert", "hyper-blocks", "hyper-light-burst", "hyper-fractal", "hyper-band", "hyper-relief", "hyper-burn", "look-lines", "look-blocks"]);

type Paint = (typeof SECTION_COLORS)[number];
export const middleOf = (moment: QuickMoment) => ({ centerX: Math.round((moment.person?.x ?? moment.light?.x ?? moment.spot?.x ?? 0.5) * 100), centerY: Math.round((moment.person?.y ?? moment.light?.y ?? moment.spot?.y ?? 0.45) * 100) });

/**
 * One quick look that suits this moment, never the same kind as `last`. `more` also draws from the looks that came
 * later: the Quick Changes effect leaves them out, or it would look different in projects that already have it.
 */
export function hyperQuickLook(moment: QuickMoment, random: () => number, paint: Paint, last: string, softer: boolean, more = false): HyperLook {
  const chance = (p: number) => random() < p, seed = () => 1 + Math.floor(random() * 9998), center = middleOf(moment);
  const tint: Params = { tintR: paint.tint[0], tintG: paint.tint[1], tintB: paint.tint[2] };
  const person = moment.person, scope: Params = person?.clean && chance(0.4) ? { onlyOn: chance(0.6) ? "background" : "subject" } : {};
  const all: (readonly [string, number, () => Params])[] = [
    ["hyper-melt", 3, () => ({ amount: 100, palette: chance(0.5) ? "rainbow" : paint.palette, bands: 1.6 + random() * 3, warp: 40 + random() * 130, seed: seed(), ink: chance(0.35) ? 15 + random() * 85 : 0, holes: chance(0.25) ? 40 + random() * 30 : 0, ...scope })],
    ["hyper-burn", 2, () => ({ amount: 100, contrast: 70 + random() * 25, darkR: paint.dark[0], darkG: paint.dark[1], darkB: paint.dark[2], lightR: paint.light[0], lightG: paint.light[1], lightB: paint.light[2], ...scope })],
    ["hyper-one-color", 2, () => ({ amount: 100, glow: 70, contrast: 60, ...tint, ...scope })],
    ["hyper-blocks", 1.5, () => ({ amount: 60 + random() * 40, strips: 1 + Math.floor(random() * 4), lines: random() * 100, size: 4 + random() * 9, seed: seed(), ...scope })],
    ["hyper-lens", person ? 3 : 0.7, () => ({ amount: 60 + random() * 40, radius: person ? clamp(Math.sqrt(person.area) * 170, 45, 130) : 110, rate: 0, seed: seed(), ...center })],
    ["hyper-stretch", 1.6, () => ({ amount: 100, angle: Math.floor(random() * 4) * 45, bend: (random() - 0.5) * 130, edge: 26 + random() * 24, color: chance(0.7) ? 100 : 0, shape: chance(0.4) ? "rays" : "bands", seed: seed(), ...center })],
    ["hyper-relief", 1, () => ({ amount: 100, seed: seed(), ...(person?.clean ? { onlyOn: "background" } : {}) })],
    ["hyper-band", person ? 1.2 : 0.6, () => ({ amount: 100, height: 35 + random() * 35, level: clamp(moment.brightness * 100, 25, 65), seed: seed() })],
    ["hyper-fractal", person ? 0.4 : 1.2, () => ({ amount: 100, copies: 2 + Math.floor(random() * 3), angle: random() * 360, contrast: chance(0.5) ? 100 : 0 })],
    ["hyper-rays", moment.light ? 2.2 : 0.7, () => ({ amount: 100, rayR: paint.tint[0], rayG: paint.tint[1], rayB: paint.tint[2], length: 80, seed: seed(), ...center })],
    ["hyper-invert", 1.3, () => ({ amount: 100, ...scope })],
    ["hyper-drift", 1.2, () => ({ amount: 100, shift: 120 + random() * 320, line: 3 + Math.floor(random() * 14), seed: seed() })],
    ["hyper-pull", person ? 2.4 : 1, () => ({ amount: 100, long: 30 + random() * 90, streaks: 30 + random() * 65, bulge: person ? 40 + random() * 60 : 20, often: 100, rate: 0, seed: seed(), ...(person?.clean && chance(0.5) ? { onlyOn: "subject" } : {}) })],
    ["hyper-light-burst", moment.light ? 1.6 : 0.8, () => ({ amount: 55 + random() * 30, ...center })],
    ["hyper-outline", 1.4, () => ({ amount: 100, keep: chance(0.5) ? 0 : 35, width: 5 + random() * 8, ...tint })],
    ["hyper-tv", 1, () => ({ amount: 100, split: 24 + random() * 40, seed: seed() })],
    ["look-heat", more ? 2.2 : 0, () => ({ amount: 100, palette: paint.heat, heat: 40 + random() * 35, glow: 40 + random() * 45, detail: 35, grain: 15, seed: seed(), ...scope })],
    ["look-match", more ? 1.4 : 0, () => ({ amount: 100, look: chance(0.25) ? "print" : paint.look, light: 90, glow: 60 })],
    ["look-lines", more ? 1.3 : 0, () => ({ amount: 100, where: chance(0.5) ? "all" : "patches", reach: 60, hue: Math.floor(random() * 360), spread: 30 + random() * 40, wash: chance(0.35) ? 80 : 0, space: 80 + random() * 80, seed: seed(), ...scope })],
    ["look-line", more ? 1.1 : 0, () => ({ amount: 100, shape: chance(0.7) ? "loops" : "scribble", many: 2 + Math.floor(random() * 3), over: 0.15, size: 110 + random() * 50, tintR: paint.tint[0], tintG: paint.tint[1], tintB: paint.tint[2], farR: paint.tint[0], farG: paint.tint[1], farB: paint.tint[2], seed: seed(), ...center })],
    ["look-bars", more ? 0.9 : 0, () => ({ amount: 100, many: 3, speed: 2.4, turns: true, twoR: paint.tint[0], twoG: paint.tint[1], twoB: paint.tint[2], seed: seed() })],
    ["look-blocks", more ? 0.8 : 0, () => ({ amount: 100, many: 16, seed: seed() })],
  ];
  const open = all.filter(([type, weight]) => weight > 0 && type !== last && suitsMoment(type, moment) && (!softer || !FLASHY.has(type)));
  let roll = random() * open.reduce((sum, item) => sum + item[1], 0);
  const chosen = open.find((item) => (roll -= item[1]) <= 0) ?? open[open.length - 1];
  return { type: chosen[0], params: chosen[2]() };
}

/** Looks for a burst of quick changes on one held shot. Every fourth is the plain picture: the eye needs something to hold on to. */
export function hyperBurstLooks(count: number, seed: number, softer: boolean): (HyperLook | null)[] {
  const random = hyperRandom(seed), paint = SECTION_COLORS[Math.floor(random() * SECTION_COLORS.length)];
  const moment: QuickMoment = { brightness: 0.45 };
  let last = "";
  return Array.from({ length: count }, (_, i) => {
    if (i > 0 && i % 4 === 3) return null;
    const look = hyperQuickLook(moment, random, paint, last, softer);
    last = look.type;
    return look;
  });
}

const BLOCK = 64;
let kept: { readonly key: string; readonly looks: (HyperLook | null)[] } | null = null;

/** The look the Quick Changes effect shows at `time` seconds, or null for the plain picture. The same settings always give the same looks. */
export function hyperQuickLookAt(time: number, { rate, burst, rest, seed, softer }: { readonly rate: number; readonly burst: number; readonly rest: number; readonly seed: number; readonly softer: boolean }): HyperLook | null {
  const at = Math.max(0, time) + 1e-4, round = rest > 0 ? burst + rest : Infinity, within = round < Infinity ? at % round : at;
  if (rate <= 0 || (round < Infinity && within >= burst)) return null;
  const step = Math.floor(within * rate) + (round < Infinity ? Math.floor(at / round) * Math.ceil(burst * rate) : 0);
  const key = `${seed}:${Math.floor(step / BLOCK)}:${softer}`;
  if (kept?.key !== key) kept = { key, looks: hyperBurstLooks(BLOCK, seed * 7919 + Math.floor(step / BLOCK) * 104729 + 13, softer) };
  return kept.looks[step % BLOCK];
}
