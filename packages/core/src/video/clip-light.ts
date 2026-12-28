/**
 * "Fit to the clip's light": effects that read the light and dark of a picture need both. A night clip would turn all
 * black in them, a foggy one all gray, a very bright one all white. How light a clip is gets measured once, on a few
 * of its frames, and is stored with the effect as `clipLight`. Measuring every frame anew would make the picture pump
 * and would undo a fade to black.
 */
import type { ResolvedProParams } from "./pro-effects";

/** The darkest, middle and brightest light of a clip, 0 to 1. */
export interface ClipLight { readonly low: number; readonly mid: number; readonly high: number }

/** These draw the picture anew from its light: they work on the evened-out picture. */
const REDRAWS: ReadonlySet<string> = new Set(["hyper-melt", "hyper-burn", "hyper-one-color", "hyper-light-burst", "hyper-relief", "hyper-band", "hyper-fractal", "hyper-projector",
  "hyper-invert", "hyper-outline", "look-drawn", "look-view", "look-heat"]);
/** These add light to the picture: they look for it in the evened-out picture, and a dark clip stays as dark as it was. */
const ADDS: ReadonlySet<string> = new Set(["hyper-rays", "hyper-holy-glow", "hyper-word-glow", "look-glints", "look-glow"]);
export const LIGHT_LED: readonly string[] = [...REDRAWS, ...ADDS];
export const isLightLed = (type: string): boolean => REDRAWS.has(type) || ADDS.has(type);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const lightToText = (light: ClipLight): string => [light.low, light.mid, light.high].map((v) => clamp(v, 0, 1).toFixed(2)).join(" ");
export function lightFromText(text: unknown): ClipLight | null {
  if (typeof text !== "string") return null;
  const [low, mid, high, ...more] = text.split(" ").map(Number);
  return more.length === 0 && [low, mid, high].every((v) => v >= 0 && v <= 1) && low <= mid && mid <= high ? { low, mid, high } : null;
}

export interface LightFit { readonly low: number; readonly gain: number; readonly gamma: number }
/** What brings a clip to a usable spread of light. Null for a clip that has one: most effects were made on those. */
export function fitFor(light: ClipLight): LightFit | null {
  // An all black or all white picture has nothing in it to bring out.
  if (light.high < 0.03 || light.low > 0.98) return null;
  const low = light.low * smooth(0.06, 0.2, light.low), high = light.high + (1 - light.high) * smooth(0.7, 0.9, light.high);
  // Never more than eight times: beyond that there is only noise to be found.
  const gain = 1 / Math.max(0.125, high - low), mid = clamp((light.mid - low) * gain, 0.02, 0.98);
  const gamma = clamp(Math.log(clamp(mid, 0.25, 0.65)) / Math.log(mid), 0.5, 2.2);
  return low < 0.03 && gain < 1.05 && Math.abs(gamma - 1) < 0.08 ? null : { low, gain, gamma };
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/**
 * The same for a whole clip, as settings of the Exposure effect: Auto-Edit makes dark, foggy and washed-out footage
 * watchable with it. Gentler, because here the grain of a night shot would show.
 */
export function liftFor(light: ClipLight): { exposure: number; offset: number; gamma: number } | null {
  const fit = fitFor(light);
  if (!fit) return null;
  const low = toLinear(fit.low), high = toLinear(fit.low + 1 / fit.gain), gain = Math.min(12, 1 / Math.max(1e-3, high - low), 0.5 / Math.max(1e-3, low));
  const mid = clamp((toLinear(light.mid) - low) * gain, 1e-3, 0.98), gamma = clamp(Math.log(mid) / Math.log(clamp(mid, 0.1, 0.45)), 0.5, 1.6);
  const round = (v: number, step: number) => Math.round(v / step) * step;
  return { exposure: Number(round(Math.log2(gain), 0.05).toFixed(2)), offset: Number(clamp(round(-low * gain, 0.01), -0.5, 0.5).toFixed(2)), gamma: Number(round(gamma, 0.01).toFixed(2)) };
}

/**
 * How much of its color a clip keeps after `liftFor`, 1 being all of it. A dark clip holds few steps of color, and
 * making it brighter pulls them far apart: faces turn orange. `lifted` is a small RGBA picture after the lift.
 */
export function calmFor(lifted: Uint8ClampedArray): number {
  const strong: number[] = [];
  for (let i = 0; i < lifted.length; i += 4) {
    const top = Math.max(lifted[i], lifted[i + 1], lifted[i + 2]);
    if (lifted[i + 3] > 127 && top > 40) strong.push(1 - Math.min(lifted[i], lifted[i + 1], lifted[i + 2]) / top);
  }
  if (strong.length < 20) return 1;
  const most = strong.sort((a, b) => a - b)[Math.floor(strong.length * 0.92)];
  return Math.round(clamp(0.5 / Math.max(0.01, most), 0.4, 1) * 20) / 20;
}

/** The numbers both versions of an effect need. An effect at half strength only goes half the way. */
export function lightUniforms(type: string, p: ResolvedProParams, amount: number): Record<string, number> {
  if (!isLightLed(type)) return {};
  const light = p.fit === false ? null : lightFromText(p.clipLight), fit = light && fitFor(light);
  return { fitLow: fit?.low ?? 0, fitGain: fit?.gain ?? 1, fitGamma: fit?.gamma ?? 1, fitMix: fit ? (ADDS.has(type) ? 1 : amount) : 0, fitAdds: ADDS.has(type) ? 1 : 0 };
}

/** One color, evened out. */
export const evened = (v: number, u: Record<string, number>): number =>
  v + (clamp((v - u.fitLow) * u.fitGain, 0, 1) ** u.fitGamma - v) * u.fitMix;
/** The finished color. Light found in a dark picture is laid over that picture as it was. */
export const onItsOwnLight = (out: number, own: number, even: number, u: Record<string, number>): number =>
  u.fitAdds > 0.5 && u.fitMix > 0 ? out + Math.min(own, even) - even : out;

export const LIGHT_GLSL = `
vec3 evened(vec3 c) { return mix(c, pow(clamp((c - u_fitLow) * u_fitGain, 0.0, 1.0), vec3(u_fitGamma)), u_fitMix); }
vec3 onItsOwnLight(vec3 o, vec3 own, vec3 even) { return u_fitAdds > 0.5 && u_fitMix > 0.0 ? o + min(own, even) - even : o; }
`;

/** Reads the light of a clip from small RGBA pictures of it. See-through points do not count. */
export function measureLight(pictures: readonly Uint8ClampedArray[]): ClipLight | null {
  const steps = new Uint32Array(256);
  let all = 0;
  for (const data of pictures) for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    steps[Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])]++;
    all++;
  }
  if (all === 0) return null;
  const at = (share: number) => { let sum = 0; for (let v = 0; v < 256; v++) { sum += steps[v]; if (sum > share * all) return v / 255; } return 1; };
  return { low: at(0.01), mid: at(0.5), high: at(0.99) };
}
