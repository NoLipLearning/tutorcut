/**
 * Hyperjumper Auto-Edit: turns clips, pictures and a song into a whole video in that style.
 *
 *  1. `listenToMusic` finds the hits and the biggest rise in a song (plain samples in, no browser needed).
 *  2. `planHyperEdit` decides everything: which part of the song, where the drop is, bursts and rests, which moment of
 *     which clip, which effect, which cut, where the words go. It counts in whole frames and draws every choice from a
 *     seed, so the same material, settings and seed always give the same video.
 *  3. `buildHyperTimeline` turns the plan into ordinary tracks, clips, effects, keyframes and texts.
 *
 * Pace, from measuring real videos: bursts of 0.8 to 1.2 seconds holding 7 to 13 changes, then a rest of 0.5 to 2 seconds
 * on one strong shot. Only the start of a burst or main shot sits on a hit; inside a burst frames are counted. Most quick
 * changes are a new look on one held shot, not new footage. More: docs/hyperjumper.md.
 */
import { adaptHyperLook } from "./adapt-hyper-look";
import type { Clip, Effect, Keyframe, Timeline, Track, Transition } from "../types/timeline";
import { isLightLed } from "../video/clip-light";
import { hyperQuickLook, hyperRandom, middleOf, SECTION_COLORS, suitsMoment, type HyperLook, type HyperPerson } from "../video/hyper-quick-looks";
import { DEFAULT_TEXT_TRANSFORM, type TextClip } from "../text/types";
import { hyperTitle, type HyperWordLook } from "../text/hyper-title";
import { canMakeScene, chooseScene, sceneFlashes, SCENE_WORDS, type HyperScene } from "./hyper-scenes";

type Params = HyperLook["params"];
export type { HyperLook, HyperPerson };
export { hyperRandom };

/* ------------------------------------------------- what goes in ------------------------------------------------- */

/** One good instant of a clip or picture. */
export interface HyperMoment {
  /** Seconds into the file. */
  readonly time: number;
  /** 0 to 1: sharp, well lit, something happening. */
  readonly score: number;
  readonly brightness: number;
  /** Statistics from the same thumbnail used for scoring. Absent on old recipes. */
  readonly profile?: { readonly contrast: number; readonly detail: number; readonly motion: number; readonly chroma: number };
  readonly person?: HyperPerson;
  /** The brightest spot, when there is one worth bursting from. */
  readonly light?: { readonly x: number; readonly y: number };
  /** Where the eye goes when nobody is there: what moves, or stands out. */
  readonly spot?: { readonly x: number; readonly y: number };
  /** There is hardly anything to see: an empty road, a bare wall. */
  readonly plain?: boolean;
  /** Exposure settings that make a dark, foggy or washed-out moment watchable. `brightness` is what it has with them. */
  readonly lift?: HyperLift;
  /** The light, colors and drawing there (`lookToText`), for Match a Look. Left out where `lift` changes them first. */
  readonly clipLook?: string;
}
export interface HyperLift { readonly exposure: number; readonly offset: number; readonly gamma: number; /** Share of its color the clip keeps. */ readonly color?: number }

export interface HyperSource {
  readonly mediaId: string;
  readonly kind: "video" | "image";
  /** Seconds; pictures can be held as long as needed. */
  readonly duration: number;
  readonly width: number;
  readonly height: number;
  readonly moments: readonly HyperMoment[];
  /** Its person cut out as a picture of their own, for 3D scenes. */
  readonly figure?: { readonly mediaId: string; readonly width: number; readonly height: number };
}

export interface HyperHit { readonly time: number; readonly strength: number }

export interface HyperMusic {
  readonly mediaId: string;
  readonly duration: number;
  readonly hits: readonly HyperHit[];
  /** Starts of bars; empty when the beat is unclear. */
  readonly bars: readonly number[];
  /** Where the song rises the most. */
  readonly rise: number | null;
}

export interface HyperOptions {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly seconds: number;
  /** 1 (calm) to 5 (relentless). */
  readonly wildness: number;
  readonly seed: number;
  /** One line per title. */
  readonly words: readonly string[];
  readonly music: "keep" | "remix";
  /** At most three flashes in any second. */
  readonly softer: boolean;
  /** Turns some shots into 3D scenes. */
  readonly scenes?: boolean;
  /** A shot with its own number here keeps its place and gets another look. */
  readonly shotSeeds?: Readonly<Record<number, number>>;
}

/* ------------------------------------------------ what comes out ------------------------------------------------ */

export type HyperMove = "push" | "pull" | "punch" | "slide" | "still";

export interface HyperPiece {
  readonly start: number;
  readonly frames: number;
  readonly source: number;
  /** Seconds into the file. */
  readonly from: number;
  readonly speed: number;
  readonly looks: readonly HyperLook[];
  readonly move: HyperMove;
  /** Where the camera goes, as shares of the picture. */
  readonly focus: { readonly x: number; readonly y: number };
  readonly zoom: readonly [number, number];
  readonly layer: "main" | "person";
  readonly brightness: number;
  readonly lift?: HyperLift;
  /** The light, colors and drawing there (`lookToText`), for Match a Look. Left out where `lift` changes them first. */
  readonly clipLook?: string;
}

export type HyperRole = "hook" | "rest" | "burst" | "drop" | "end";
export interface HyperShot {
  readonly index: number;
  readonly role: HyperRole;
  readonly start: number;
  readonly frames: number;
  readonly pieces: readonly HyperPiece[];
  /** How this shot arrives. */
  readonly cut: { readonly type: "stripWhip" | "lightBurst" | "tornSmear"; readonly frames: number; readonly params: Record<string, unknown> } | null;
  readonly words: { readonly text: string; readonly look: HyperWordLook; readonly start: number; readonly frames: number } | null;
  /** A 3D scene instead of pieces. */
  readonly scene?: HyperScene;
}

export interface HyperSound {
  /** Seconds in the edit. */
  readonly start: number;
  readonly duration: number;
  /** Seconds into the song. */
  readonly from: number;
  readonly speed: number;
  readonly sound: "plain" | "far" | "blown";
}

export interface HyperPlan {
  readonly frames: number;
  readonly dropFrame: number;
  readonly shots: readonly HyperShot[];
  readonly sounds: readonly HyperSound[];
  /** The most flashes in any one second. */
  readonly flashesPerSecond: number;
  readonly changesPerSecond: number;
}

/* ---------------------------------------------------- listening ---------------------------------------------------- */

/** Hits and the biggest rise, from one channel of samples. Never invents a beat: quiet or steady sound gives few hits. */
export function listenToMusic(samples: Float32Array, sampleRate: number): { hits: HyperHit[]; rise: number | null; loudness: number[] } {
  const hop = Math.max(1, Math.round(sampleRate / 100)), count = Math.floor(samples.length / hop);
  const low = new Float32Array(count), all = new Float32Array(count);
  // Drums live in the lows and in fast changes, so both are followed.
  const smooth = 1 - Math.exp((-2 * Math.PI * 160) / sampleRate);
  let bass = 0, before = 0;
  for (let i = 0; i < count; i++) {
    let a = 0, b = 0;
    for (let k = i * hop; k < (i + 1) * hop; k++) {
      const v = samples[k];
      bass += (v - bass) * smooth;
      a += bass * bass;
      b += (v - before) * (v - before);
      before = v;
    }
    low[i] = Math.sqrt(a / hop);
    all[i] = Math.sqrt(b / hop);
  }
  const level = (from: number, to: number) => {
    let sum = 0;
    const a = Math.max(0, Math.round(from)), z = Math.min(count, Math.round(to));
    for (let i = a; i < z; i++) sum += low[i] + all[i];
    return z > a ? sum / (z - a) : 0;
  };
  const rises = new Float32Array(count);
  let top = 0;
  for (let i = 3; i < count; i++) {
    rises[i] = Math.max(0, low[i] - (low[i - 1] + low[i - 2] + low[i - 3]) / 3) * 1.5 + Math.max(0, all[i] - (all[i - 1] + all[i - 2] + all[i - 3]) / 3);
    if (rises[i] > top) top = rises[i];
  }
  const hits: HyperHit[] = [];
  if (top > 1e-4) for (let i = 1; i < count - 1; i++) {
    const v = rises[i];
    if (v < rises[i - 1] || v < rises[i + 1]) continue;
    let near = 0, n = 0;
    for (let k = Math.max(0, i - 40); k < Math.min(count, i + 40); k++) { near += rises[k]; n++; }
    if (v < (near / n) * 3 || v < top * 0.08) continue;
    const last = hits[hits.length - 1], strength = Math.min(1, v / top);
    if (last && i / 100 - last.time < 0.11) { if (strength > last.strength) hits[hits.length - 1] = { time: i / 100, strength }; }
    else hits.push({ time: i / 100, strength });
  }
  const loudness: number[] = [];
  for (let i = 0; i < count; i += 10) loudness.push(level(i, i + 10));
  // The biggest rise: loud for the next three seconds, quiet for the three before.
  let rise: number | null = null, best = 1.25;
  for (const hit of hits) {
    const at = hit.time * 100;
    if (at < 150 || at > count - 150) continue;
    const after = level(at, at + 300), ratio = after / Math.max(level(at - 300, at - 5), after * 0.02, 1e-6);
    if (ratio > best) { best = ratio; rise = hit.time; }
  }
  return { hits, rise, loudness };
}

/* ---------------------------------------------------- planning ---------------------------------------------------- */

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** How calm to relentless spends its frames: change every N frames, burst seconds, rest seconds. */
const PACE: Readonly<Record<number, { step: number; burst: [number, number]; rest: [number, number]; accent: number }>> = {
  1: { step: 7, burst: [0.7, 0.9], rest: [1.6, 3], accent: 0.15 },
  2: { step: 5, burst: [0.8, 1], rest: [1.1, 2.2], accent: 0.3 },
  3: { step: 4, burst: [0.8, 1.1], rest: [0.8, 1.9], accent: 0.45 },
  4: { step: 3, burst: [0.8, 1.2], rest: [0.6, 1.6], accent: 0.6 },
  5: { step: 3, burst: [0.9, 1.3], rest: [0.45, 1.1], accent: 0.75 },
};

interface Found { readonly source: number; readonly moment: HyperMoment }

const focusOf = ({ person, spot }: HyperMoment) => ({ x: person?.x ?? spot?.x ?? 0.5, y: person?.y ?? spot?.y ?? 0.5 });

/** The part of the song to use and where its rise lands, in edit seconds. */
function chooseMusic(music: HyperMusic | null, options: HyperOptions, sourceIds: ReadonlySet<string>) {
  if (!music) return { seconds: options.seconds, songStart: 0, speed: 1, drop: options.seconds * 0.4, own: false };
  // Sound that belongs to one of the clips stays as it is, so lips keep matching.
  const own = sourceIds.has(music.mediaId), speed = options.music === "remix" && !own ? 1.25 : 1;
  const seconds = Math.min(options.seconds, music.duration / speed);
  const span = seconds * speed, latest = Math.max(0, music.duration - span);
  const strong = [...music.hits].sort((a, b) => b.strength - a.strength).slice(0, 12);
  const rise = music.rise ?? strong.find((hit) => hit.time > span * 0.25 && hit.time < music.duration - span * 0.3)?.time ?? span * 0.4;
  let songStart = clamp(rise - span * 0.4, 0, latest);
  const bar = music.bars.reduce<number | null>((best, at) => (at <= latest && (best === null || Math.abs(at - songStart) < Math.abs(best - songStart)) ? at : best), null);
  if (bar !== null && Math.abs(bar - songStart) < 1.5) songStart = bar;
  const drop = (rise - songStart) / speed;
  return { seconds, songStart, speed, drop: drop > seconds * 0.12 && drop < seconds * 0.85 ? drop : seconds * 0.4, own };
}

export function planHyperEdit(sources: readonly HyperSource[], music: HyperMusic | null, options: HyperOptions): HyperPlan {
  const usable = sources.map((source, index) => ({ source, index })).filter(({ source }) => source.moments.length > 0);
  if (!usable.length) return { frames: 0, dropFrame: 0, shots: [], sounds: [], flashesPerSecond: 0, changesPerSecond: 0 };
  const { fps } = options, wild = clamp(Math.round(options.wildness), 1, 5), pace = PACE[wild];
  const F = (seconds: number) => Math.max(1, Math.round(seconds * fps));
  const heard = chooseMusic(music, options, new Set(sources.map((source) => source.mediaId)));
  const total = Math.max(F(2), Math.floor(heard.seconds * fps));
  const step = Math.max(options.softer ? F(0.18) : 1, Math.round((pace.step * fps) / 30));
  const hits = (music?.hits ?? []).map((hit) => ({ frame: Math.round(((hit.time - heard.songStart) / heard.speed) * fps), strength: hit.strength })).filter((hit) => hit.frame > 0 && hit.frame < total);
  /** Moves a cut to the strongest hit nearby. */
  const onHit = (frame: number, reach: number) => {
    let best = frame, value = 0;
    for (const hit of hits) {
      const away = Math.abs(hit.frame - frame);
      if (away > reach) continue;
      const v = hit.strength * (1 - away / (reach * 1.6));
      if (v > value) { value = v; best = hit.frame; }
    }
    return best;
  };

  /* The skeleton: hook, then rests and bursts in turn, the drop on the rise, an end. */
  const rand = hyperRandom(options.seed);
  const lines = options.words.map((line) => line.trim()).filter(Boolean);
  const hookLine = lines.length > 1 ? lines[0] : null, endLine = lines.length ? lines[lines.length - 1] : null, middle = lines.slice(hookLine ? 1 : 0, -1);
  // Scenes draw their places from numbers of their own, so an edit without them stays exactly as it was.
  const place = hyperRandom(options.seed + 5151), roomy = !!options.scenes && canMakeScene(usable.map(({ source }) => source), "", options.softer);
  const endScene = !!options.scenes && endLine !== null && endLine.length <= SCENE_WORDS && total >= F(8) && (place() < 0.75 || total < F(14));
  const endFrames = Math.min(F(endScene ? 2.4 : 1.6), Math.floor(total * 0.2)), endAt = total - endFrames;
  const drop = clamp(onHit(F(heard.drop), F(0.3)), F(1), Math.max(F(1), endAt - F(0.8)));
  const slots: { role: HyperRole; start: number; frames: number; scene?: boolean }[] = [];
  const least = F(0.4);
  let nextScene = F(2.2 + place() * 1.5);
  const fill = (from: number, to: number, first: HyperRole) => {
    let at = from, role = first;
    while (at < to) {
      const [lo, hi] = role === "burst" ? pace.burst : role === "drop" ? [Math.max(0.9, pace.rest[0]), Math.max(1.4, pace.rest[1])] : role === "hook" ? [0.7, 1.1] : pace.rest;
      // Rests lean short with a few long ones: evenly spaced changes feel like a slideshow.
      const share = role === "rest" ? rand() ** 1.7 : rand();
      // Something else comes after a scene, so the drop and the end card keep the way they arrive.
      const scene = roomy && role === "rest" && at >= nextScene && to - at >= F(4.2);
      let next = onHit(at + F(scene ? 1.8 + place() * 1.1 : lo + (hi - lo) * share), F(0.22));
      next = clamp(next, at + Math.max(least, role === "burst" ? step * 3 : least), to);
      if (to - next < F(0.55)) next = to;
      slots.push({ role, start: at, frames: next - at, ...(scene ? { scene } : {}) });
      if (scene) nextScene = next + F(5 + place() * 2.5);
      at = next;
      role = role === "burst" ? "rest" : "burst";
    }
  };
  fill(0, drop, "hook");
  fill(drop, endAt, "drop");
  if (endFrames > 0) slots.push({ role: "end", start: endAt, frames: total - endAt, ...(endScene ? { scene: true } : {}) });

  // Short edits may have had no room for one: then a rest and the burst after it become a scene, but not right before the drop.
  if (roomy && !slots.some((slot) => slot.scene)) {
    const at = slots.map((slot, i) => ({ i, frames: slot.frames + (slots[i + 1]?.frames ?? 0) })).filter(({ i, frames }) => slots[i].role === "rest" && slots[i + 1]?.role === "burst" && slots[i + 2]?.role !== "drop" && frames >= F(1.2) && frames <= F(3.2)).sort((a, b) => b.frames - a.frames)[0];
    if (at) slots.splice(at.i, 2, { role: "rest", start: slots[at.i].start, frames: at.frames, scene: true });
  }

  /* Choosing footage. */
  const used: { source: number; time: number }[] = [];
  const videoRoom = (source: HyperSource, seconds: number) => source.kind === "image" || source.duration >= seconds * 0.8;
  const pick = (random: () => number, seconds: number, wish: (moment: HyperMoment, source: HyperSource) => number, avoid: number): Found => {
    let best: Found | null = null, value = -Infinity;
    for (const { source, index } of usable) {
      const times = used.filter((item) => item.source === index).length;
      for (const moment of source.moments) {
        const repeats = used.filter((item) => item.source === index && Math.abs(item.time - moment.time) < 0.6).length;
        const v = moment.score - (moment.plain ? 0.4 : 0) + wish(moment, source) + random() * 0.45 - repeats * 0.8 - times * (usable.length > 1 ? 0.22 : 0) - (index === avoid && usable.length > 1 ? 0.7 : 0) - (videoRoom(source, seconds) ? 0 : 1.5);
        if (v > value) { value = v; best = { source: index, moment }; }
      }
    }
    used.push({ source: best!.source, time: best!.moment.time });
    return best!;
  };
  const ownIndex = heard.own ? sources.findIndex((source) => source.mediaId === music!.mediaId) : -1;
  /** Where to start reading so the good moment is inside and the clip does not run out. */
  const readFrom = (at: Found, frame: number, frames: number) => {
    const source = sources[at.source];
    if (source.kind === "image") return 0;
    const length = frames / fps, last = Math.max(0, source.duration - length - 0.05);
    // The clip whose sound is playing stays in step with it.
    if (at.source === ownIndex) return clamp(heard.songStart + frame / fps, 0, last);
    return clamp(at.moment.time - length * 0.35, 0, last);
  };

  const restSlots = slots.map((slot, i) => ({ slot, i })).filter(({ slot }) => (slot.role === "rest" || slot.role === "drop") && slot.frames >= F(0.6)).map(({ i }) => i);
  const wordsAt = new Map<number, string>();
  middle.forEach((line, k) => { if (restSlots.length) { const at = restSlots[Math.min(restSlots.length - 1, Math.floor(((k + 0.5) / middle.length) * restSlots.length))]; if (!wordsAt.has(at)) wordsAt.set(at, line); } });

  /* Dressing every slot. */
  const color = (frame: number) => SECTION_COLORS[(Math.floor(hyperRandom(options.seed + 77)() * SECTION_COLORS.length) + (frame < drop ? 0 : frame < (drop + total) / 2 ? 1 : 2)) % SECTION_COLORS.length];
  const shots: HyperShot[] = [];
  const scenesUsed: HyperScene["preset"][] = [];
  let lastLook = "", lastBurst = "", held: Found | null = null;
  const poolSize = usable.reduce((sum, { source }) => sum + Math.min(source.moments.length, source.kind === "image" ? 1 : 3), 0);

  slots.forEach((slot, index) => {
    const random = hyperRandom(options.shotSeeds?.[index] ?? options.seed * 7919 + index * 104729 + 13);
    const chance = (p: number) => random() < p;
    const seed = () => 1 + Math.floor(random() * 9998);
    const paint = color(slot.start), length = slot.frames / fps;
    const tint: Params = { tintR: paint.tint[0], tintG: paint.tint[1], tintB: paint.tint[2] };
    const fits = new Map<number, HyperMoment>();
    const center = middleOf;

    const quick = (moment: HyperMoment): HyperLook => {
      const look = hyperQuickLook(moment, random, paint, lastLook, options.softer, true);
      lastLook = look.type;
      return look;
    };
    /** The look a whole main shot wears: readable, with a light finish on top. */
    const calm = (moment: HyperMoment): HyperLook[] => {
      // On a clean person the wild pictures go behind them, so the shot stays readable. The calmer the edit, the more often a shot is left alone.
      const behind = moment.person?.clean === true, looks: HyperLook[] = [];
      const all: (readonly [string, number, () => Params])[] = [
        ["none", (5 - wild) * 0.9, () => ({})],
        ["hyper-one-color", 2.2, () => ({ amount: 90, glow: 60, contrast: 45, ...tint, ...(behind && chance(0.5) ? { onlyOn: "background" } : {}) })],
        ["look-match", 2.4, () => ({ amount: 100, look: paint.look, light: 60, glow: 45 })],
        ["look-heat", wild >= 4 ? 0.8 : 0, () => ({ amount: 100, palette: paint.heat, glow: 55, detail: 40, grain: 12, seed: seed(), ...(behind ? { onlyOn: "background" } : {}) })],
        ["hyper-holy-glow", 2.4, () => ({ amount: 85, level: clamp(moment.brightness * 100 + 12, 35, 75), rays: 80, ...center(moment) })],
        ["hyper-melt", behind ? 2 : 0, () => ({ amount: 100, palette: chance(0.5) ? "rainbow" : paint.palette, bands: 1.6 + random(), warp: 90, holes: chance(0.3) ? 55 : 0, seed: seed(), onlyOn: "background" })],
        ["hyper-stretch", behind ? 1.6 : 0, () => ({ amount: 100, color: 100, shape: "rays", edge: 24, bend: (random() - 0.5) * 50, rate: options.softer ? 0 : 6, seed: seed(), ...center(moment), onlyOn: "background" })],
        ["hyper-rays", behind ? 1.6 : 0.5, () => ({ amount: 100, mode: "lines", length: 60, rate: options.softer ? 0 : 8, rayR: paint.tint[0], rayG: paint.tint[1], rayB: paint.tint[2], seed: seed(), ...(behind ? { onlyOn: "background" } : {}) })],
        ["hyper-outline", wild >= 3 ? 0.8 : 0, () => ({ amount: 100, keep: 45, level: 30, ...tint, ...(behind ? { onlyOn: "subject" } : {}) })],
        ["hyper-blocks", wild >= 3 && !options.softer ? 1 : 0, () => ({ amount: 60, strips: 1, lines: 60, size: 4 + random() * 5, rate: 8, seed: seed(), ...(behind ? { onlyOn: "background" } : {}) })],
      ];
      const open = all.filter(([type]) => suitsMoment(type, moment));
      let roll = random() * open.reduce((sum, item) => sum + item[1], 0);
      const chosen = open.find((item) => (roll -= item[1]) <= 0) ?? open[0];
      if (chosen[0] !== "none") looks.push({ type: chosen[0], params: chosen[2]() });
      if (!options.softer && wild >= 3 && chance(0.12 * wild - 0.15)) looks.push({ type: "hyper-flicker", params: { amount: 100, rate: 6 + 2 * Math.floor(random() * 4), dark: 45, bright: 145, seed: seed() } });
      else if (chance(0.5)) looks.push({ type: "hyper-tv", params: { amount: 45, split: 8, flicker: options.softer ? 0 : 18, seed: seed() } });
      return looks;
    };
    const movement = (moment: HyperMoment, big: boolean): Camera => {
      const focus = focusOf(moment), roll = random();
      if (big || roll < 0.25) return { move: "punch", focus, zoom: [1.55, 1.06] };
      if (roll < 0.7) return { move: "push", focus, zoom: [1.02, 1.12 + 0.05 * wild] };
      if (roll < 0.85) return { move: "pull", focus, zoom: [1.3, 1.03] };
      return { move: "slide", focus, zoom: [1.22, 1.22] };
    };

    const pieces: HyperPiece[] = [];
    const add = (from: Found, start: number, frames: number, at: number, looks: readonly HyperLook[], camera: Camera, layer: "main" | "person" = "main") => {
      const source = sources[from.source], length = frames / fps;
      // A clip that would run out starts earlier; one that is too short altogether plays slower.
      const speed = source.kind === "video" && source.duration < length ? source.duration / length : 1;
      const read = source.kind === "video" ? clamp(at, 0, Math.max(0, source.duration - length * speed)) : 0;
      // Audio sync and stutters can move the actual read away from the scored moment. Pieces of one shot keep one fit: a look that jumps is a mistake.
      const middle = read + length * speed / 2, kept = fits.get(from.source);
      const sample = kept && Math.abs(kept.time - middle) < 1.5 ? kept
        : source.moments.reduce((best, m) => (Math.abs(m.time - middle) < Math.abs(best.time - middle) ? m : best), from.moment);
      fits.set(from.source, sample);
      pieces.push({ start, frames, source: from.source, from: read, speed, looks: looks.map((look) => adaptHyperLook(look, sample)), ...camera, layer, brightness: sample.brightness, ...(sample.lift ? { lift: sample.lift } : {}), ...(sample.clipLook ? { clipLook: sample.clipLook } : {}) });
    };
    const still = (moment: HyperMoment, zoom = 1): Camera => ({ move: "still", focus: focusOf(moment), zoom: [zoom, zoom] });
    const end = slot.start + slot.frames;
    let words: HyperShot["words"] = null, cut: HyperShot["cut"] = null;

    if (slot.scene) {
      const line = slot.role === "end" ? endLine : wordsAt.get(index) ?? null, short = line !== null && line.length <= SCENE_WORDS, beats = hits.filter((hit) => hit.frame >= slot.start && hit.frame < end).map((hit) => (hit.frame - slot.start) / fps);
      const scene = chooseScene(sources, short ? line : "", options.softer, beats, scenesUsed, hexOf(paint.tint), random);
      if (scene) {
        scenesUsed.push(scene.preset);
        // The burst after it goes on with someone or something that was just seen.
        const seen = scene.cast[0] ?? scene.pictures[0];
        held = seen === undefined ? null : { source: seen, moment: sources[seen].moments.reduce((a, b) => (b.score > a.score ? b : a)) };
        if (line && !scene.words) words = { text: line, look: "type-streak", start: slot.start, frames: slot.frames };
        shots.push({ index, role: slot.role, start: slot.start, frames: slot.frames, pieces, cut, words, scene });
        return;
      }
    }
    if (slot.role === "burst") {
      const subject = held ?? pick(random, length, () => 0, -1), base = subject.moment;
      const kinds: [string, number][] = [["looks", 3], ["pictures", poolSize >= 4 ? 1.4 : 0], ["projector", poolSize >= 5 ? 0.8 : 0], ["flicker", base.person?.clean && poolSize >= 3 ? 2.6 : 0]];
      const open = kinds.filter(([kind, weight]) => weight > 0 && (kind !== lastBurst || kind === "looks"));
      let roll = random() * open.reduce((sum, item) => sum + item[1], 0);
      const kind = (open.find((item) => (roll -= item[1]) <= 0) ?? open[0])[0];
      lastBurst = kind;
      // The next shot may arrive with a move that needs footage on both sides, so a burst ends on a slightly longer piece.
      const tail = Math.max(step, F(0.2)), marks: number[] = [];
      for (let at = slot.start; at < end; ) {
        marks.push(at);
        const size = step + (chance(0.2) ? step : 0) + (chance(0.15) && !options.softer ? -1 : 0);
        at = end - (at + size) < tail ? end : at + Math.max(1, size);
      }
      const ends = marks.map((_, i) => marks[i + 1] ?? end);
      const from = readFrom(subject, slot.start, slot.frames), stutter = chance(0.35) && subject.source !== ownIndex;
      const others = marks.map(() => null as Found | null);
      if (kind !== "looks") marks.forEach((_, i) => { others[i] = pick(random, 0.2, (moment) => (moment.person && kind === "flicker" ? -0.6 : 0), others[i - 1]?.source ?? subject.source); });
      marks.forEach((start, i) => {
        const frames = ends[i] - start;
        const flow = sources[subject.source].kind === "image" ? 0 : from + (stutter ? (i % 3) * (step / fps) : (start - slot.start) / fps);
        const other = others[i];
        if (kind === "flicker" && other) {
          add(other, start, frames, readFrom(other, start, frames), i % 3 === 1 ? [quick({ ...other.moment, person: undefined })] : [], still(other.moment, 1 + random() * 0.4));
          return;
        }
        if (other) {
          const looks: HyperLook[] = kind === "projector" ? [{ type: "hyper-projector", params: { amount: 100, rate: 0, warmth: 65, flicker: options.softer ? 0 : 30, seed: seed() } }] : i % 2 ? [quick(other.moment)] : [];
          add(other, start, frames, readFrom(other, start, frames), looks, still(other.moment, kind === "projector" ? 1 : 1 + random() * 0.35));
          return;
        }
        // Every fourth change or so is the plain picture, closer: the eye needs something to hold on to.
        const plain = i > 0 && i % 4 === 3;
        add(subject, start, frames, flow, plain ? [] : [quick(base)], still(base, plain ? 1.5 + random() * 0.6 : 1.05 + (i / marks.length) * 0.35));
      });
      if (kind === "flicker") add(subject, slot.start, slot.frames, from, [{ type: "hyper-cutout", params: { amount: 100, onlyOn: "background" } }, ...(chance(0.4) ? [{ type: "hyper-burn", params: { amount: 100, contrast: 80, darkR: paint.dark[0], darkG: paint.dark[1], darkB: paint.dark[2], lightR: paint.light[0], lightG: paint.light[1], lightB: paint.light[2] } }] : [])], { move: "push", focus: { x: base.person!.x, y: base.person!.y }, zoom: [1.05, 1.25] }, "person");
      const line = wordsAt.get(index - 1);
      if (line && base.person && line.length <= 18) words = { text: line, look: "word-swarm", start: slot.start, frames: slot.frames };
    } else {
      const wish = (moment: HyperMoment) => (slot.role === "hook" || slot.role === "drop" || slot.role === "end" ? moment.score * 0.8 : 0) + (moment.person ? 0.15 : 0);
      const from: Found = pick(random, length, wish, held?.source ?? -1), moment = from.moment;
      held = from;
      const read = readFrom(from, slot.start, slot.frames), video = sources[from.source].kind === "video";
      const onBlack = slot.role === "end" && endLine !== null;
      const previous = shots[index - 1]?.pieces.filter((piece) => piece.layer === "main").at(-1);
      // A move between shots needs a few frames of both.
      const room = previous && !onBlack ? Math.min(previous.frames, Math.floor(slot.frames / 2)) * 2 : 0;
      if (slot.role === "drop" && room >= F(0.2)) {
        cut = options.softer ? { type: "stripWhip", frames: Math.min(room, F(0.27)), params: { direction: "left" } }
          : { type: "lightBurst", frames: Math.min(room, F(0.7)), params: { hold: 0.55, center: { x: moment.light?.x ?? 0.5, y: moment.light?.y ?? 0.45 } } };
      } else if (room >= F(0.2) && slot.role !== "hook") {
        const roll = random(), light = moment.light ? 0.4 : 0.22;
        if (roll < light && !options.softer) cut = { type: "lightBurst", frames: Math.min(room, F(0.33)), params: { hold: 0.2, center: { x: moment.light?.x ?? 0.5, y: moment.light?.y ?? 0.45 } } };
        else if (roll < light + 0.16 && !options.softer) cut = { type: "tornSmear", frames: Math.min(room, F(0.3)), params: { direction: roll < light + 0.08 ? "left" : "right", length: 0.8, patch: 0.4, tear: 0.7 } };
        else if (roll < light + 0.38) cut = { type: "stripWhip", frames: Math.min(room, F(0.2 + random() * 0.1)), params: { direction: ["left", "right", "up", "down"][Math.floor(random() * 4)] } };
      }
      if (!onBlack) {
        const camera = movement(moment, slot.role === "drop"), looks = calm(moment);
        // A short jolt first, then the readable shot.
        const jolt = !cut && slot.frames >= least + step * 2 && chance(pace.accent) ? step + (chance(0.4) ? 1 : 0) : 0;
        if (jolt) add(from, slot.start, jolt, read, [quick(moment)], still(moment, camera.zoom[0]));
        add(from, slot.start + jolt, slot.frames - jolt, video ? read + jolt / fps : 0, looks, camera);
      }
      const line = slot.role === "hook" ? hookLine : slot.role === "end" ? endLine : wordsAt.get(index) ?? null;
      if (line) words = { text: line, look: slot.role === "end" ? (wild >= 4 && !options.softer ? "blink-card" : "glow-type") : "type-streak", start: slot.start + (cut ? Math.ceil(cut.frames / 2) : 0), frames: slot.frames - (cut ? Math.ceil(cut.frames / 2) : 0) };
    }
    shots.push({ index, role: slot.role, start: slot.start, frames: slot.frames, pieces, cut, words });
  });

  const checked = options.softer ? shots.map((shot) => ({ ...shot, pieces: soften(shot.pieces, sources, fps) })) : shots;
  const plan = { frames: total, dropFrame: drop, shots: checked, sounds: music ? planSound(heard, hits.map((hit) => ({ time: hit.frame / fps, strength: hit.strength })), drop / fps, options) : [] };
  const cuts = checked.flatMap((shot) => shot.pieces.filter((piece) => piece.layer === "main")).length + checked.filter((shot) => shot.scene).length;
  return { ...plan, flashesPerSecond: countFlashes(checked, fps), changesPerSecond: cuts / (total / fps) };
}

const hexOf = (tint: readonly number[]) => `#${tint.map((value) => Math.round(clamp(value, 0, 255)).toString(16).padStart(2, "0")).join("")}`;

type Camera = Only<HyperPiece, "move" | "focus" | "zoom">;
type Only<T, K extends keyof T> = { readonly [P in K]: T[P] };

/* ------------------------------------------------------ sound ------------------------------------------------------ */

/**
 * Keep: one piece. Remix: faster and higher all through, far away until the drop, a gap of silence just before it, blown out
 * from there on, and two chops where a slice plays three times. Chops and gaps replace music, never push it, so every hit
 * stays where the picture expects it.
 */
function planSound(heard: ReturnType<typeof chooseMusic>, hits: readonly HyperHit[], drop: number, options: HyperOptions): HyperSound[] {
  const song = (at: number) => heard.songStart + at * heard.speed;
  const whole = (start: number, end: number, sound: HyperSound["sound"]): HyperSound => ({ start, duration: end - start, from: song(start), speed: heard.speed, sound });
  if (options.music === "keep" || heard.own) return [whole(0, heard.seconds, "plain")];
  const random = hyperRandom(options.seed + 4242), slice = 0.14 + random() * 0.06;
  const far = Math.max(0, Math.min(drop - 0.6, drop * 0.55));
  const chops = [[drop * 0.6, drop - 0.8], [drop + 1.5, heard.seconds - 1]].flatMap(([lo, hi]) => {
    const inside = hits.filter((hit) => hit.time > lo && hit.time + slice * 3 < hi).sort((a, b) => b.strength - a.strength);
    return inside.length ? [inside[Math.floor(random() * Math.min(3, inside.length))].time] : [];
  });
  const marks = [0, far, drop - 0.17, drop, heard.seconds, ...chops.flatMap((at) => [at, at + slice, at + slice * 2, at + slice * 3])].filter((at) => at >= 0 && at <= heard.seconds).sort((a, b) => a - b);
  const out: HyperSound[] = [];
  for (let i = 0; i < marks.length - 1; i++) {
    const start = marks[i], end = marks[i + 1], mid = (start + end) / 2;
    if (end - start < 0.005 || (mid > drop - 0.17 && mid < drop)) continue;
    const sound: HyperSound["sound"] = mid < far ? "far" : mid > drop ? "blown" : "plain";
    const chop = chops.find((at) => mid > at && mid < at + slice * 3);
    const last = out[out.length - 1];
    if (chop !== undefined) out.push({ ...whole(start, end, sound), from: song(chop) });
    else if (last && last.sound === sound && Math.abs(last.start + last.duration - start) < 1e-6 && Math.abs(last.from + last.duration * last.speed - song(start)) < 1e-6) out[out.length - 1] = { ...last, duration: last.duration + end - start };
    else out.push(whole(start, end, sound));
  }
  return out;
}

/* ----------------------------------------------------- flashing ----------------------------------------------------- */


/** About how bright a piece looks, 0 to 1. */
function lightOf(piece: HyperPiece): number {
  const main = piece.looks[0], b = piece.brightness;
  switch (main?.type) {
    case "hyper-invert": return 1 - b;
    case "hyper-light-burst": return clamp(b + 0.45, 0, 1);
    case "hyper-band": case "hyper-fractal": case "hyper-blocks": return 0.5 * b + 0.25;
    case "hyper-burn": return b * 0.8;
    case "hyper-relief": return 0.45;
    case "hyper-outline": return main.params.onlyOn ? b : 0.3;
    case "hyper-projector": return b * 0.55;
    default: return b;
  }
}

/** A flash is a jump up and back down (or the other way) of a tenth of full light: the common safety rule. */
export function countFlashes(shots: readonly HyperShot[], fps: number): number {
  const turns: number[] = [];
  let level: number | null = null, direction = 0;
  const see = (frame: number, light: number) => {
    // Relative light, as the rule measures it: not the number stored in the picture.
    const now = light ** 2.2;
    if (level === null) { level = now; return; }
    if (Math.abs(now - level) < 0.1 || Math.min(now, level) > 0.8) { if (direction === 0 || Math.sign(now - level) === direction) level = now; return; }
    const next = Math.sign(now - level);
    if (next !== direction) turns.push(frame);
    direction = next;
    level = now;
  };
  for (const shot of shots) {
    if (shot.cut?.type === "lightBurst") see(shot.start - 1, 1);
    for (const piece of shot.pieces) if (piece.layer === "main") {
      const flicker = piece.looks.find((look) => look.type === "hyper-flicker"), every = flicker ? fps / Number(flicker.params.rate) : piece.frames;
      for (let i = 0; i * every < piece.frames; i++) see(piece.start + i * every, clamp(lightOf(piece) * (!flicker ? 1 : i % 2 ? 0.45 : 1.45), 0, 1));
    }
    if (shot.scene) for (const time of sceneFlashes(shot.scene, shot.frames / fps, fps)) { see(shot.start + time * fps, 0.75); see(shot.start + (time + 0.05) * fps, 0.3); }
    if (shot.words?.look === "blink-card") for (let i = 0; i < shot.words.frames / fps / 0.27; i++) { see(shot.words.start + i * 0.27 * fps, 0.6); see(shot.words.start + (i + 0.75) * 0.27 * fps, 0); }
  }
  let most = 0;
  for (let i = 0; i < turns.length; i++) {
    let n = 0;
    for (let k = i; k < turns.length && turns[k] - turns[i] < fps; k++) n++;
    most = Math.max(most, Math.floor(n / 2));
  }
  return most;
}

/** Joins quick pieces whose light differs a lot to the one before, by keeping the earlier picture on screen. */
function soften(pieces: readonly HyperPiece[], sources: readonly HyperSource[], fps: number): HyperPiece[] {
  const out: HyperPiece[] = [];
  for (const piece of pieces) {
    const last = out[out.length - 1];
    if (piece.layer === "main" && last?.layer === "main" && Math.abs(lightOf(piece) ** 2.2 - lightOf(last) ** 2.2) >= 0.1) {
      const frames = last.frames + piece.frames, source = sources[last.source], length = frames / fps;
      const speed = source.kind === "video" ? Math.min(last.speed, source.duration / length) : 1;
      out[out.length - 1] = { ...last, frames, speed, from: source.kind === "video" ? clamp(last.from, 0, Math.max(0, source.duration - length * speed)) : 0 };
    }
    else out.push(piece);
  }
  return out;
}

/* ----------------------------------------------- from plan to timeline ----------------------------------------------- */

export interface HyperTimeline {
  readonly timeline: Timeline;
  readonly textClips: TextClip[];
  /** Clips that still need their 3D scene put in the project. */
  readonly scenes?: readonly { readonly clipId: string; readonly scene: HyperScene }[];
}

/** Which shot of an auto-edit a clip belongs to. */
export const hyperShotOf = (item: { readonly metadata?: { readonly [key: string]: unknown } }): number | null =>
  typeof item.metadata?.hyperShot === "number" ? item.metadata.hyperShot : null;

const EASE: Keyframe["easing"] = "ease-out";

export function buildHyperTimeline(plan: HyperPlan, sources: readonly HyperSource[], musicId: string | null, options: Only<HyperOptions, "width" | "height" | "fps">, newId: (kind: string) => string = (kind) => `${kind}_${crypto.randomUUID()}`): HyperTimeline {
  const { fps, width, height } = options;
  const track = (type: Track["type"], name: string): Track => ({ id: newId("track"), type, name, role: "general", mode: "standard", clips: [], transitions: [], locked: false, hidden: false, muted: false, solo: false });
  const main = track("video", "Hyperjumper pictures"), person = track("video", "Hyperjumper person"), words = track("text", "Hyperjumper words"), sound = track("audio", "Hyperjumper music");
  const effect = (type: string, params: Record<string, unknown>): Effect => ({ id: newId("effect"), type, params: { ...params }, enabled: true });
  const key = (time: number, property: string, value: number, easing: Keyframe["easing"] = "linear"): Keyframe => ({ id: newId("key"), time, property, value, easing });

  /** The clip is looked at already: said here, the editor does not look at dozens of short clips again (clip-light-service.ts). */
  const looksOf = (piece: HyperPiece, mediaId: string, duration: number): Effect[] => {
    const fitOf = `${mediaId} ${piece.from.toFixed(2)} ${(piece.from + duration * piece.speed).toFixed(2)}`;
    return [
      ...(piece.lift ? [effect("exposure", { exposure: piece.lift.exposure, offset: piece.lift.offset, gamma: piece.lift.gamma })] : []),
      ...((piece.lift?.color ?? 1) < 1 ? [effect("saturation", { value: piece.lift!.color })] : []),
      ...piece.looks.map((look, i) => effect(look.type, { ...look.params, ...(isLightLed(look.type) && i === 0 && !piece.lift ? { clipLight: "" } : {}), ...(look.type === "look-match" && i === 0 && !piece.lift ? { clipLook: piece.clipLook ?? "" } : {}), ...(isLightLed(look.type) || look.type === "look-match" || look.params.onlyOn ? { fitOf } : {}) })),
    ];
  };
  const clipOf = (piece: HyperPiece, shot: HyperShot, on: Track): Clip => {
    const source = sources[piece.source], duration = piece.frames / fps, fit = Math.max(width / source.width, height / source.height);
    const wide = source.width * fit, tall = source.height * fit;
    /** Keeps the subject near the middle without showing past the edge of the picture. */
    const at = (zoom: number, slide = 0) => ({
      x: clamp(-(piece.focus.x - 0.5) * wide * zoom + slide * width, -(wide * zoom - width) / 2, (wide * zoom - width) / 2),
      y: clamp(-(piece.focus.y - 0.5) * tall * zoom, -(tall * zoom - height) / 2, (tall * zoom - height) / 2),
    });
    const [z0, z1] = piece.zoom, slides = piece.move === "slide", from = at(z0, slides ? -0.09 : 0), to = at(z1, slides ? 0.09 : 0);
    // A punch lands in about six frames; the others take the whole shot.
    const arrive = piece.move === "punch" ? Math.min(duration, 0.2) : duration, easing = piece.move === "punch" ? EASE : "linear";
    const moving = piece.move !== "still" && (z0 !== z1 || slides);
    return {
      id: newId("clip"), mediaId: source.mediaId, trackId: on.id, startTime: piece.start / fps, duration, inPoint: piece.from, outPoint: piece.from + duration * piece.speed,
      effects: looksOf(piece, source.mediaId, duration), audioEffects: [], volume: 0,
      transform: { position: from, scale: { x: z0, y: z0 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1, fitMode: "cover" },
      keyframes: moving ? [key(0, "scale.x", z0, easing), key(arrive, "scale.x", z1), key(0, "scale.y", z0, easing), key(arrive, "scale.y", z1), key(0, "position.x", from.x, easing), key(arrive, "position.x", to.x), key(0, "position.y", from.y, easing), key(arrive, "position.y", to.y)] : [],
      ...(piece.speed !== 1 ? { speed: piece.speed } : {}), metadata: { hyperShot: shot.index },
    };
  };

  const mainClips: Clip[] = [], personClips: Clip[] = [], transitions: Transition[] = [], textClips: TextClip[] = [], scenes: { clipId: string; scene: HyperScene }[] = [];
  for (const shot of plan.shots) {
    const before = mainClips[mainClips.length - 1], first = mainClips.length;
    for (const piece of shot.pieces) (piece.layer === "main" ? mainClips : personClips).push(clipOf(piece, shot, piece.layer === "main" ? main : person));
    if (shot.scene) {
      const id = newId("clip"), duration = shot.frames / fps;
      scenes.push({ clipId: id, scene: shot.scene });
      mainClips.push({ id, mediaId: "", trackId: main.id, startTime: shot.start / fps, duration, inPoint: 0, outPoint: duration, effects: [], audioEffects: [], volume: 0, keyframes: [], metadata: { hyperShot: shot.index },
        transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1 } });
    }
    if (shot.cut && before && mainClips[first]) transitions.push({ id: newId("transition"), clipAId: before.id, clipBId: mainClips[first].id, type: shot.cut.type, duration: shot.cut.frames / fps, params: { ...shot.cut.params } });
    if (shot.words) textClips.push(textOf(shot, words.id));
  }

  function textOf(shot: HyperShot, trackId: string): TextClip {
    const { text, look, start, frames } = shot.words!, duration = frames / fps;
    return { id: newId("text"), trackId, startTime: start / fps, duration, ...hyperTitle(look, text, { width, height, duration, seed: shot.index + 1 }), transform: DEFAULT_TEXT_TRANSFORM, keyframes: [], metadata: { hyperShot: shot.index } };
  }

  const EFFECTS: Record<HyperSound["sound"], () => Effect[]> = {
    plain: () => [],
    far: () => hyperSoundEffects("quiet").map((item) => effect(item.type, item.params)),
    blown: () => hyperSoundEffects("blown-out").map((item) => effect(item.type, item.params)),
  };
  const soundClips = musicId ? plan.sounds.map((piece): Clip => ({
    id: newId("clip"), mediaId: musicId, trackId: sound.id, startTime: piece.start, duration: piece.duration, inPoint: piece.from, outPoint: piece.from + piece.duration * piece.speed,
    effects: [], audioEffects: EFFECTS[piece.sound](), volume: piece.sound === "far" ? 0.6 : 1, keyframes: [],
    transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1 },
    ...(piece.speed !== 1 ? { speed: piece.speed, pitchCorrection: false } : {}), audioType: "music",
    fade: { fadeIn: 0.004, fadeOut: piece === plan.sounds[plan.sounds.length - 1] ? 0.25 : 0.004 },
  })) : [];

  const tracks = [
    ...(textClips.length ? [words] : []),
    ...(personClips.length ? [{ ...person, clips: personClips }] : []),
    { ...main, clips: mainClips, transitions },
    ...(soundClips.length ? [{ ...sound, clips: soundClips }] : []),
  ];
  return { timeline: { tracks, subtitles: [], duration: plan.frames / fps, markers: [] }, textClips, ...(scenes.length ? { scenes } : {}) };
}

/**
 * A new version of an edit that leaves some shots alone. Both must have the same shot timing. Tracks the person added, and
 * their changes to the kept shots, stay.
 */
export function mergeHyperTimeline(current: HyperTimeline, next: HyperTimeline, keep: ReadonlySet<number>): HyperTimeline {
  const kept = (item: { readonly metadata?: { readonly [key: string]: unknown } }) => { const shot = hyperShotOf(item); return shot === null || keep.has(shot); };
  const named = new Map(next.timeline.tracks.map((track) => [track.name, track]));
  const joined = (mine: Track, theirs: Track | undefined): Track => {
    if (!theirs || mine.type === "audio") return mine;
    const clips = [...mine.clips.filter(kept), ...theirs.clips.filter((clip) => !kept(clip)).map((clip) => ({ ...clip, trackId: mine.id }))].sort((a, b) => a.startTime - b.startTime);
    const place = new Map(clips.map((clip, i) => [clip.id, i]));
    const transitions = [...mine.transitions, ...theirs.transitions].flatMap((cut): Transition[] => {
      const at = place.get(cut.clipBId ?? "");
      if (at === undefined || at === 0) return [];
      const a = clips[at - 1], b = clips[at], duration = Math.min(cut.duration, a.duration * 2, b.duration * 2);
      return Math.abs(a.startTime + a.duration - b.startTime) < 1e-3 && duration > 0.05 ? [{ ...cut, clipAId: a.id, duration }] : [];
    });
    return { ...mine, clips, transitions };
  };
  const own = new Set(current.timeline.tracks.map((track) => track.name));
  const added = next.timeline.tracks.filter((track) => !own.has(track.name)).map((track) => ({ ...track, clips: track.clips.filter((clip) => !kept(clip)) }));
  const tracks = [...added.filter((track) => track.type !== "audio"), ...current.timeline.tracks.map((track) => joined(track, named.get(track.name)))];
  const wordsTrack = tracks.find((track) => track.type === "text" && named.has(track.name));
  const textClips = [...current.textClips.filter(kept), ...next.textClips.filter((clip) => !kept(clip)).map((clip) => ({ ...clip, trackId: wordsTrack?.id ?? clip.trackId }))];
  const placed = new Set(tracks.flatMap((track) => track.clips.map((clip) => clip.id))), scenes = next.scenes?.filter(({ clipId }) => placed.has(clipId)) ?? [];
  return { timeline: { ...current.timeline, tracks }, textClips, ...(scenes.length ? { scenes } : {}) };
}

/* -------------------------------------------------- the sound presets -------------------------------------------------- */

export const HYPER_SOUND_PRESETS = [
  { id: "sped-up", label: "Sped Up", description: "Faster, with the pitch rising", speed: 1.25 },
  { id: "slowed", label: "Slowed", description: "Slower and lower, in a big room", speed: 0.88 },
  { id: "blown-out", label: "Blown Out", description: "Heavy bass pushed hard into the limit", speed: 1 },
  { id: "quiet", label: "Far Away", description: "Low and muffled, for just before a drop", speed: 1 },
] as const;
export type HyperSoundPresetId = (typeof HYPER_SOUND_PRESETS)[number]["id"];

export function hyperSoundEffects(id: HyperSoundPresetId): { type: string; params: Record<string, unknown> }[] {
  switch (id) {
    case "sped-up": return [];
    case "slowed": return [{ type: "reverb", params: { roomSize: 0.75, damping: 0.45, wetLevel: 0.32, dryLevel: 0.8, preDelay: 20 } }];
    case "blown-out": return [
      { type: "eq", params: { bands: [{ type: "lowshelf", frequency: 110, gain: 9, q: 0.7 }, { type: "peaking", frequency: 2800, gain: 3, q: 0.9 }] } },
      { type: "gain", params: { value: 1.9 } },
      { type: "brickwallLimiter", params: { ceiling: -0.5, release: 0.05 } },
    ];
    case "quiet": return [{ type: "lowPass", params: { frequency: 620, slope: 24 } }];
  }
}
