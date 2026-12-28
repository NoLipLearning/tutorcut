import type { Clip, ClipMetadata, Effect, Keyframe, MediaItem, Project, Transform } from "@openreel/core";
import { interpretedDisplaySize } from "@openreel/core/media/interpretation";
import { keyframeEngine } from "@openreel/core/video/keyframe-engine";
import { resolveCanvasFitDimensions } from "@openreel/core/video/canvas-fit";

/** Where a tracked point is on the canvas, and what an attached item remembers about it. Pure maths; no stores. */

export const TRACKING_APPLICATION = "workspaceMotionTrackingApplication";
export interface MotionTrackingApplyOptions { offset: { x: number; y: number }; applyScale: boolean; applyRotation: boolean; smoothing: number; mode: "follow" | "pin" }
export interface Application { version: 1; sourceClipId: string; generatedIds: string[]; replacedKeys: Keyframe[]; options: MotionTrackingApplyOptions }
export type Target = Pick<Clip, "id" | "trackId" | "startTime" | "duration" | "keyframes" | "transform"> & { metadata?: ClipMetadata };

export function replaceTarget(project: Project, id: string, changes: Pick<Target, "keyframes" | "metadata"> & { effects?: Effect[] }): Project {
  return { ...project,
    timeline: { ...project.timeline, tracks: project.timeline.tracks.map(track => ({ ...track, clips: track.clips.map(clip => clip.id === id ? { ...clip, ...changes } : clip) })) },
    textClips: project.textClips?.map(clip => clip.id === id ? { ...clip, ...changes } : clip),
    shapeClips: project.shapeClips?.map(clip => clip.id === id ? { ...clip, ...changes } : clip),
    svgClips: project.svgClips?.map(clip => clip.id === id ? { ...clip, ...changes } : clip),
    stickerClips: project.stickerClips?.map(clip => clip.id === id ? { ...clip, ...changes } : clip),
  };
}

export function originalKeys(target: Target): Keyframe[] {
  const application = target.metadata?.[TRACKING_APPLICATION] as Application | undefined;
  if (application?.version !== 1) return target.keyframes;
  const generated = new Set(application.generatedIds);
  return [...target.keyframes.filter(key => !generated.has(key.id)), ...application.replacedKeys];
}

export function animatedTransform(target: Target, time: number): Transform {
  const base = target.transform, keys = originalKeys(target);
  const sample = (property: string, fallback: number) => {
    const value = keyframeEngine.getValueAtTime(keyframeEngine.getKeyframesForProperty(keys, property), time).value;
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
  };
  return { ...base, position: { x: sample("position.x", base.position.x), y: sample("position.y", base.position.y) },
    scale: { x: sample("scale.x", base.scale.x), y: sample("scale.y", base.scale.y) }, rotation: sample("rotation", base.rotation) };
}

/** A tracked source-pixel point, mapped through the source clip's animated transform onto the canvas (pixels from the top left). */
export function projectTrackedPoint(project: Project, source: Clip, media: MediaItem, position: { x: number; y: number }, localTime: number): { x: number; y: number; transform: Transform } {
  const transform = animatedTransform(source, localTime), crop = transform.crop;
  // Tracker samples are in stored pixels; the render fits the display shape (pixel aspect applied to the width).
  const display = interpretedDisplaySize(media), parX = display.width / media.metadata.width;
  const width = display.width * (crop?.width ?? 1), height = display.height * (crop?.height ?? 1);
  const fitted = resolveCanvasFitDimensions(transform.fitMode, width, height, project.settings.width, project.settings.height);
  const x = (position.x * parX - (crop?.x ?? 0) * display.width - width * transform.anchor.x) * fitted.width / width * transform.scale.x;
  const y = (position.y - (crop?.y ?? 0) * media.metadata.height - height * transform.anchor.y) * fitted.height / height * transform.scale.y;
  const radians = transform.rotation * Math.PI / 180;
  return { x: project.settings.width / 2 + transform.position.x + x * Math.cos(radians) - y * Math.sin(radians),
    y: project.settings.height / 2 + transform.position.y + x * Math.sin(radians) + y * Math.cos(radians), transform };
}

/** Remove only numerically collinear points; retain the authored sampled path. */
export function compactLinearKeys(keys: Keyframe[]): Keyframe[] {
  const output: Keyframe[] = [];
  for (const key of keys) {
    while (output.length > 1) {
      const a = output[output.length - 2], b = output[output.length - 1];
      const predicted = Number(a.value) + (Number(key.value) - Number(a.value)) * (b.time - a.time) / (key.time - a.time);
      if (Math.abs(predicted - Number(b.value)) > 1e-8) break;
      output.pop();
    }
    output.push(key);
  }
  return output;
}
