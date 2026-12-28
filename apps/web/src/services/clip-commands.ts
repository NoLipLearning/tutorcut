import { captureProperties, planFreezePhoto, planHoldFrameAt, PRO_EFFECT_DEFAULTS, planPasteProperties, planStitch, type CopiedProperties, type Project, type TimelineToolPlan } from "@openreel/core";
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
const PHOTO_SECONDS = 2;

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

/** The clicked or selected clips, or else the one you see at the playhead. */
function atPlayhead(project: Project, time: number, clickedId?: string): string[] {
  const ids = targets(clickedId);
  if (ids.length) return ids;
  const top = project.timeline.tracks.find((track) => track.type !== "audio" && !track.hidden && !track.locked && track.clips.some((clip) => time >= clip.startTime && time < clip.startTime + clip.duration));
  const clip = top?.clips.find((item) => time >= item.startTime && time < item.startTime + item.duration);
  return clip ? getLinkedTimelineSelection(project, [clip.id], true) : [];
}

export function extendFrameAtPlayhead(clickedId?: string): void {
  const time = useTimelineStore.getState().playheadPosition;
  apply(translateNow("Extend frame"), () => {
    const project = useProjectStore.getState().getFullProject();
    return planHoldFrameAt(project, atPlayhead(project, time, clickedId), time, HOLD_SECONDS, uuidv4());
  });
}

/** The frame at the playhead becomes a printed photo for two seconds, then the video goes on. */
export function freezeAsPhoto(clickedId?: string): void {
  const time = useTimelineStore.getState().playheadPosition;
  const plan = apply(translateNow("Freeze as photo"), () => {
    const project = useProjectStore.getState().getFullProject();
    return planFreezePhoto(project, atPlayhead(project, time, clickedId), time, PHOTO_SECONDS, uuidv4(), { id: `fx-${uuidv4()}`, type: "look-photo", enabled: true, params: { ...PRO_EFFECT_DEFAULTS["look-photo"] } });
  });
  // Its settings are what one wants to change next.
  const photo = plan && useProjectStore.getState().project.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.startTime >= time - 0.1 && clip.startTime <= time + 0.1 && clip.effects.at(-1)?.type === "look-photo");
  if (photo) useUIStore.getState().select({ type: "clip", id: photo.id, trackId: photo.trackId });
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
