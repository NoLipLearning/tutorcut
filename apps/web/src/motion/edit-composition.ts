import type { ActionResult, MotionComposition } from "@openreel/core";
import { useProjectStore } from "../stores/project-store";

let held = false;
let gesture: { readonly before: MotionComposition; after: MotionComposition } | null = null;

/** The layers window says when a pointer goes down in it, so a dragged slider becomes one undo step instead of one for every pixel. */
export function holdPointer(): void {
  if (held) return;
  held = true;
  const release = () => {
    held = false;
    window.removeEventListener("pointerup", release);
    window.removeEventListener("pointercancel", release);
    const done = gesture;
    gesture = null;
    if (done) void useProjectStore.getState().commitMotionCompositionGesture(done.before, done.after);
  };
  // Bubbling, on the window: the slider's own last change comes first.
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", release);
}

/** Saves a change to a composition: shown at once while something is being dragged, and kept when it is let go. */
export async function editComposition(next: MotionComposition): Promise<ActionResult> {
  const store = useProjectStore.getState(), before = store.project.motionCompositions?.find((one) => one.id === next.id);
  if (!held || !before || (gesture && gesture.before.id !== next.id)) return store.upsertMotionComposition(next);
  gesture = { before: gesture?.before ?? before, after: next };
  store.updateMotionCompositionPreview(next);
  return { success: true };
}
