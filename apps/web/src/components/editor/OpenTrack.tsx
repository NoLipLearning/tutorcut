import type { Clip, Project } from "@openreel/core";
import { Button } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { Crosshair } from "lucide-react";
import { useProjectStore } from "../../stores/project-store";
import { useTrackPanelStore } from "../../stores/track-panel-store";
import { useUIStore } from "../../stores/ui-store";

export const canTrack = (project: Project, clip: Clip | undefined): boolean => project.mediaLibrary.items.find((item) => item.id === clip?.mediaId)?.type === "video";

/** The button that opens the panel, for a video clip. */
export function TrackButton({ clipId }: { readonly clipId: string }) {
  const t = useT(), usable = useProjectStore((state) => canTrack(state.project, state.project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId)));
  const exporting = useUIStore((state) => state.exportState.isExporting);
  return usable ? <Button variant="secondary" size="sm" className="w-full gap-1.5" disabled={exporting} data-testid="track-something" onClick={() => useTrackPanelStore.getState().open(clipId)}><Crosshair size={13} aria-hidden />{t("Track something…")}</Button> : null;
}
