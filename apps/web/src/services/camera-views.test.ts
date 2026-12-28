import "../test/install-local-storage-mock";
import { beforeEach, describe, expect, it } from "vitest";
import { TitleEngine } from "@openreel/core";
import { PRO_EFFECT_SPECS } from "@openreel/core/video/pro-effects";
import { useEngineStore } from "../stores/engine-store";
import { useProjectStore } from "../stores/project-store";
import { addCameraView, CAMERA_VIEWS } from "./camera-views";

beforeEach(() => {
  useEngineStore.setState({ titleEngine: new TitleEngine() });
  useProjectStore.getState().createNewProject("Camera views");
});
const clip = { id: "shot", mediaId: "m", trackId: "", startTime: 1, duration: 4, inPoint: 0, outPoint: 4, effects: [], audioEffects: [], transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, opacity: 1, anchor: { x: 0.5, y: 0.5 } }, volume: 1, keyframes: [] };

describe("camera views", () => {
  it("puts the effect on the shot under the playhead and its titles over the whole shot, in one step", async () => {
    const { project } = useProjectStore.getState(), track = project.timeline.tracks.find((one) => one.type === "video")!;
    useProjectStore.setState({ project: { ...project, timeline: { ...project.timeline, tracks: project.timeline.tracks.map((one) => (one.id === track.id ? { ...one, clips: [{ ...clip, trackId: track.id } as never] } : one)) } } });
    for (const view of CAMERA_VIEWS) {
      const before = useProjectStore.getState().getFullProject(), steps = useProjectStore.getState().actionHistory.getUndoStackSize();
      const made = await addCameraView(view.id, 2);
      const after = useProjectStore.getState().getFullProject(), shot = after.timeline.tracks.flatMap((one) => one.clips).find((one) => one.id === "shot")!;
      expect(shot.effects.map((effect) => effect.type), view.id).toEqual(view.effects.map((effect) => effect.type));
      expect(made).toHaveLength(view.texts.length);
      for (const { id } of made) {
        const title = after.textClips!.find((one) => one.id === id)!;
        expect([title.startTime, title.duration], view.id).toEqual([1, 4]);
        expect(title.transform.position.x).toBeGreaterThan(0);
        expect(title.transform.position.x).toBeLessThan(1);
      }
      expect(useProjectStore.getState().actionHistory.getUndoStackSize()).toBe(steps + 1);
      await useProjectStore.getState().undo();
      expect(useProjectStore.getState().project.timeline.tracks).toEqual(before.timeline.tracks);
      expect(useProjectStore.getState().project.textClips).toEqual(before.textClips);
    }
  });
  it("adds only the titles where there is no shot", async () => {
    await addCameraView("security", 3, new Date(2027, 0, 5, 9, 4, 7));
    const { textClips } = useProjectStore.getState().project;
    expect(textClips!.map((one) => one.text)).toEqual(["CAM 02  ENTRANCE", "2027-01-05  09:04:07"]);
    expect(textClips!.every((one) => one.startTime === 3 && one.duration === 5)).toBe(true);
  });
  it("only uses settings its effects have", () => {
    for (const view of CAMERA_VIEWS) for (const { type, params } of view.effects) for (const key of Object.keys(params)) expect(PRO_EFFECT_SPECS[type].params.map((one) => one.key), `${view.id} ${key}`).toContain(key);
  });
});
