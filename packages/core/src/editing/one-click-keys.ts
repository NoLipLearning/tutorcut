import type { Keyframe, Transform } from "../types/timeline";

const EXITS = ["kf-exit-", "motion-out-"], ALL = [...EXITS, "kf-entry-", "motion-in-", "motion-emphasis-", "motion-transition-", "physics-"];

/** Keys of a one-click exit. They belong to the end of the clip and stay there when it gets longer or shorter. */
export const isExitKey = (key: { readonly id: string }): boolean => EXITS.some((prefix) => key.id.startsWith(prefix));

/** Keys that a one-click animation made, not the person. */
export const isOneClickKey = (key: { readonly id: string }): boolean => ALL.some((prefix) => key.id.startsWith(prefix));

/**
 * One-click animations end where the clip rests. When the clip is then moved, resized, turned or made see-through,
 * they come along; otherwise it would keep going back to its old place. Keys set by hand stay exactly where they are.
 */
export function carryOneClickKeys<K extends Keyframe>(keys: readonly K[] | undefined, before: Transform, after: Transform): readonly K[] | undefined {
  if (!keys?.some(isOneClickKey)) return keys;
  const moved = (axis: "x" | "y") => after.position[axis] - before.position[axis], grown = (axis: "x" | "y") => (before.scale[axis] ? after.scale[axis] / before.scale[axis] : 1);
  const next: Record<string, (value: number) => number> = {
    "position.x": (value) => value + moved("x"), "position.y": (value) => value + moved("y"),
    "scale.x": (value) => value * grown("x"), "scale.y": (value) => value * grown("y"), scale: (value) => value * grown("x"),
    rotation: (value) => value + after.rotation - before.rotation, opacity: (value) => (before.opacity ? (value * after.opacity) / before.opacity : value),
  };
  let changed = false;
  const carried = keys.map((key) => {
    if (!isOneClickKey(key) || typeof key.value !== "number" || !next[key.property]) return key;
    const value = next[key.property](key.value);
    if (value === key.value) return key;
    changed = true;
    return { ...key, value };
  });
  return changed ? carried : keys;
}
