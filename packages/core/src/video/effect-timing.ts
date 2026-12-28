/**
 * When an effect starts and how it moves. Any effect can start with its clip, on every beat, on every bar or at every
 * marker, last for a while, and hit, fade in or play the movement made for it. The settings sit among the effect's own,
 * and an effect without them is untouched. Everything here is worked out from the time alone, so the preview and the
 * export show the same frame.
 */
import { clamp, mix } from "./hyper-parts";

/** Moments on the timeline, in seconds, in order. */
export interface EffectCues { readonly beats: readonly number[]; readonly bars: readonly number[]; readonly markers: readonly number[] }
export const NO_CUES: EffectCues = { beats: [], bars: [], markers: [] };

export interface CueTimeline {
  readonly markers?: readonly { readonly time: number }[];
  readonly beatMarkers?: readonly { readonly time: number; readonly isDownbeat: boolean }[];
}
const inOrder = (times: readonly number[]) => [...times].sort((a, b) => a - b);
export function effectCues(timeline: CueTimeline | undefined): EffectCues {
  const beats = timeline?.beatMarkers ?? [];
  return { beats: inOrder(beats.map((beat) => beat.time)), bars: inOrder(beats.filter((beat) => beat.isDownbeat).map((beat) => beat.time)), markers: inOrder((timeline?.markers ?? []).map((marker) => marker.time)) };
}

export const EFFECT_STARTS = ["clip", "beat", "bar", "marker"] as const;
export type EffectStart = (typeof EFFECT_STARTS)[number];
export const EFFECT_MOVES = ["none", "hit", "in", "own"] as const;
export type EffectMove = (typeof EFFECT_MOVES)[number];
/** The names these settings have among an effect's own. */
export const TIMING_KEYS = ["startOn", "startOffset", "playFor", "move", "moveTime", "softFlash"] as const;

type Params = Readonly<Record<string, unknown>>;
type Timed = { readonly type: string; readonly enabled?: boolean; readonly params: Record<string, unknown> };
const number = (value: unknown, or: number) => (typeof value === "number" && Number.isFinite(value) ? value : or);
export const effectStart = (params: Params): EffectStart => ((EFFECT_STARTS as readonly unknown[]).includes(params.startOn) ? (params.startOn as EffectStart) : "clip");
export const effectMove = (params: Params): EffectMove => ((EFFECT_MOVES as readonly unknown[]).includes(params.move) ? (params.move as EffectMove) : "none");
/** Whether this effect has a time of its own, so that it must be worked out again for every frame. */
export const hasEffectTiming = ({ params }: { readonly params?: Params }): boolean =>
  !!params && (effectStart(params) !== "clip" || number(params.startOffset, 0) !== 0 || number(params.playFor, 0) > 0 || effectMove(params) !== "none" || params.softFlash === true);
/** Whether a change of the beats or the markers changes this effect. */
export const followsCues = ({ params }: { readonly params?: Params }): boolean => !!params && effectStart(params) !== "clip";

type Ease = "hold" | "in" | "out" | "smooth";
/** [seconds, how it gets there, values]. A value is a share of the setting, unless its name begins with "+": then it is added to it. */
type Key = readonly [time: number, ease: Ease, values: Readonly<Record<string, number>>];
interface Movement {
  readonly label: string;
  /** Settings that would leave nothing to see are at least this. */
  readonly least?: Readonly<Record<string, number>>;
  readonly keys: readonly Key[];
}
/** The movement made for each effect. After its last key it stays as it is. */
export const EFFECT_MOVEMENTS: Readonly<Record<string, Movement>> = {
  "hyper-detail-light": { label: "Cathedral Hit", keys: [
    [0, "hold", { amount: 0, "+power": -2.5, glow: 0 }], [0.1, "out", { amount: 1, "+power": -1, glow: 0.4 }], [0.167, "in", { amount: 1, "+power": 2.3, "+rescue": 20, "+guard": 18, glow: 2 }],
    [0.233, "out", { amount: 1, "+power": 0.7, "+rescue": 13, "+guard": 14, glow: 1.4 }], [0.4, "in", { amount: 1, "+power": 1.5, "+rescue": 18, "+guard": 16, glow: 1.6 }], [0.7, "out", { amount: 1, "+power": 0, "+rescue": 0, "+guard": 0, glow: 1 }],
    [1.1, "smooth", { amount: 0.85, "+power": -1, glow: 0.45 }], [1.85, "hold", { amount: 0.85, "+power": -1, glow: 0.45 }], [2, "smooth", { amount: 0, "+power": -1.5, glow: 0 }]] },
  "hyper-plaster": { label: "The Wall Wakes", keys: [
    [0, "hold", { amount: 0, rough: 0.55, catch: 0.4, shadows: 0.3, warp: 0 }], [0.15, "in", { amount: 0.45, rough: 0.7, catch: 0.7, shadows: 0.55, warp: 0.4 }], [0.35, "out", { amount: 1, rough: 1.15, catch: 1.23, shadows: 1.3, warp: 1.4 }],
    [0.6, "smooth", { amount: 1, rough: 1.3, catch: 1.5, shadows: 1.45, warp: 1.8 }], [0.9, "out", { amount: 1, rough: 1, catch: 1, shadows: 1, warp: 1 }]] },
  "hyper-projector": { label: "Breakdown", least: { unstable: 75 }, keys: [
    [0, "hold", { unstable: 0 }], [0.1, "smooth", { unstable: 0.5 }], [0.25, "in", { unstable: 1.3, "+missed": 10 }], [0.5, "hold", { unstable: 1.3, "+missed": 10 }], [0.55, "hold", { unstable: 1.34, "+missed": 100, "+blackout": 30 }],
    [0.65, "hold", { unstable: 1, "+missed": -50 }], [0.95, "smooth", { unstable: 0.6, "+missed": -50 }], [1.7, "smooth", { unstable: 0 }]] },
  "hyper-outline": { label: "Burst and scatter", keys: [
    [0, "hold", { lines: 0.09, power: 0.6 }], [0.1, "out", { lines: 0.67, power: 0.9 }], [0.25, "in", { lines: 1.5, power: 1.4 }], [0.45, "in", { lines: 2.5, power: 1.8, travel: 1 }], [0.7, "out", { lines: 1, power: 1 }], [1, "smooth", { amount: 1, lines: 0.25, power: 0.8 }], [1.4, "in", { amount: 0, lines: 0.09 }]] },
  "hyper-gem": { label: "Through the gem", keys: [
    [0, "hold", { size: 0.02, "+turn": -145 }], [0.15, "out", { size: 0.78, "+turn": -100 }], [0.35, "out", { size: 1.22, "+turn": -45 }], [0.65, "smooth", { size: 1, "+turn": 0 }], [1.2, "smooth", { amount: 1, size: 1, "+turn": 20 }], [1.36, "in", { amount: 1, size: 6, "+turn": 60 }], [1.44, "in", { amount: 0, size: 14, "+turn": 80 }]] },
};
export const movementSeconds = (type: string): number => { const keys = EFFECT_MOVEMENTS[type]?.keys; return keys ? keys[keys.length - 1][0] : 0.6; };

const EASE: Readonly<Record<Ease, (t: number) => number>> = { hold: (t) => (t < 1 ? 0 : 1), in: (t) => t * t * t, out: (t) => 1 - (1 - t) ** 3, smooth: (t) => t * t * (3 - 2 * t) };
/** The changes a movement makes at `time`; a value a key leaves out is the setting itself. */
function movementAt({ keys }: Movement, time: number): Record<string, number> {
  let next = keys.findIndex(([at]) => at > time);
  if (next < 0) next = keys.length;
  const [from, , a] = keys[Math.max(0, next - 1)], [to, ease, b] = keys[Math.min(keys.length - 1, next)], t = to > from ? EASE[ease](clamp((time - from) / (to - from), 0, 1)) : 1;
  return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((key) => { const rest = key[0] === "+" ? 0 : 1; return [key, mix(a[key] ?? rest, b[key] ?? rest, t)]; }));
}

/** What a softer edit makes of an effect that flashes: smaller and slower jumps of brightness. Other effects stay as they are. */
export function softened(type: string, params: Record<string, unknown>): Record<string, unknown> {
  const of = (key: string, or: number) => number(params[key], or), most = (key: string, or: number, limit: number) => ({ [key]: Math.min(of(key, or), limit) });
  switch (type) {
    case "hyper-quick": return { ...params, softer: true };
    case "hyper-flicker": return { ...params, rate: Math.min(of("rate", 15), 3), dark: Math.max(of("dark", 15), 70), bright: Math.min(of("bright", 190), 125) };
    case "hyper-projector": return { ...params, flicker: of("flicker", 35) * 0.3, ...most("rate", 6, 3), ...most("shutter", 12, 3), ...most("blackout", 65, 30), ...most("vary", 1.2, 0.35) };
    case "hyper-detail-light": return { ...params, vary: of("vary", 0) * 0.25, ...most("rate", 8, 3), ...most("power", 1.5, 2), ...most("glow", 65, 60) };
    case "hyper-invert": return { ...params, ...most("amount", 100, 35) };
    case "hyper-light-burst": return { ...params, ...most("amount", 100, 45) };
    case "hyper-outline": return { ...params, ...most("power", 180, 120), life: Math.max(of("life", 0.22), 0.45) };
    case "strobe-light": return { ...params, opacity: of("opacity", 0) * 0.35, period: Math.max(of("period", 0.5), 0.34) };
    default: return params;
  }
}

const EPS = 1e-4;
/** The last start at or before `at`, or null before the first one. Starts before the clip do not count. */
function startBefore(times: readonly number[], offset: number, clipStart: number, at: number): number | null {
  let found: number | null = null;
  for (const time of times) {
    if (time + offset > at + EPS) break;
    if (time >= clipStart - EPS) found = time + offset;
  }
  return found;
}

/**
 * The effects as they are at one moment: those that have not started or are over are gone, moving settings have their
 * value, and `time` holds the seconds since the start instead of since the clip's. The same list comes back when no
 * effect has timing. `localTime` is seconds since the clip's start.
 */
export function withEffectTiming<T extends Timed>(effects: readonly T[], clipStart: number, localTime: number, cues: () => EffectCues): readonly T[] {
  if (!effects.some(hasEffectTiming)) return effects;
  return effects.flatMap((effect): T[] => {
    if (!hasEffectTiming(effect)) return [effect];
    const p = effect.params, on = effectStart(p), offset = number(p.startOffset, 0), last = number(p.playFor, 0);
    let since = localTime - offset;
    if (on !== "clip") {
      const all = cues(), start = startBefore(on === "beat" ? all.beats : on === "bar" ? all.bars : all.markers, offset, clipStart, clipStart + localTime);
      if (start === null) return [];
      since = clipStart + localTime - start;
    }
    if (since < -EPS || (last > 0 && since >= last - EPS)) return [];
    since = Math.max(0, since);
    // The caller adds the clip's own time, so what is left here is the difference.
    let params: Record<string, unknown> = { ...p, time: number(p.time, 0) + since - Math.max(0, localTime) };
    const move = effectMove(p), made = EFFECT_MOVEMENTS[effect.type], own = movementSeconds(effect.type), long = Math.max(0.05, number(p.moveTime, move === "own" ? own : 0.6));
    if (move === "own" && made) {
      for (const [key, least] of Object.entries(made.least ?? {})) params[key] = Math.max(least, number(params[key], 0));
      for (const [key, value] of Object.entries(movementAt(made, (since / long) * own))) {
        if (key[0] === "+") params[key.slice(1)] = number(params[key.slice(1)], 0) + value;
        else if (typeof params[key] === "number") params[key] = (params[key] as number) * value;
      }
      params.lines = typeof params.lines === "number" ? Math.max(1, params.lines) : params.lines;
    } else if (move === "hit" || move === "in") {
      const t = clamp(since / long, 0, 1), k = move === "hit" ? (1 - t) * (1 - t) : EASE.smooth(t);
      if (k <= 0.002) return [];
      if (typeof params.amount === "number") params.amount = params.amount * k;
    }
    if (p.softFlash === true) params = softened(effect.type, params);
    return [{ ...effect, params }];
  });
}
