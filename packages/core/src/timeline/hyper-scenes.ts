/** Which 3D scene a shot of a Hyperjumper Auto-Edit becomes, from what there is to show and to say. */
import type { StagePresetId } from "../motion/motion-stage";
import type { HyperSource } from "./hyper-auto-edit";

export interface HyperScene {
  readonly preset: StagePresetId;
  readonly seed: number;
  /** Sources whose cut-out stands in the scene, and sources shown whole. */
  readonly cast: readonly number[];
  readonly pictures: readonly number[];
  /** Empty when the scene says nothing. */
  readonly words: string;
  readonly color?: string;
  readonly camera?: string;
  readonly every?: number;
  readonly opening?: boolean;
  /** When it happens, 0 to 1 through the scene. */
  readonly moment?: number;
  /** Hits of the song, in seconds from the start of the scene. */
  readonly beats: readonly number[];
}

/** Words longer than this are too small to read inside a scene. */
export const SCENE_WORDS = 16;
const TITLES: readonly (readonly [StagePresetId, number])[] = [["disco-title", 1.3], ["mirror-stage", 1.5], ["bent-words", 1], ["letter-flight", 1]];

/** Every scene the material is good enough for, and how often it should come up. */
function open(cast: number, pictures: number, words: string, softer: boolean): [StagePresetId, number][] {
  const said = words.length > 0 && words.length <= SCENE_WORDS, list: [StagePresetId, number][] = [];
  if (said) {
    // The words come first: a scene that cannot show them would drop them.
    for (const [preset, weight] of TITLES) if (!(softer && preset === "mirror-stage") && !(preset === "letter-flight" && !pictures)) list.push([preset, weight]);
    return list;
  }
  if (cast && pictures >= 2 && !softer) list.push(["projector-stage", 3]);
  if (cast && pictures) list.push(["deep-collage", 1.6]);
  if (cast && pictures >= 4) list.push(["memory-carousel", 1.4]);
  if (cast && !softer) list.push(["giant-and-watcher", 1.1]);
  if (cast) list.push(["light-tunnel", 0.6]);
  if (pictures >= 2) list.push(["reality-accordion", 1]);
  if (pictures >= 3) list.push(["impossible-room", 1.1], ["gravity-collapse", 0.8]);
  if (pictures) list.push(["frame-anatomy", 0.8]);
  return list;
}

const figures = (sources: readonly HyperSource[]) => sources.flatMap((source, i) => (source.figure && source.moments.length ? [i] : []));
const tallness = ({ figure }: HyperSource) => (figure ? figure.height / figure.width : 0);
/** Photos before videos, which start from their beginning inside a scene, and then the best ones. */
const best = (source: HyperSource) => Math.max(0, ...source.moments.map((moment) => moment.score)) + (source.kind === "image" ? 1 : 0);
const wholes = (sources: readonly HyperSource[]) => sources.flatMap((source, i) => (source.moments.length && source.figure?.mediaId !== source.mediaId ? [i] : [])).sort((a, b) => best(sources[b]) - best(sources[a]) || a - b).slice(0, 8);

export const canMakeScene = (sources: readonly HyperSource[], words = "", softer = false): boolean => open(figures(sources).length, wholes(sources).length, words, softer).length > 0;

export function chooseScene(sources: readonly HyperSource[], words: string, softer: boolean, beats: readonly number[], used: readonly StagePresetId[], color: string, random: () => number): HyperScene | null {
  const cast = figures(sources), pictures = wholes(sources), all = open(cast.length, pictures.length, words, softer);
  const fresh = all.filter(([preset]) => !used.includes(preset)), list = fresh.length ? fresh : all;
  if (!list.length) return null;
  let roll = random() * list.reduce((sum, item) => sum + item[1], 0);
  const preset = (list.find((item) => (roll -= item[1]) <= 0) ?? list[0])[0];
  const from = <T>(items: readonly T[], turn: number): T[] => { const at = items.length ? Math.floor(turn * items.length) : 0; return [...items.slice(at), ...items.slice(0, at)]; };
  const chosen = from(cast, random()).slice(0, preset === "projector-stage" || preset === "deep-collage" ? 3 : preset === "giant-and-watcher" ? 2 : 1);
  // Someone seen from head to toe stands in front of a giant better than a head and shoulders.
  if (preset === "giant-and-watcher") chosen.sort((a, b) => tallness(sources[b]) - tallness(sources[a]));
  // A person's own photo does not hang behind them when there are others.
  const others = pictures.filter((i) => !chosen.includes(i)), shown = from(others.length >= 2 || (others.length && preset !== "projector-stage") ? others : pictures, random());
  const camera = random(), dye = random();
  return {
    preset, seed: 1 + Math.floor(random() * 999_983), cast: chosen, pictures: shown, words: words.length <= SCENE_WORDS ? words : "", beats,
    ...(preset === "projector-stage" ? { every: softer ? 12 : 2 + Math.floor(random() * 2), opening: random() < 0.3 } : {}),
    // Everything is gone after the fall, so it comes as the way out of the shot.
    ...(preset === "gravity-collapse" ? { moment: 0.72 } : {}),
    ...((preset === "light-tunnel" || preset === "giant-and-watcher") && dye < 0.6 ? { color } : {}),
    ...(["projector-stage", "disco-title", "mirror-stage", "deep-collage"].includes(preset) && camera < 0.55 ? { camera: camera < 0.18 ? "crash-in" : camera < 0.36 ? "low-arc" : beats.length > 1 && !softer && preset !== "deep-collage" ? "beat-tilt" : "wide-tilt" } : {}),
  };
}

/** Moments a scene goes bright and dark again, in seconds, for counting flashes. */
export function sceneFlashes(scene: HyperScene, seconds: number, fps: number): number[] {
  if (scene.preset === "mirror-stage") return scene.beats.length ? [...scene.beats] : Array.from({ length: Math.ceil(seconds * 2) }, (_, i) => i / 2);
  // Thrown pictures change that quickly; about every second change is a clear step in light.
  if (scene.preset === "projector-stage") { const step = ((scene.every ?? 2) * 2) / fps; return Array.from({ length: Math.ceil(seconds / step) }, (_, i) => i * step); }
  return [];
}
