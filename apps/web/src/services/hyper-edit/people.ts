/** Cuts the people out of the photos and video frames of an auto-edit, so they can stand in 3D scenes. */
import type { HyperSource, MediaItem } from "@openreel/core";
import { useEngineStore } from "../../stores/engine-store";
import { useProjectStore } from "../../stores/project-store";
import { SURELY } from "../scenes/cut-out";
import { castOf } from "../scenes/scenes";

// Which photos have nobody in them, for as long as the app is open.
const nobody = new Set<string>();
/** More people than this only cost time: a scene shows three at most. */
const MOST = 4;

/** The best sources to cut a person out of: a clear outline, big enough, one moment each. */
export function peopleToCut(sources: readonly HyperSource[]): { source: number; time: number }[] {
  return sources.flatMap((source, index) => {
    const found = source.moments.filter((moment) => moment.person?.clean).map((moment) => ({ time: moment.time, worth: moment.score + Math.min(0.4, moment.person!.area) })).sort((a, b) => b.worth - a.worth)[0];
    // A finished cut-out is found again without a person in it, for example a dog.
    return found ? [{ source: index, ...found }] : source.kind === "image" ? [{ source: index, time: 0, worth: -1 }] : [];
  }).sort((a, b) => b.worth - a.worth).map(({ source, time }) => ({ source, time }));
}

/** Adds each found person to the project's media once; the next edit finds them by name. */
export async function cutOutPeople(sources: readonly HyperSource[], onProgress: (share: number) => void, signal?: AbortSignal): Promise<HyperSource[]> {
  const items = () => useProjectStore.getState().project.mediaLibrary.items, engine = useEngineStore.getState().videoEngine;
  const wanted = peopleToCut(sources), figures = new Map<number, MediaItem>();
  for (const [i, { source, time }] of wanted.entries()) {
    signal?.throwIfAborted();
    if (figures.size >= MOST) break;
    const item = items().find((one) => one.id === sources[source].mediaId), clear = sources[source].moments.some((moment) => moment.person?.clean);
    const figure = item && !nobody.has(item.id) ? await castOf(item, { cut: clear, certain: SURELY, frame: item.type === "video" ? { time, picture: async () => (await engine?.decodeFrame(item, time)) ?? null } : undefined }).catch(() => null) : null;
    if (figure) figures.set(source, figure); else if (item) nobody.add(item.id);
    onProgress((i + 1) / wanted.length);
  }
  return sources.map((source, i) => { const item = figures.get(i); return item ? { ...source, figure: { mediaId: item.id, width: item.metadata.width, height: item.metadata.height } } : source; });
}
