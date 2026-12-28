import { describe, expect, it } from "vitest";
import { TITLE_3D_MOVES, title3DPose, title3DSettings } from "./title-3d";
import type { TextClip } from "./types";

const REST = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
describe("3D title movements", () => {
  it.each(TITLE_3D_MOVES)("%s is smooth and in front of the camera for short and long clips", (move) => {
    for (const long of [0.2, 1, 5, 60]) for (let i = 0; i <= 400; i++) {
      const pose = title3DPose(move, (i / 400) * long, long);
      for (const value of Object.values(pose)) expect(Number.isFinite(value)).toBe(true);
      // Only the flight through the letters goes past the lens.
      if (move !== "fly-through") expect(pose.z).toBeLessThan(0.97);
    }
  });
  it("entrances end facing the camera", () => {
    for (const move of ["fly-in", "stand-up", "spin", "slam"] as const) {
      const start = title3DPose(move, 0, 5), later = title3DPose(move, 1.6, 5);
      expect(Math.abs(start.z) + Math.abs(start.rx) + Math.abs(start.ry), move).toBeGreaterThan(0.5);
      for (const turn of [later.rx, later.ry, later.rz]) expect(Math.abs(turn), move).toBeLessThan(6);
      expect(Math.abs(later.z), move).toBeLessThan(0.05);
    }
  });
  it("stands still when asked to, and outside of the clip it keeps the end poses", () => {
    expect(title3DPose("still", 1, 5)).toEqual(REST);
    expect(title3DPose("orbit", -1, 5)).toEqual(title3DPose("orbit", 0, 5));
    expect(title3DPose("orbit", 9, 5)).toEqual(title3DPose("orbit", 5, 5));
  });
  it("picks a depth for the size of the letters and keeps the chosen movement", () => {
    const clip = { style: { fontSize: 200 }, text3d: { enabled: false, move: "spin" } } as unknown as TextClip;
    expect(title3DSettings(clip, "gold")).toMatchObject({ enabled: true, look: "gold", move: "spin", depth: 52 });
    expect(title3DSettings({ ...clip, text3d: undefined }, "gold").move).toBe("sway");
  });
});
