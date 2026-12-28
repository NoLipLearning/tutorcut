import type { Clip, Effect, MediaItem, Project, ShapeType } from "@openreel/core";
import { GraphicsEngine } from "@openreel/core/graphics/graphics-engine";
import { resolveCanvasFitDimensions } from "@openreel/core/video/canvas-fit";
import { interpretedDisplaySize } from "@openreel/core/media/interpretation";
import { resolveTimelinePlacement } from "@openreel/core/timeline/timeline-placement";
import { PRO_EFFECT_DEFAULTS } from "@openreel/core/video/pro-effects";
import { translateNow } from "@openreel/i18n/translate";
import { useProjectStore } from "../stores/project-store";
import { EditingSession } from "./agent/editing-session";
import { assertEditable, attachedTargetIds, computeApplication, getMotionTrackingTarget, moveFollowers, trackOf, type MotionTrackingAnalysis } from "./motion-tracking-edit";
import { applyTrackToProject } from "./planar-track-apply";
import { surfaceOf } from "./planar-track-edit";
import { cameraZoom, followWithCamera, followWithSpot, followersOf, stopCamera, stopSpot, type CameraFollow } from "./track-followers";
import { TRACKING_APPLICATION, animatedTransform, originalKeys, projectTrackedPoint, replaceTarget, type Application, type MotionTrackingApplyOptions } from "./tracked-point";

/**
 * What a person can do with a track: let new text, an arrow, a picture, something that is already there, a blur, a
 * spotlight or the camera follow it. Each one is a single undo step.
 */

interface Tracked { readonly clip: Clip; readonly media: MediaItem; readonly analysis: MotionTrackingAnalysis }
export interface Box {
  readonly x: number; readonly y: number; readonly width: number; readonly height: number;
  /** How much closer the following camera is at this moment. Distances to the box are kept without it. */
  readonly zoom: number;
}

/** The tracked box on the canvas at a moment of the timeline: its middle and size, in pixels of the project. */
export function trackedBox(project: Project, { clip, media, analysis: { data } }: Tracked, at: number): Box {
  const local = Math.max(0, Math.min(clip.duration, at - clip.startTime)), frame = local * data.frameRate;
  const key = data.keyframes.reduce((best, one) => (Math.abs(one.frame - frame) < Math.abs(best.frame - frame) ? one : best));
  const scale = key.scale ?? 1, point = (dx: number, dy: number) => projectTrackedPoint(project, clip, media, { x: key.position.x + (dx * data.region.width * scale) / 2, y: key.position.y + (dy * data.region.height * scale) / 2 }, local);
  const middle = point(0, 0), right = point(1, 0), bottom = point(0, 1);
  return { x: middle.x, y: middle.y, width: 2 * Math.hypot(right.x - middle.x, right.y - middle.y), height: 2 * Math.hypot(bottom.x - middle.x, bottom.y - middle.y), zoom: cameraZoom(clip, middle.transform) };
}

async function edit(clipId: string, label: string, build: (project: Project, tracked: Tracked, session: EditingSession) => Project | Promise<Project>): Promise<void> {
  const session = new EditingSession(), transaction = session.beginTransaction(), project = session.getProject(), tracked = trackOf(project, clipId);
  if (!tracked) throw new Error(translateNow("Track something in this clip first."));
  assertEditable(project, tracked.clip);
  session.replaceDraft(await build(project, tracked, session));
  await session.commitTransaction(transaction, label);
}

const withClip = (project: Project, clip: Clip): Project => replaceTarget(project, clip.id, { keyframes: clip.keyframes, metadata: clip.metadata, effects: clip.effects });

/** Ties an item to the track, `offset` pixels away from the tracked point. */
function pin(project: Project, clipId: string, targetId: string, options: Partial<MotionTrackingApplyOptions>): Project {
  const tracked = trackOf(project, clipId), target = getMotionTrackingTarget(project, targetId);
  if (!tracked || !target) throw new Error(translateNow("Track something in this clip first."));
  return replaceTarget(project, targetId, computeApplication(project, tracked.clip, tracked.media, target, tracked.analysis,
    { offset: { x: 0, y: 0 }, applyScale: false, applyRotation: false, smoothing: 1, mode: "pin", ...options }));
}

/** A free row above the tracked clip for as long as the clip lasts; adds one when there is none. */
async function rowAbove(session: EditingSession, clip: Clip): Promise<string> {
  const placed = resolveTimelinePlacement(session.getProject(), { targetTrackId: clip.trackId, startTime: clip.startTime, duration: clip.duration, policy: "stack-above", newTrackId: `track-${crypto.randomUUID()}` });
  if (!placed.ok) throw new Error(translateNow("There is no room for this on the timeline."));
  if (placed.createdTrack) await act(session, "track/add", { trackType: "video", mode: "standard", position: placed.createdTrack.position, trackId: placed.createdTrack.id });
  return placed.trackId;
}

async function act(session: EditingSession, type: string, params: Record<string, unknown>): Promise<void> {
  const result = await session.applyAction({ type, id: crypto.randomUUID(), timestamp: Date.now(), params });
  if (!result.success) throw new Error(result.error?.message ?? type);
}

/** How far from the tracked point something of this height goes: above the box, or below it where the top of the picture is too close. */
function beside(project: Project, box: Box, height: number): { readonly y: number; readonly above: boolean } {
  const distance = box.height / 2 + height / 2 + project.settings.height * 0.04, above = box.y - distance - height / 2 >= 0;
  return { y: (above ? -distance : distance) / box.zoom, above };
}

/** Returns the id of the new text. */
export async function followWithText(clipId: string, text: string, at: number): Promise<string> {
  let made = "";
  await edit(clipId, "Text follows track", async (project, tracked, session) => {
    const fontSize = Math.round(Math.min(project.settings.width, project.settings.height) * 0.07), { clip } = tracked;
    made = (await session.createTextOverlay({ trackId: await rowAbove(session, clip), text, startSec: clip.startTime, durationSec: clip.duration, style: { fontSize } })).id;
    return pin(session.getProject(), clipId, made, { offset: { x: 0, y: beside(project, trackedBox(project, tracked, at), fontSize * 1.2).y } });
  });
  return made;
}

/** A shape that points at the tracked thing (arrow) or frames it (circle, rectangle). Returns its id. */
export async function followWithShape(clipId: string, shapeType: Extract<ShapeType, "arrow" | "circle" | "rectangle">, at: number): Promise<string> {
  let made = "";
  await edit(clipId, shapeType === "arrow" ? "Arrow follows track" : "Shape follows track", async (project, tracked, session) => {
    const { clip } = tracked, base = Math.min(project.settings.width, project.settings.height), length = base * 0.15, arrow = shapeType === "arrow";
    const box = trackedBox(project, tracked, arrow ? at : clip.startTime), place = beside(project, box, length), color = "#ff3b30";
    const shape = new GraphicsEngine().createShape({
      shapeType, width: 200, height: 200,
      // The size of a frame is given for a picture whose shorter side is 1080.
      ...(arrow ? {} : { extent: { width: (box.width * 1.2 * 1080) / base, height: (box.height * 1.2 * 1080) / base } }),
      style: arrow ? { fill: { type: "solid", color, opacity: 1 }, stroke: { color: "#ffffff", width: Math.max(2, base * 0.004), opacity: 1 } }
        : { fill: { type: "none", opacity: 0 }, stroke: { color, width: Math.max(3, base * 0.008), opacity: 1 } },
    }, await rowAbove(session, clip), clip.startTime, clip.duration);
    made = shape.id;
    await act(session, "shape/create", { clip: { ...shape, transform: { ...shape.transform, rotation: arrow ? (place.above ? 90 : -90) : 0 } } });
    return pin(session.getProject(), clipId, made, arrow ? { offset: { x: 0, y: place.y } } : { applyScale: true });
  });
  return made;
}

/** A picture or clip from the library on a row above the tracked clip, for as long as that clip lasts. */
async function placeAbove(session: EditingSession, clip: Clip, mediaId: string, look: (project: Project, item: MediaItem) => Pick<Clip["transform"], "scale" | "fitMode">): Promise<{ readonly project: Project; readonly id: string }> {
  const id = crypto.randomUUID(), item = session.getProject().mediaLibrary.items.find((one) => one.id === mediaId);
  if (!item || (item.type !== "image" && item.type !== "video")) throw new Error(translateNow("Choose a picture or a video clip."));
  const trackId = await rowAbove(session, clip), project = session.getProject(), duration = item.type === "image" ? clip.duration : Math.min(clip.duration, item.metadata.duration || clip.duration);
  const picture: Clip = {
    id, mediaId, trackId, startTime: clip.startTime, duration, inPoint: 0, outPoint: duration, effects: [], audioEffects: [], volume: 0, keyframes: [],
    transform: { position: { x: 0, y: 0 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1, ...look(project, item) },
  };
  return { id, project: { ...project, timeline: { ...project.timeline, tracks: project.timeline.tracks.map((track) => (track.id === trackId ? { ...track, clips: [...track.clips, picture].sort((a, b) => a.startTime - b.startTime) } : track)) } } };
}

/** Puts a picture or clip from the library over the tracked thing, large enough to hide its box, growing and turning with it. */
export async function followWithMedia(clipId: string, mediaId: string): Promise<string> {
  let made = "";
  await edit(clipId, "Picture follows track", async (_, tracked, session) => {
    const placed = await placeAbove(session, tracked.clip, mediaId, (project, item) => {
      const display = interpretedDisplaySize(item), fitted = resolveCanvasFitDimensions("contain", display.width, display.height, project.settings.width, project.settings.height), box = trackedBox(project, tracked, tracked.clip.startTime);
      const size = Math.max(box.width / fitted.width, box.height / fitted.height) * 1.1;
      return { scale: { x: size, y: size }, fitMode: "contain" };
    });
    made = placed.id;
    return pin(placed.project, clipId, made, { applyScale: true, applyRotation: true });
  });
  return made;
}

/** Puts a picture or clip on the tracked screen, sign or wall, corner on corner. Returns its id. */
export async function coverSurface(clipId: string, mediaId: string): Promise<string> {
  const session = new EditingSession(), transaction = session.beginTransaction(), surface = surfaceOf(session.getProject(), clipId);
  if (!surface) throw new Error(translateNow("Track a screen or a sign in this clip first."));
  assertEditable(session.getProject(), surface.clip);
  // The four corners are places on the whole canvas, so the picture has to fill it first.
  const placed = await placeAbove(session, surface.clip, mediaId, () => ({ scale: { x: 1, y: 1 }, fitMode: "stretch" }));
  session.replaceDraft(applyTrackToProject(placed.project, surface.clip, surface.media, placed.id, surface.analysis.data, { smoothing: 0, mode: "corner-pin" }));
  await session.commitTransaction(transaction, "Cover tracked surface");
  return placed.id;
}

/** Something that is on the timeline already follows from the place it has at this moment. */
export async function followWithItem(clipId: string, targetId: string, at: number): Promise<void> {
  await edit(clipId, "Follow track", (project, tracked) => {
    const target = getMotionTrackingTarget(project, targetId);
    if (!target || targetId === clipId) throw new Error(translateNow("Choose something else to follow the track."));
    assertEditable(project, target.clip);
    const { clip } = target, now = animatedTransform(clip, Math.max(0, Math.min(clip.duration, at - clip.startTime))).position, { width, height } = project.settings, box = trackedBox(project, tracked, at);
    const x = target.normalized ? now.x * width : now.x + width / 2, y = target.normalized ? now.y * height : now.y + height / 2;
    return pin(project, clipId, targetId, { offset: { x: (x - box.x) / box.zoom, y: (y - box.y) / box.zoom } });
  });
}

export async function changeFollower(clipId: string, targetId: string, change: Partial<MotionTrackingApplyOptions>): Promise<void> {
  await edit(clipId, "Change what follows", (project) => {
    const saved = getMotionTrackingTarget(project, targetId)?.clip.metadata?.[TRACKING_APPLICATION] as Application | undefined;
    if (!saved) throw new Error(translateNow("This no longer follows the track."));
    return pin(project, clipId, targetId, { ...saved.options, ...change });
  });
}

/** Hides the tracked thing, or keeps it bright while the rest goes dark. Returns the effect's id. */
export async function followWithEffect(clipId: string, type: "spot-hide" | "spot-light"): Promise<string> {
  const effect: Effect = { id: crypto.randomUUID(), type, params: { ...PRO_EFFECT_DEFAULTS[type] }, enabled: true };
  await edit(clipId, type === "spot-hide" ? "Hide tracked spot" : "Spotlight track", (project, { clip, media, analysis }) => withClip(project, followWithSpot(clip, media, analysis.data, effect)));
  return effect.id;
}

export async function followWithTheCamera(clipId: string, follow: CameraFollow): Promise<void> {
  await edit(clipId, "Camera follows track", (project, { clip, media, analysis }) => {
    // The clip cannot be tied to its own track and also be moved by the camera.
    const { [TRACKING_APPLICATION]: own, ...metadata } = clip.metadata ?? {}, free = own ? { ...clip, keyframes: originalKeys(clip), metadata } : clip;
    return moveFollowers(withClip(project, followWithCamera(project, free, media, analysis.data, follow)), clipId);
  });
}

export interface Followers {
  readonly camera: CameraFollow | null;
  readonly spots: readonly Effect[];
  /** Text, shapes, pictures and clips that are tied to the track. */
  readonly items: readonly { readonly id: string; readonly options: MotionTrackingApplyOptions }[];
}

export function whatFollows(project: Project, clipId: string): Followers {
  const clip = project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId);
  if (!clip) return { camera: null, spots: [], items: [] };
  const { spots, camera } = followersOf(clip);
  return {
    camera: camera ? { zoom: camera.zoom, smoothing: camera.smoothing } : null,
    spots: clip.effects.filter((effect) => spots.includes(effect.id)),
    items: attachedTargetIds(project, clipId).flatMap((id) => {
      const saved = getMotionTrackingTarget(project, id)?.clip.metadata?.[TRACKING_APPLICATION] as Application | undefined;
      return saved ? [{ id, options: saved.options }] : [];
    }),
  };
}

/** Works without a track as well, so a clip that was cut can still let go of its followers. */
export async function stopFollowing(clipId: string, what: { readonly camera: true } | { readonly spot: string }): Promise<void> {
  const session = new EditingSession(), transaction = session.beginTransaction(), project = session.getProject();
  const clip = project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId);
  if (!clip) return;
  assertEditable(project, clip);
  session.replaceDraft(moveFollowers(withClip(project, "camera" in what ? stopCamera(clip) : stopSpot(clip, what.spot)), clipId));
  await session.commitTransaction(transaction, "Stop following");
}

export const readFollowers = (clipId: string): Followers => whatFollows(useProjectStore.getState().project, clipId);
