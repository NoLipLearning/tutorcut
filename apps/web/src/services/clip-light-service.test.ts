import { describe, expect, it } from "vitest";
import type { Clip, Effect, Project } from "@openreel/core";
import { effectsNow, fitClips, newlyCentered, withFitted, type ClipLook } from "./clip-light-service";

const effect = (id: string, type: string, params: Record<string, unknown> = {}, enabled = true) => ({ id, type, params, enabled }) as Effect;
const clip = (id: string, effects: Effect[], more: Partial<Clip> = {}) => ({ id, mediaId: "film", trackId: "t", startTime: 0, duration: 4, inPoint: 2, outPoint: 6, effects, ...more }) as Clip;
const project = (...clips: Clip[]) => ({ id: "p", mediaLibrary: { items: [{ id: "film", type: "video", metadata: { duration: 60 } }, { id: "song", type: "audio", metadata: {} }] }, timeline: { tracks: [{ id: "t", clips }] } }) as unknown as Project;
const looker = (seen: ClipLook | null = { light: "0.00 0.10 0.30", person: null }) => {
  const asked: string[] = [];
  return { asked, look: async (item: { id: string }, from: number, to: number, people: boolean) => { asked.push(`${item.id} ${from}-${to} ${people}`); return seen; } };
};
const params = (p: Project, id: string) => p.timeline.tracks[0].clips.flatMap((one) => one.effects).find((one) => one.id === id)!.params as Record<string, unknown>;

describe("fitting effects to any clip", () => {
  it("looks once at a clip whose effect needs it, and at no other", async () => {
    const start = project(clip("a", [effect("1", "hyper-burn")]), clip("b", [effect("2", "blur")]), clip("c", [effect("3", "hyper-burn", {}, false)]), clip("d", [effect("4", "hyper-burn")], { mediaId: "song" })), { asked, look } = looker();
    const done = withFitted(start, await fitClips(start, look));
    expect(asked).toEqual(["film 2-6 false"]);
    expect(params(done, "1").clipLight).toBe("0.00 0.10 0.30");
    expect(done.timeline.tracks[0].clips[1]).toBe(start.timeline.tracks[0].clips[1]);
    expect((await fitClips(done, look)).size).toBe(0);
    expect(params(start, "1").clipLight).toBeUndefined();
  });
  it("keeps what it found when the clip is cut shorter, and looks again when it shows something else", async () => {
    const { look } = looker(), start = project(clip("a", [effect("1", "hyper-burn")])), done = withFitted(start, await fitClips(start, look)), own = done.timeline.tracks[0].clips[0];
    expect((await fitClips(project({ ...own, inPoint: 3, outPoint: 4 }), look)).size).toBe(0);
    expect((await fitClips(project({ ...own, inPoint: 1 }), look)).size).toBe(1);
    expect((await fitClips(project({ ...own, mediaId: "gone" }), look)).size).toBe(0);
  });
  it("gives the clip's light only to the first effect that is on, and takes it away when another moves in front", async () => {
    const { look } = looker(), start = project(clip("a", [effect("0", "brightness", {}, false), effect("1", "hyper-burn"), effect("2", "look-glow")]));
    const done = withFitted(start, await fitClips(start, look));
    expect([params(done, "1").clipLight, params(done, "2").clipLight]).toEqual(["0.00 0.10 0.30", undefined]);
    const own = done.timeline.tracks[0].clips[0], behind = project({ ...own, effects: own.effects.map((one) => (one.id === "0" ? { ...one, enabled: true } : one)) });
    expect(params(withFitted(behind, await fitClips(behind, look)), "1").clipLight).toBeUndefined();
  });
  it("measures the whole look of a clip for Match a Look, only while it is the first effect", async () => {
    const wanted: boolean[] = [], look = async (_item: unknown, _from: number, _to: number, _people: boolean, whole?: boolean) => { wanted.push(!!whole); return { light: null, person: null, look: "ab12" }; };
    const start = project(clip("a", [effect("1", "look-match")]), clip("b", [effect("0", "brightness"), effect("2", "look-match")]));
    const done = withFitted(start, await fitClips(start, look));
    expect([params(done, "1").clipLook, params(done, "2").clipLook]).toEqual(["ab12", undefined]);
    expect(wanted[0]).toBe(true);
    expect((await fitClips(done, look)).size).toBe(0);
  });
  it("says when nobody is there for an effect that belongs on a person", async () => {
    const start = project(clip("a", [effect("1", "hyper-pull", { onlyOn: "subject" })])), empty = looker(), somebody = looker({ light: null, person: { x: 0.7, y: 0.2 } });
    expect(params(withFitted(start, await fitClips(start, empty.look)), "1").nobody).toBe(true);
    expect(empty.asked).toEqual(["film 2-6 true"]);
    expect(params(withFitted(start, await fitClips(start, somebody.look)), "1").nobody).toBeUndefined();
  });
  it("puts the center of a new effect on the face, but not one that was set or came with its clip", async () => {
    const before = project(clip("a", [])), lens = effect("1", "hyper-lens"), set = effect("2", "hyper-lens", { centerX: 20 }), now = project(clip("a", [lens, set]), clip("b", [effect("3", "hyper-lens")]));
    const fresh = newlyCentered(effectsNow(before), now);
    expect(fresh).toEqual(["1"]);
    const done = withFitted(now, await fitClips(now, looker({ light: null, person: { x: 0.702, y: 0.2 } }).look, new Set(fresh)));
    expect([params(done, "1").centerX, params(done, "1").centerY, params(done, "2").centerX, params(done, "3").centerX]).toEqual([70, 20, 20, undefined]);
    expect(newlyCentered(effectsNow(before), project(clip("a", [effect("1", "hyper-lens", { fit: false })])))).toHaveLength(0);
  });
  it("leaves everything as it is when the file cannot be read", async () => {
    const start = project(clip("a", [effect("1", "hyper-burn")]));
    expect(withFitted(start, await fitClips(start, looker(null).look))).toBe(start);
  });
});
