/**
 * Fits effects to the clip they are on, whatever the clip is. When an effect that needs it arrives (by hand, from a
 * preset, by Auto-Edit or an agent), a few frames of its clip are looked at once:
 *
 *  - how dark and light the clip is, for effects led by light (`clipLight`, see core/video/clip-light.ts);
 *  - its light, colors and texture in full, for "Match a Look" (`clipLook`, see core/video/look-match.ts);
 *  - whether there is anybody in it, for effects that belong on a person (`nobody`, see core/video/effect-scope.ts);
 *  - where the person is, for a new effect with a center that nobody has set yet.
 *
 * What was found is kept in the effect's settings, so preview, export and a reopened project all draw the same. It is
 * not an undo step: undoing the effect takes it away, and redoing it finds the same again.
 */
import { getPersonSegmentationEngine, isLightLed, lightToText, lookToText, measureLight, needsPerson, PRO_EFFECT_DEFAULTS, type Clip, type Effect, type LookNumbers, type LookPicture, type MediaItem, type Project, readLook } from "@openreel/core";
import { useEngineStore } from "../stores/engine-store";
import { useProjectStore } from "../stores/project-store";
import { readPerson } from "./hyper-edit/read-person";

/** Effects whose center belongs on the face. */
const CENTERED: ReadonlySet<string> = new Set(["hyper-lens", "hyper-light-burst", "hyper-stretch", "hyper-rays", "hyper-holy-glow", "hyper-pull"]);
const EDGE = 128;
export const LOOK_EDGE = 480;

export interface ClipLook { readonly light: string | null; readonly look?: string | null; readonly person: { readonly x: number; readonly y: number } | null }
export type LookAtClip = (item: MediaItem, from: number, to: number, people: boolean, whole?: boolean) => Promise<ClipLook | null>;
type Params = Effect["params"] & Record<string, unknown>;

/** Which part of which file was looked at. A shorter piece of it needs no new look, so a cut never changes the picture. */
const partOf = (clip: Clip): string => `${clip.mediaId} ${clip.inPoint.toFixed(2)} ${Math.max(clip.inPoint, clip.outPoint).toFixed(2)}`;
function covers(seen: unknown, clip: Clip): boolean {
  if (typeof seen !== "string") return false;
  const at = seen.split(" "), to = Number(at.pop()), from = Number(at.pop());
  return at.join(" ") === clip.mediaId && from <= clip.inPoint + 0.02 && to >= clip.outPoint - 0.02;
}

/** The first effect that is on reads the clip as it is; behind another effect the picture has changed already. */
const readsClip = (clip: Clip, effect: Effect): boolean => clip.effects.find((one) => one.enabled)?.id === effect.id;
const wantsLight = (effect: Effect) => isLightLed(effect.type) || effect.type === "hyper-quick";
const wantsPerson = (effect: Effect) => needsPerson({ type: effect.type, params: effect.params as Params });
const wantsLook = (effect: Effect) => effect.type === "look-match";
const wants = (effect: Effect, centering: ReadonlySet<string>) => wantsLight(effect) || wantsLook(effect) || wantsPerson(effect) || centering.has(effect.id);

type Known = ReadonlyMap<string, ReadonlySet<string>>;
/** Which effects every clip has. A copy, because some edits change the project object they were given. */
export const effectsNow = (project: Project): Known => new Map(project.timeline.tracks.flatMap((track) => track.clips).map((clip) => [clip.id, new Set(clip.effects.map((effect) => effect.id))]));
/** Effects just put on a clip that was there already, with their center where it is for everybody. */
export function newlyCentered(known: Known, project: Project): string[] {
  return project.timeline.tracks.flatMap((track) => track.clips).flatMap((clip) => {
    const had = known.get(clip.id);
    return had ? clip.effects.filter((effect) => !had.has(effect.id) && atUsualCenter(effect)).map((effect) => effect.id) : [];
  });
}
function atUsualCenter(effect: Effect): boolean {
  if (!CENTERED.has(effect.type)) return false;
  const usual = PRO_EFFECT_DEFAULTS[effect.type as keyof typeof PRO_EFFECT_DEFAULTS] as Params, own = effect.params as Params;
  return own.fit !== false && (["centerX", "centerY"] as const).every((key) => own[key] === undefined || own[key] === usual[key]);
}

export type Fitted = ReadonlyMap<string, ReadonlyMap<string, Params>>;

/** The settings that are missing or out of date, for every clip on the timeline. */
export async function fitClips(project: Project, look: LookAtClip, centering: ReadonlySet<string> = new Set()): Promise<Fitted> {
  const out = new Map<string, Map<string, Params>>(), items = new Map(project.mediaLibrary.items.map((item) => [item.id, item]));
  for (const track of project.timeline.tracks) for (const clip of track.clips) {
    const item = items.get(clip.mediaId);
    if (!item || item.type === "audio") continue;
    const stale = clip.effects.filter((effect) => {
      if (!effect.enabled || !wants(effect, centering)) return false;
      const params = effect.params as Params;
      // Moved in front of or behind another effect: then its light has to come or go.
      return !covers(params.fitOf, clip) || centering.has(effect.id) || (typeof params.clipLight === "string") !== (wantsLight(effect) && readsClip(clip, effect)) || (typeof params.clipLook === "string") !== (wantsLook(effect) && readsClip(clip, effect));
    });
    if (!stale.length) continue;
    const seen = await look(item, clip.inPoint, clip.outPoint, stale.some((effect) => wantsPerson(effect) || centering.has(effect.id)), stale.some((effect) => wantsLook(effect) && readsClip(clip, effect)));
    if (!seen) continue;
    out.set(clip.id, new Map(stale.map((effect) => {
      const { clipLight: _light, clipLook: _look, nobody: _nobody, ...params } = effect.params as Params;
      void _light; void _look; void _nobody;
      return [effect.id, {
        ...params, fitOf: partOf(clip),
        // An empty text says that it was looked at and there is nothing to fit.
        ...(wantsLight(effect) && readsClip(clip, effect) ? { clipLight: seen.light ?? "" } : {}),
        ...(wantsLook(effect) && readsClip(clip, effect) ? { clipLook: seen.look ?? "" } : {}),
        ...(wantsPerson(effect) && !seen.person ? { nobody: true } : {}),
        ...(centering.has(effect.id) && atUsualCenter(effect) && seen.person ? { centerX: Math.round(seen.person.x * 200) / 2, centerY: Math.round(seen.person.y * 200) / 2 } : {}),
      } as Params];
    })));
  }
  return out;
}

export function withFitted(project: Project, fitted: Fitted): Project {
  if (!fitted.size) return project;
  const fit = (clip: Clip): Clip => {
    const found = fitted.get(clip.id);
    return found ? { ...clip, effects: clip.effects.map((effect) => (found.has(effect.id) ? { ...effect, params: found.get(effect.id) as Effect["params"] } : effect)) } : clip;
  };
  return { ...project, timeline: { ...project.timeline, tracks: project.timeline.tracks.map((track) => (track.clips.some((clip) => fitted.has(clip.id)) ? { ...track, clips: track.clips.map(fit) } : track)) } };
}

/* -------------------------------------------------- in the editor -------------------------------------------------- */

const looks = new Map<string, Promise<ClipLook | null>>();
let clock = 0;

/** A picture as points, `edge` at its longest side at most. */
export const pointsOf = (picture: ImageBitmap | OffscreenCanvas | HTMLCanvasElement, edge: number): LookPicture => {
  const scale = Math.min(1, edge / Math.max(picture.width, picture.height)), width = Math.max(1, Math.round(picture.width * scale)), height = Math.max(1, Math.round(picture.height * scale));
  const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture, 0, 0, width, height);
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
};

/** The look of a picture or video of the project, from up to nine moments of it. */
export async function learnLook(item: MediaItem): Promise<LookNumbers | null> {
  const engine = useEngineStore.getState().videoEngine;
  if (!engine || !item.blob) return null;
  const long = Math.max(0, item.metadata.duration - 0.05), pictures: LookPicture[] = [];
  for (const share of item.type === "image" ? [0] : [0.06, 0.17, 0.28, 0.39, 0.5, 0.61, 0.72, 0.83, 0.94]) {
    const picture = await engine.decodeFrame(item, long * share);
    if (!picture) continue;
    pictures.push(pointsOf(picture, LOOK_EDGE));
    picture.close();
  }
  return readLook(pictures);
}

async function lookAt(item: MediaItem, from: number, to: number, people: boolean, whole = false): Promise<ClipLook | null> {
  const engine = useEngineStore.getState().videoEngine;
  if (!engine || !item.blob) return null;
  const image = item.type === "image", last = image ? 0 : Math.max(0, item.metadata.duration - 0.05), span = Math.max(0, to - from);
  const person = people ? getPersonSegmentationEngine() : null;
  if (person && !person.isInitialized()) await person.initialize();
  const pictures: Uint8ClampedArray[] = [], large: LookPicture[] = [];
  let who: ClipLook["person"] = null;
  for (const share of image ? [0] : [0.12, 0.5, 0.88]) {
    const picture = await engine.decodeFrame(item, Math.min(last, Math.max(0, from + span * share)));
    if (!picture) continue;
    pictures.push(pointsOf(picture, EDGE).data);
    if (whole) large.push(pointsOf(picture, LOOK_EDGE));
    if (person && !who) {
      const mask = await person.getPersonMask(picture, { streamId: "clip-light", timestampMs: (clock += 60_000) });
      const found = mask?.mask ? readPerson(mask.mask) : undefined;
      if (found) who = { x: found.x, y: found.y };
    }
    picture.close();
  }
  if (!pictures.length) return null;
  const light = measureLight(pictures), look = whole ? readLook(large) : null;
  return { light: light && lightToText(light), look: look && lookToText(look), person: who };
}

/** One look at each part of a file, shared by everything that asks. A failed one is tried again the next time. */
const lookOnce: LookAtClip = (item, from, to, people, whole) => {
  const key = `${item.id} ${item.blob?.size ?? 0} ${from.toFixed(1)} ${to.toFixed(1)} ${people} ${whole === true}`;
  let known = looks.get(key);
  if (!known) {
    known = lookAt(item, from, to, people, whole).catch(() => null).then((seen) => { if (!seen) looks.delete(key); return seen; });
    looks.set(key, known);
    if (looks.size > 400) looks.delete(looks.keys().next().value!);
  }
  return known;
};

/** The project with every effect fitted. An export starts with this, so it never shows less than the preview. */
export const fitProject = async (project: Project): Promise<Project> => withFitted(project, await fitClips(project, lookOnce).catch(() => new Map()));

let centering = new Set<string>();
let running = false, again = false;

async function settle(): Promise<void> {
  if (running) { again = true; return; }
  running = true;
  try {
    do {
      again = false;
      const fresh = centering;
      centering = new Set();
      const state = useProjectStore.getState(), fitted = await fitClips(state.project, lookOnce, fresh);
      if (!fitted.size) continue;
      const now = new Map(useProjectStore.getState().project.timeline.tracks.flatMap((track) => track.clips).flatMap((clip) => clip.effects).map((effect) => [effect.id, effect]));
      // A center that was moved by hand in the meantime stays there.
      for (const id of fresh) if (now.has(id) && !atUsualCenter(now.get(id)!)) for (const found of fitted.values()) { const own = found.get(id); if (own) { delete own.centerX; delete own.centerY; } }
      useProjectStore.getState().fitEffects(state.project.id, fitted);
    } while (again);
  } catch {
    // The effects stay as they are; the next change tries again.
  } finally {
    running = false;
  }
}

export function watchClipLight(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined, seen = useProjectStore.getState().project, known = effectsNow(seen);
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => void settle(), 120); };
  const stop = useProjectStore.subscribe(({ project }) => {
    if (project === seen) return;
    if (project.id === seen.id) for (const id of newlyCentered(known, project)) centering.add(id);
    seen = project;
    known = effectsNow(project);
    soon();
  });
  const stopEngine = useEngineStore.subscribe((state, previous) => { if (state.videoEngine !== previous.videoEngine) soon(); });
  soon();
  return () => { clearTimeout(timer); stop(); stopEngine(); };
}
