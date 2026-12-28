import { effectInstanceKeyframeProperty } from "@openreel/core/video/effect-instance-keyframes";
import type { Clip, Effect, Keyframe, MediaItem, Project, TrackingData } from "@openreel/core";
import { compactLinearKeys, projectTrackedPoint } from "./tracked-point";

/**
 * What follows a track inside the tracked clip itself: spots (hide, spotlight), whose place is a share of the clip's own
 * picture, and the camera, which moves and scales the clip so the tracked thing stays in the middle.
 *
 * The clip remembers its followers, so a new or repaired track moves them all again. Pure maths; no stores.
 */

const FOLLOWERS = "trackFollowers";
const CAMERA = ["position.x", "position.y", "scale.x", "scale.y"] as const;

export interface CameraFollow { readonly zoom: number; readonly smoothing: number }
interface Followers {
  readonly version: 1;
  /** Effect ids that keep their place on the track. */
  readonly spots: readonly string[];
  readonly camera?: CameraFollow & { readonly generatedIds: readonly string[]; readonly replacedKeys: readonly Keyframe[] };
}

export function followersOf(clip: Pick<Clip, "metadata"> & Partial<Pick<Clip, "effects">>): Followers {
  const saved = clip.metadata?.[FOLLOWERS] as Followers | undefined;
  if (saved?.version !== 1 || !Array.isArray(saved.spots)) return { version: 1, spots: [] };
  return clip.effects ? { ...saved, spots: saved.spots.filter((id) => clip.effects!.some((effect) => effect.id === id)) } : saved;
}

const withFollowers = (clip: Clip, followers: Followers): Clip => ({ ...clip, metadata: { ...clip.metadata, [FOLLOWERS]: followers } });
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** `scale` compares the thing with the box that was drawn around it. */
interface Place { readonly time: number; readonly x: number; readonly y: number; readonly scale: number }

/** The path in seconds of the clip and stored pixels, evened out over `reach` frames to each side, near ones counting most. */
function pathOf(data: TrackingData, duration: number, reach: number): Place[] {
  const keys = data.keyframes;
  return keys.flatMap((key, i) => {
    const time = key.frame / data.frameRate;
    if (time > duration + 1e-6) return [];
    // Equally far to both sides, so the ends of a moving path are not pulled inward.
    const near = Math.min(reach, i, keys.length - 1 - i);
    let x = 0, y = 0, scale = 0, all = 0;
    for (let k = i - near; k <= i + near; k++) {
      const share = (keys[k].frame - key.frame) / (reach + 1), weight = reach ? Math.exp(-3 * share * share) : 1;
      x += keys[k].position.x * weight; y += keys[k].position.y * weight; scale += (keys[k].scale ?? 1) * weight; all += weight;
    }
    return [{ time, x: x / all, y: y / all, scale: scale / all }];
  });
}

const line = (id: string, property: string, points: readonly { readonly time: number; readonly value: number }[]): Keyframe[] =>
  compactLinearKeys(points.map(({ time, value }, i) => ({ id: `${id}-${property}-${i}`, property, time, value: round(value), easing: "linear" as const })));

function spotKeys(effectId: string, media: MediaItem, data: TrackingData, duration: number): Keyframe[] {
  const { width, height } = media.metadata, path = pathOf(data, duration, 0);
  // A little larger than the box, so the edge of the thing is covered too.
  const params: Record<string, (place: Place) => number> = {
    centerX: (at) => (at.x / width) * 100, centerY: (at) => (at.y / height) * 100,
    width: (at) => ((data.region.width * at.scale * 1.15) / width) * 100, height: (at) => ((data.region.height * at.scale * 1.15) / height) * 100,
  };
  return Object.entries(params).flatMap(([param, value]) => line("follow", effectInstanceKeyframeProperty(effectId, param), path.map((at) => ({ time: at.time, value: value(at) }))));
}

/** Keeps the tracked thing in the middle, as far as the edges of the picture allow. The zoom arrives over half a second. */
function cameraKeys(project: Project, clip: Clip, media: MediaItem, data: TrackingData, { zoom, smoothing }: CameraFollow): Keyframe[] {
  const { width, height } = project.settings, still: Clip = { ...clip, keyframes: [], metadata: undefined, transform: { ...clip.transform, position: { x: 0, y: 0 } } };
  const corners = [[0, 0], [media.metadata.width, 0], [0, media.metadata.height], [media.metadata.width, media.metadata.height]].map(([x, y]) => projectTrackedPoint(project, still, media, { x, y }, 0));
  const edge = { left: Math.min(...corners.map((p) => p.x)) - width / 2, right: Math.max(...corners.map((p) => p.x)) - width / 2, top: Math.min(...corners.map((p) => p.y)) - height / 2, bottom: Math.max(...corners.map((p) => p.y)) - height / 2 };
  const arrive = Math.min(0.5, clip.duration / 4), { scale } = clip.transform;
  /** Without an empty border where the picture is large enough; centered where it is not. */
  const hold = (want: number, low: number, high: number, half: number) => (high - low >= half * 2 ? clamp(want, half - high, -half - low) : -(low + high) / 2);
  const places = pathOf(data, clip.duration, Math.round(clamp(smoothing, 0, 100) * 0.3));
  const at = places.map((place) => {
    const p = projectTrackedPoint(project, still, media, place, 0), t = clamp(place.time / arrive, 0, 1), z = 1 + (zoom - 1) * t * t * (3 - 2 * t);
    return {
      time: place.time, z,
      x: hold(-(p.x - width / 2) * z, edge.left * z, edge.right * z, width / 2), y: hold(-(p.y - height / 2) * z, edge.top * z, edge.bottom * z, height / 2),
    };
  });
  return [
    ...line("follow", "position.x", at.map(({ time, x }) => ({ time, value: x }))), ...line("follow", "position.y", at.map(({ time, y }) => ({ time, value: y }))),
    ...line("follow", "scale.x", at.map(({ time, z }) => ({ time, value: scale.x * z }))), ...line("follow", "scale.y", at.map(({ time, z }) => ({ time, value: scale.y * z }))),
  ];
}

/** How much closer the following camera is at a moment of the clip; 1 without one. */
export function cameraZoom(clip: Pick<Clip, "metadata" | "transform">, transform: Clip["transform"]): number {
  return followersOf(clip).camera && clip.transform.scale.x ? transform.scale.x / clip.transform.scale.x : 1;
}

const withoutCamera = (clip: Clip): readonly Keyframe[] => {
  const { camera } = followersOf(clip);
  if (!camera) return clip.keyframes;
  const made = new Set(camera.generatedIds);
  return [...clip.keyframes.filter((key) => !made.has(key.id)), ...camera.replacedKeys];
};

/** Puts every follower of the clip on this track. */
export function followAgain(project: Project, clip: Clip, media: MediaItem, data: TrackingData): Clip {
  const followers = followersOf(clip);
  if (!followers.camera && !followers.spots.length) return clip;
  let next = clip;
  for (const id of followers.spots) {
    const own = `fx:${id}:`, moved = new Set(["centerX", "centerY", "width", "height"].map((param) => own + param));
    next = { ...next, keyframes: [...next.keyframes.filter((key) => !moved.has(key.property)), ...spotKeys(id, media, data, clip.duration)] };
  }
  return followers.camera ? followWithCamera(project, next, media, data, followers.camera) : withFollowers(next, followers);
}

/** First in the list, so an effect that moves the picture moves the spot along with it. */
export function followWithSpot(clip: Clip, media: MediaItem, data: TrackingData, effect: Effect): Clip {
  const followers = followersOf(clip);
  return withFollowers({ ...clip, effects: [effect, ...clip.effects], keyframes: [...clip.keyframes, ...spotKeys(effect.id, media, data, clip.duration)] }, { ...followers, spots: [...followers.spots, effect.id] });
}

export function followWithCamera(project: Project, clip: Clip, media: MediaItem, data: TrackingData, follow: CameraFollow): Clip {
  const base = withoutCamera(clip), moved = new Set<string>(CAMERA), own = { zoom: clamp(follow.zoom, 1, 6), smoothing: follow.smoothing };
  const made = cameraKeys(project, clip, media, data, own);
  return withFollowers({ ...clip, keyframes: [...base.filter((key) => !moved.has(key.property)), ...made] },
    { ...followersOf(clip), camera: { ...own, generatedIds: made.map((key) => key.id), replacedKeys: base.filter((key) => moved.has(key.property)) } });
}

export function stopSpot(clip: Clip, effectId: string): Clip {
  const followers = followersOf(clip);
  return withFollowers({ ...clip, effects: clip.effects.filter((effect) => effect.id !== effectId), keyframes: clip.keyframes.filter((key) => !key.property.startsWith(`fx:${effectId}:`)) }, { ...followers, spots: followers.spots.filter((id) => id !== effectId) });
}

export function stopCamera(clip: Clip): Clip {
  const { camera, ...followers } = followersOf(clip);
  return camera ? withFollowers({ ...clip, keyframes: [...withoutCamera(clip)] }, followers) : clip;
}
