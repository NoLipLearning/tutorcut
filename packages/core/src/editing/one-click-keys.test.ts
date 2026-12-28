import { describe, expect, it } from "vitest";
import type { Keyframe, Transform } from "../types/timeline";
import { carryOneClickKeys, isExitKey, isOneClickKey } from "./one-click-keys";

const at = (x: number, scale = 1, opacity = 1): Transform => ({ position: { x, y: 0.5 }, scale: { x: scale, y: scale }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity }) as Transform;
const key = (id: string, property: string, value: number): Keyframe => ({ id, property, value, time: 0, easing: "linear" }) as Keyframe;

describe("one-click keys", () => {
  it("knows its own keys and those of an exit", () => {
    expect(isOneClickKey({ id: "kf-entry-1" })).toBe(true);
    expect(isOneClickKey({ id: "motion-in-1" })).toBe(true);
    expect(isOneClickKey({ id: "by-hand" })).toBe(false);
    expect(isExitKey({ id: "motion-out-2" })).toBe(true);
    expect(isExitKey({ id: "kf-entry-1" })).toBe(false);
  });

  it("brings them along when the clip is moved, resized or made see-through, and leaves keys set by hand", () => {
    const keys = [key("kf-entry-a", "position.x", -0.5), key("kf-entry-b", "position.x", 0.5), key("kf-exit-c", "scale.x", 0.5), key("kf-exit-d", "opacity", 1), key("kf-entry-e", "opacity", 0), key("hand", "position.x", 0.5)];
    const carried = carryOneClickKeys(keys, at(0.5), at(0.7, 2, 0.5))!;
    expect(carried.map((one) => Number((one.value as number).toFixed(4)))).toEqual([-0.3, 0.7, 1, 0.5, 0, 0.5]);
    expect(carried[5]).toBe(keys[5]);
  });

  it("gives back the same list when there is nothing to carry", () => {
    const hand = [key("hand", "position.x", 0.5)], own = [key("kf-entry-a", "position.x", 0.5)];
    expect(carryOneClickKeys(hand, at(0), at(1))).toBe(hand);
    expect(carryOneClickKeys(own, at(1), at(1))).toBe(own);
    expect(carryOneClickKeys(undefined, at(0), at(1))).toBeUndefined();
  });
});
