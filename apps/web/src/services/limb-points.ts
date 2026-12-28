/** The three points of the Bendy Limb effect, for the dots on the picture: read at a moment, and moved in one undo step. */
import { getEffectParamKeyframes, isEffectParamAnimated, upsertEffectParamKeyframe } from "@openreel/core/video/effect-instance-keyframes";
import { keyframeEngine } from "@openreel/core/video/keyframe-engine";
import { PRO_EFFECT_DEFAULTS } from "@openreel/core/video/pro-effects";
import type { Project } from "@openreel/core/types/project";
import type { Effect, Keyframe } from "@openreel/core/types/timeline";
import { commitSequenceEdit } from "./sequence-commands";

export const LIMB_POINTS = ["joint", "rest", "hand"] as const;
export type LimbPoint = (typeof LIMB_POINTS)[number];
export interface LimbClip { readonly id: string; readonly startTime: number; readonly duration: number; readonly keyframes?: readonly Keyframe[]; readonly effects?: readonly Effect[] }
type Spot = { readonly x: number; readonly y: number };

export const limbOf = (clip: LimbClip | null | undefined): Effect | undefined => clip?.effects?.find((effect) => effect.type === "look-limb" && effect.enabled !== false);

/** In percent of the picture. */
export function limbPoints(clip: LimbClip, effect: Effect, playhead: number): Record<LimbPoint, Spot> {
  const at = (key: string) => {
    const keys = getEffectParamKeyframes(clip.keyframes ?? [], effect.id, key), now = keys.length ? keyframeEngine.getValueAtTime(keys, playhead - clip.startTime).value : effect.params[key];
    return typeof now === "number" && Number.isFinite(now) ? now : Number((PRO_EFFECT_DEFAULTS["look-limb"] as Record<string, unknown>)[key]);
  };
  return Object.fromEntries(LIMB_POINTS.map((point) => [point, { x: at(`${point}X`), y: at(`${point}Y`) }])) as Record<LimbPoint, Spot>;
}

/** A point with keys gets one at the playhead, so a hand can move from place to place; one without just goes there. */
export function withLimbPoint(project: Project, clipId: string, effectId: string, point: LimbPoint, spot: Spot, playhead: number, makeId: () => string = () => `keyframe-${crypto.randomUUID()}`): Project | null {
  let found = false;
  const move = <C extends LimbClip>(clip: C): C => {
    if (clip.id !== clipId || !clip.effects?.some((effect) => effect.id === effectId)) return clip;
    found = true;
    let keyframes = clip.keyframes;
    const params: Record<string, number> = {};
    for (const [key, value] of [[`${point}X`, spot.x], [`${point}Y`, spot.y]] as const) {
      const rounded = Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
      if (isEffectParamAnimated(keyframes ?? [], effectId, key)) keyframes = upsertEffectParamKeyframe(keyframes ?? [], effectId, key, { time: Math.min(clip.duration, Math.max(0, playhead - clip.startTime)), value: rounded }, makeId);
      else params[key] = rounded;
    }
    return { ...clip, ...(keyframes ? { keyframes } : {}), effects: clip.effects.map((effect) => (effect.id === effectId ? { ...effect, params: { ...effect.params, ...params } } : effect)) };
  };
  const list = <C extends { readonly id: string }>(clips: readonly C[] | undefined) => clips?.map((clip) => move(clip as unknown as LimbClip) as unknown as C);
  const next = {
    ...project, timeline: { ...project.timeline, tracks: project.timeline.tracks.map((track) => (track.clips.some((clip) => clip.id === clipId) ? { ...track, clips: list(track.clips)! } : track)) },
    ...(project.textClips ? { textClips: list(project.textClips) } : {}), ...(project.shapeClips ? { shapeClips: list(project.shapeClips) } : {}),
    ...(project.svgClips ? { svgClips: list(project.svgClips) } : {}), ...(project.stickerClips ? { stickerClips: list(project.stickerClips) } : {}),
  } as Project;
  return found ? next : null;
}

export const moveLimbPoint = (clipId: string, effectId: string, point: LimbPoint, spot: Spot, playhead: number) =>
  commitSequenceEdit("Move limb", (project) => { const next = withLimbPoint(project, clipId, effectId, point, spot, playhead); return next ? { ok: true, project: next } : { ok: false, message: "" }; });
