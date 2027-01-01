/** Builds the 3D scenes an auto-edit chose. Apart from choosing them, because this brings every ready-made scene with it. */
import type { MotionAsset, MotionComposition } from "../motion/types";
import { createStageComposition } from "../motion/motion-stage";
import type { HyperSource } from "./hyper-auto-edit";
import type { HyperScene } from "./hyper-scenes";

export function hyperSceneComposition(scene: HyperScene, sources: readonly HyperSource[], duration: number, options: { readonly width: number; readonly height: number; readonly fps: number }): MotionComposition {
  /** The light of the moment that stands for the source: for a person, the moment they were cut out of. */
  const lifted = (i: number, person: boolean) => {
    const { moments } = sources[i], lift = (moments.filter((moment) => !person || moment.person?.clean).sort((a, b) => b.score - a.score)[0] ?? moments[0])?.lift;
    return lift ? { lift } : {};
  };
  const whole = (i: number): MotionAsset => { const source = sources[i]; return { id: source.mediaId, type: source.kind, name: "Picture", mediaId: source.mediaId, width: source.width, height: source.height, ...lifted(i, false), ...(source.kind === "video" ? { duration: source.duration } : {}) }; };
  const cut = (i: number): MotionAsset[] => { const figure = sources[i]?.figure; return figure ? [{ id: figure.mediaId, type: "image", name: "Person", mediaId: figure.mediaId, width: figure.width, height: figure.height, ...lifted(i, true) }] : []; };
  return createStageComposition(scene.preset, {
    cast: scene.cast.flatMap(cut), pictures: scene.pictures.map(whole), words: scene.words, seed: scene.seed, duration, width: options.width, height: options.height, frameRate: options.fps, beats: scene.beats,
    color: scene.color, camera: scene.camera, every: scene.every, opening: scene.opening, moment: scene.moment,
  });
}
