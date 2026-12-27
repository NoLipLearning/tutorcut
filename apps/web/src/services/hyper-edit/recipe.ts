import type { HyperOptions, Project } from "@openreel/core";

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

/** The most flashes in any second of the open timeline, as far as the auto-edit knows. */
export const hyperFlashes = (project: Pick<Project, "timeline">): number => hyperRecipeOf(project)?.flashesPerSecond ?? 0;
