import { MagneticTrackBlockedError, planMagneticLayout, type ActionResult, type Project } from "@openreel/core";
import { translateNow } from "@openreel/i18n/translate";
import { useProjectStore } from "../stores/project-store";
import { toast } from "../stores/notification-store";

/**
 * Keeps magnetic tracks closed up after any edit, whichever button, drag, shortcut or tool made it. The moves join the
 * undo step of the edit that caused them, so one Undo takes back both.
 */
/** The state a blocked track was left in, so that the same message is shown once. */
let blockedAt: Project["timeline"]["tracks"] | null = null;

export function settleMagneticTracks(): void {
  const { hasOpenProject, project, actionHistory } = useProjectStore.getState();
  if (!hasOpenProject || actionHistory.isGrouping() || actionHistory.canRedo()) return;
  for (const { id, magnetic } of project.timeline.tracks) {
    if (!magnetic) continue;
    try {
      const store = useProjectStore.getState();
      const plan = planMagneticLayout(store.getFullProject(), id);
      if (plan.edits.length) actionHistory.joinLast(() => store.commitTimelineToolEdit(plan));
    } catch (error) {
      if (!(error instanceof MagneticTrackBlockedError)) throw error;
      const { tracks } = useProjectStore.getState().project.timeline;
      if (blockedAt !== tracks) toast.warning(translateNow("The magnet left a gap"), error.message);
      blockedAt = tracks;
    }
  }
}

/** After a drag, before its undo step closes: put the dropped clips in order on every magnetic track they landed on. */
export function settleMagneticDrop(origins: ReadonlyMap<string, { trackId: string; startTime: number }>): ActionResult | null {
  const { tracks } = useProjectStore.getState().project.timeline;
  let result: ActionResult | null = null;
  for (const track of tracks) {
    if (!track.magnetic) continue;
    const movedIds = track.clips
      .filter((clip) => {
        const origin = origins.get(clip.id);
        return !origin || origin.trackId !== track.id || Math.abs(origin.startTime - clip.startTime) > 1e-6;
      })
      .map((clip) => clip.id);
    if (!movedIds.length) continue;
    const store = useProjectStore.getState();
    result = store.commitTimelineToolEdit(planMagneticLayout(store.getFullProject(), track.id, { movedIds, label: "Move clips" }));
    if (!result.success) return result;
  }
  return result;
}

export function watchMagneticTracks(): () => void {
  let changed = false;
  let queued = false;
  return useProjectStore.subscribe((state, previous) => {
    // Some edits change the old project object as well, so comparing its parts would miss them.
    if (state.project !== previous.project) changed = state.project.id === previous.project.id;
    if (!changed || queued || !state.project.timeline.tracks.some((track) => track.magnetic) || state.actionHistory.isGrouping()) return;
    queued = true;
    // After the edit has finished publishing itself.
    queueMicrotask(() => {
      queued = false;
      if (useProjectStore.getState().actionHistory.isGrouping()) return;
      changed = false;
      settleMagneticTracks();
    });
  });
}
