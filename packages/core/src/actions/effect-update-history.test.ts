import { describe, expect, it } from "vitest";
import { ActionExecutor } from "./action-executor";
import type { Action, Project } from "../types";

function fixture() {
  const transform = { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, anchor: { x: 0.5, y: 0.5 }, rotation: 0, opacity: 1 };
  const project = {
    id: "project", name: "Light", createdAt: 0, modifiedAt: 0,
    settings: { width: 640, height: 360, frameRate: 30, sampleRate: 48000, channels: 2 },
    mediaLibrary: { items: [] },
    timeline: { duration: 2, subtitles: [], markers: [], tracks: [{
      id: "track", name: "Video", type: "video", hidden: false, muted: false, solo: false, locked: false, transitions: [],
      clips: [{ id: "clip", mediaId: "source", trackId: "track", startTime: 0, duration: 2, inPoint: 0, outPoint: 2, volume: 1, audioEffects: [], keyframes: [], transform,
        effects: [{ id: "light", type: "hyper-detail-light", enabled: true, params: { power: 2 } }] }],
    }] },
  } satisfies Project;
  return { project: project as Project, executor: new ActionExecutor() };
}
const params = (project: Project) => project.timeline.tracks[0].clips[0].effects[0].params;

describe("undo of an effect setting", () => {
  it("removes a setting the edit added, and redo brings it back", async () => {
    const { project, executor } = fixture();
    const action = { id: "a", timestamp: 1, type: "effect/update", params: { clipId: "clip", effectId: "light", params: { move: "own", power: 3 } } } as unknown as Action;
    expect((await executor.execute(action, project)).success).toBe(true);
    expect(params(project)).toEqual({ power: 3, move: "own" });
    expect((await executor.undo(project)).success).toBe(true);
    expect(params(project)).toEqual({ power: 2 });
    expect((await executor.redo(project)).success).toBe(true);
    expect(params(project)).toEqual({ power: 3, move: "own" });
  });
});
