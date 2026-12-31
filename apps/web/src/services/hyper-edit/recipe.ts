import type { HyperOptions, Project } from "@openreel/core";
import { hyperEffectFlashes } from "@openreel/core/video/hyper-effects";

/** Everything needed to make an auto-edit again; kept on its first clip, so it is saved with the project. */
export interface HyperRecipe {
  readonly mediaIds: readonly string[];
  readonly musicId: string | null;
  readonly options: HyperOptions;
  readonly locked: readonly number[];
  readonly flashesPerSecond: number;
}

export function hyperRecipeOf(project: Pick<Project, "timeline">): HyperRecipe | null {
  for (const track of project.timeline.tracks) for (const clip of track.clips) if (clip.metadata?.hyperRecipe) return clip.metadata.hyperRecipe as HyperRecipe;
  return null;
}

/** The most flashes in any second of the open timeline: what the auto-edit counted, and the flashing effects put on by hand. */
export const hyperFlashes = (project: Pick<Project, "timeline" | "adjustmentLayers">): number => Math.max(
  hyperRecipeOf(project)?.flashesPerSecond ?? 0,
  ...[...project.timeline.tracks.flatMap((track) => track.clips), ...(project.adjustmentLayers ?? [])].flatMap((item) => item.effects.map(hyperEffectFlashes)),
);
