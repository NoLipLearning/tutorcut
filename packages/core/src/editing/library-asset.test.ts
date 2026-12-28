import { describe, expect, it } from "vitest";
import type { Clip, Track } from "../types/timeline";
import type { MediaItem, Project } from "../types/project";
import { DEFAULT_TEXT_STYLE } from "../text/types";
import { ensureSequences } from "../timeline/sequences";
import { placeLibraryAsset, takeLibraryAsset } from "./library-asset";

const transform = { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1 };
const clip = (id: string, trackId: string, mediaId: string, startTime: number, duration: number, more: Partial<Clip> = {}): Clip => ({ id, trackId, mediaId, startTime, duration, inPoint: 0, outPoint: duration, effects: [], audioEffects: [], transform, volume: 1, keyframes: [], ...more });
const track = (id: string, type: Track["type"], clips: Clip[] = [], more: Partial<Track> = {}): Track => ({ id, type, mode: "standard", name: id, clips, transitions: [], locked: false, hidden: false, muted: false, solo: false, ...more });
const media = (id: string, type: MediaItem["type"]) => ({ id, name: `${id}.x`, type, metadata: {} }) as unknown as MediaItem;
const project = (tracks: Track[], more: Partial<Project> = {}): Project => ({
  id: "p", name: "P", createdAt: 1, modifiedAt: 1, settings: { width: 1920, height: 1080, frameRate: 30, sampleRate: 48000, channels: 2 },
  mediaLibrary: { items: [media("m-film", "video"), media("m-song", "audio"), media("m-other", "video")] },
  timeline: { tracks, subtitles: [], markers: [], duration: 30 }, ...more,
}) as unknown as Project;
const title = (id: string, trackId: string, startTime: number) => ({ id, trackId, startTime, duration: 3, text: "Say film-1", style: DEFAULT_TEXT_STYLE, transform, keyframes: [] });

const source = project([
  track("t-text", "text"),
  track("t-video", "video", [clip("film-1", "t-video", "m-film", 10, 4, { transform: { ...transform, position: { x: 100, y: 50 } } }), clip("film-2", "t-video", "m-film", 14, 2), clip("film-3", "t-video", "m-other", 20, 2)],
    { transitions: [{ id: "tr-1", clipAId: "film-1", clipBId: "film-2", type: "crossfade", duration: 1, params: {} }, { id: "tr-2", clipAId: "film-2", clipBId: "film-3", type: "crossfade", duration: 1, params: {} }] as Track["transitions"] }),
  track("t-sound", "audio", [clip("song-1", "t-sound", "m-song", 10, 6, { metadata: { separatedFromClipId: "film-1" } })]),
], {
  textClips: [title("title-1", "t-text", 11), title("title-2", "t-text", 25)] as unknown as Project["textClips"],
  masks: [{ id: "mask-1", clipId: "film-1" }, { id: "mask-2", clipId: "film-3" }] as unknown as Project["masks"],
});
const ids = () => { let n = 0; return () => `new-${(n += 1)}`; };
const same = new Map([["m-film", "m-film"], ["m-song", "m-song"]]);

describe("the library", () => {
  const intro = takeLibraryAsset(source, ["film-1", "film-2", "title-1", "song-1"], "Intro")!;

  it("keeps the chosen clips, what they need and nothing else, from 0 on", () => {
    expect(intro.name).toBe("Intro");
    expect(intro.timeline.tracks.map((one) => one.clips.map((c) => [c.id, c.startTime]))).toEqual([[], [["film-1", 0], ["film-2", 4]], [["song-1", 0]]]);
    expect(intro.textClips?.map((one) => [one.id, one.startTime])).toEqual([["title-1", 1]]);
    expect(intro.timeline.tracks[1].transitions.map((one) => one.id)).toEqual(["tr-1"]);
    expect(intro.masks?.map((one) => one.id)).toEqual(["mask-1"]);
    expect(intro.mediaLibrary.items.map((one) => one.id)).toEqual(["m-film", "m-song"]);
    expect(takeLibraryAsset(source, ["nothing"], "x")).toBeNull();
  });

  it("goes into an empty project on the rows that are there, in the same order", () => {
    const empty = project([track("titles", "video"), track("broll", "video"), track("main", "video"), track("dialogue", "audio"), track("music", "audio")]);
    const { project: next, items } = placeLibraryAsset(empty, intro, 2, same, ids());
    expect(next.timeline.tracks.map((one) => one.id)).toEqual(["titles", "broll", "main", "dialogue", "music"]);
    expect(next.timeline.tracks[2].clips.map((one) => [one.startTime, one.mediaId, one.trackId])).toEqual([[2, "m-film", "main"], [6, "m-film", "main"]]);
    expect(next.timeline.tracks[3].clips).toHaveLength(1);
    expect(next.textClips?.[0]).toMatchObject({ trackId: "broll", startTime: 3, text: "Say film-1" });
    const [a, b] = next.timeline.tracks[2].clips;
    expect(next.timeline.tracks[2].transitions[0]).toMatchObject({ clipAId: a.id, clipBId: b.id });
    expect(next.masks?.[0].clipId).toBe(a.id);
    expect(next.timeline.tracks[3].clips[0].metadata?.separatedFromClipId).toBe(a.id);
    expect(items.map((one) => one.kind)).toEqual(["clip", "clip", "clip", "text-clip"]);
    expect(empty.timeline.tracks[2].clips).toHaveLength(0);
  });

  it("goes in front of what is there, and twice gives different ids", () => {
    const busy = project([track("top", "video"), track("main", "video", [clip("x", "main", "m-other", 0, 60)]), track("song", "audio", [clip("y", "song", "m-song", 0, 60)])]);
    const make = ids(), once = placeLibraryAsset(busy, intro, 5, same, make).project, twice = placeLibraryAsset(once, intro, 5, same, make).project;
    expect(once.timeline.tracks.map((one) => one.clips.length)).toEqual([0, 2, 1, 1, 1]);
    expect(once.textClips?.[0].trackId).toBe(once.timeline.tracks[0].id);
    expect(once.timeline.tracks[2].id).toBe("main");
    const all = twice.timeline.tracks.flatMap((one) => one.clips.map((c) => c.id));
    expect(new Set(all).size).toBe(all.length);
    expect(twice.timeline.tracks.findIndex((one) => one.id === "main")).toBe(4);
    // Later on the same rows are free again.
    expect(placeLibraryAsset(once, intro, 30, same, make).project.timeline.tracks).toHaveLength(once.timeline.tracks.length);
  });

  it("fits a video of another size", () => {
    const small = { ...project([track("main", "video")]), settings: { ...source.settings, width: 960, height: 540 } } as Project;
    const { project: next } = placeLibraryAsset(small, intro, 0, same, ids());
    expect(next.timeline.tracks.at(-2)?.clips[0].transform.position ?? next.timeline.tracks.at(-1)?.clips[0].transform.position).toEqual({ x: 50, y: 25 });
    expect(next.textClips?.[0].style.fontSize).toBeCloseTo(DEFAULT_TEXT_STYLE.fontSize / 2);
  });

  it("brings a group along with everything inside it", () => {
    const inside = [track("in-text", "text"), track("in-video", "video", [clip("deep", "in-video", "m-other", 0, 3)])];
    const base = ensureSequences(project([track("t", "video", [clip("nest", "t", "compound:seq-9", 5, 3, { metadata: { compoundClipId: "seq-9" } })])], { textClips: [title("deep-title", "in-text", 1)] as unknown as Project["textClips"] }));
    const nested = { ...base, sequences: [...base.sequences!, { id: "seq-9", name: "Group", settings: base.settings, timeline: { tracks: inside, subtitles: [], markers: [], duration: 3 }, createdAt: 1, modifiedAt: 1 }] } as Project;
    const kept = takeLibraryAsset(nested, ["nest"], "Group")!;
    expect(kept.mediaLibrary.items.map((one) => one.id)).toEqual(["m-other"]);
    expect(kept.textClips?.[0].startTime).toBe(1);
    const { project: next } = placeLibraryAsset(project([track("main", "video")]), JSON.parse(JSON.stringify(kept)) as Project, 7, new Map([["m-other", "mine"]]), ids());
    const group = next.sequences!.find((one) => one.name === "Group")!;
    expect(group.id).not.toBe("seq-9");
    expect(next.timeline.tracks[0].clips[0].mediaId).toBe(`compound:${group.id}`);
    expect(next.compoundClips?.map((one) => one.id)).toEqual([group.id]);
    expect(group.timeline.tracks[1].clips[0].mediaId).toBe("mine");
    expect(next.textClips?.[0]).toMatchObject({ trackId: group.timeline.tracks[0].id, startTime: 1 });
  });
});
