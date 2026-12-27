import { planReplaceMedia } from "@openreel/core";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { create } from "zustand";
import { toast } from "../../../stores/notification-store";
import { useProjectStore } from "../../../stores/project-store";

interface PendingDrop {
  clipId: string;
  trackId: string;
  mediaId: string;
  time: number;
  x: number;
  y: number;
}

const usePendingDrop = create<{ drop: PendingDrop | null }>(() => ({ drop: null }));
export const askReplaceOrAdd = (drop: PendingDrop): void => usePendingDrop.setState({ drop });

/** Media dropped on a clip of the simple screen: take the clip's place, or go on a track of its own. */
export function ReplaceDropMenu() {
  const t = useT();
  const drop = usePendingDrop((state) => state.drop);
  if (!drop) return null;
  const replace = () => {
    const store = useProjectStore.getState();
    const media = store.getMediaItem(drop.mediaId);
    if (!media) return;
    try {
      const result = store.commitTimelineToolEdit(planReplaceMedia(store.getFullProject(), drop.clipId, media));
      if (!result.success) toast.warning(t("Replace"), result.error?.message);
    } catch (error) {
      toast.warning(t("Replace"), error instanceof Error ? error.message : t("Please try again."));
    }
  };
  const add = () => void useProjectStore.getState().placeMediaClip(drop.mediaId, drop.trackId, drop.time);
  return (
    <DropdownMenu open onOpenChange={(open) => { if (!open) usePendingDrop.setState({ drop: null }); }}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="fixed size-0" style={{ left: drop.x, top: drop.y }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" data-testid="replace-drop-menu">
        <DropdownMenuItem onSelect={replace}>{t("Replace this clip")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={add}>{t("Add to the timeline")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
