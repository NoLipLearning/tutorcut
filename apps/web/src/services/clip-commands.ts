import { captureProperties, planHoldFrameAt, planPasteProperties, planStitch, type CopiedProperties, type TimelineToolPlan } from "@openreel/core";
import { translateNow } from "@openreel/i18n/translate";
import { v4 as uuidv4 } from "uuid";
import { create } from "zustand";
import { useEditorWorkspaceStore } from "../stores/editor-workspace-store";
import { toast } from "../stores/notification-store";
import { useProjectStore } from "../stores/project-store";
import { useTimelineStore } from "../stores/timeline-store";
import { useUIStore } from "../stores/ui-store";
import { getLinkedTimelineSelection } from "../utils/linked-timeline-selection";
import { settleMagneticTracks } from "./magnetic-tracks";

/** The everyday clip commands of the simple screen: stitch, extend frame, copy and paste properties, magnetic tracks. */
const HOLD_SECONDS = 1;

/** The clicked item, or everything selected when it is part of the selection. Linked sound comes along. */
function targets(clickedId?: string): string[] {
  const selected = useUIStore.getState().selectedItems.map((item) => item.id);
  const ids = clickedId && !selected.includes(clickedId) ? [clickedId] : selected;
  return getLinkedTimelineSelection(useProjectStore.getState().project, ids, useEditorWorkspaceStore.getState().linkedSelection);
}

function apply<T extends TimelineToolPlan>(title: string, build: () => T): T | null {
  try {
    const plan = build();
    const result = useProjectStore.getState().commitTimelineToolEdit(plan);
    if (result.success) return plan;
    toast.warning(title, result.error?.message);
  } catch (error) {
    toast.warning(title, error instanceof Error ? error.message : translateNow("Please try again."));
  }
  return null;
}

export function stitchClips(clickedId?: string): void {
  const title = translateNow("Stitch");
  const plan = apply(title, () => planStitch(useProjectStore.getState().getFullProject(), targets(clickedId), uuidv4()));
  if (!plan) return;
  const gone = new Set(plan.edits.filter((edit) => !edit.after).map((edit) => edit.before?.id));
  const ui = useUIStore.getState();
  if (gone.size) ui.selectMultiple(ui.selectedItems.filter((item) => !gone.has(item.id)));
  if (plan.grouped) toast.info(title, translateNow("Pieces with something cut out between them were grouped, so they move and delete together."));
}

export function extendFrameAtPlayhead(clickedId?: string): void {
  const time = useTimelineStore.getState().playheadPosition;
  apply(translateNow("Extend frame"), () => {
    const project = useProjectStore.getState().getFullProject();
    let ids = targets(clickedId);
    if (!ids.length) {
      // Nothing selected: the clip you see at the playhead.
      const top = project.timeline.tracks.find((track) => track.type !== "audio" && !track.hidden && !track.locked && track.clips.some((clip) => time >= clip.startTime && time < clip.startTime + clip.duration));
      const clip = top?.clips.find((item) => time >= item.startTime && time < item.startTime + item.duration);
      if (clip) ids = getLinkedTimelineSelection(project, [clip.id], true);
    }
    return planHoldFrameAt(project, ids, time, HOLD_SECONDS, uuidv4());
  });
}

export const useCopiedProperties = create<{ copied: CopiedProperties | null }>(() => ({ copied: null }));

export function copyProperties(clickedId?: string): void {
  const primary = clickedId ?? useUIStore.getState().selectedItems[0]?.id;
  const project = useProjectStore.getState().getFullProject();
  const copied = primary ? captureProperties(project, getLinkedTimelineSelection(project, [primary], useEditorWorkspaceStore.getState().linkedSelection)) : null;
  if (!copied) {
    toast.warning(translateNow("Copy properties"), translateNow("Select something on the timeline first."));
    return;
  }
  useCopiedProperties.setState({ copied });
  toast.success(translateNow("Properties copied"), translateNow("Select other items and paste the properties onto them."));
}

export function pasteProperties(clickedId?: string): void {
  const { copied } = useCopiedProperties.getState();
  const title = translateNow("Paste properties");
  if (!copied) {
    toast.warning(title, translateNow("Copy the properties of something first."));
    return;
  }
  const ids = targets(clickedId);
  if (!ids.length) {
    toast.warning(title, translateNow("Select something on the timeline first."));
    return;
  }
  apply(title, () => planPasteProperties(useProjectStore.getState().getFullProject(), copied, ids, uuidv4));
}

/** The magnet on a track. Switching it on closes the gaps that are there, in the same undo step. */
export async function toggleTrackMagnetic(trackId: string): Promise<void> {
  const store = useProjectStore.getState();
  const track = store.project.timeline.tracks.find((item) => item.id === trackId);
  if (!track) return;
  const result = await store.setTrackMagnetic(trackId, !track.magnetic);
  if (!result.success) toast.warning(translateNow("Magnetic track"), result.error?.message);
  else settleMagneticTracks();
}
