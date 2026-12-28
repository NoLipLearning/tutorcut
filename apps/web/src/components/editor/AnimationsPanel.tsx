import { useT } from "@openreel/i18n/react";
import { ScrollArea } from "@openreel/ui";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore } from "../../stores/ui-store";
import type { ClipLike } from "../../services/clip-entry-exit-animation";
import { OpenLayers } from "./OpenLayers";
import { TrackButton } from "./OpenTrack";
import { DropTiles } from "./DropTiles";
import { InAndOutTiles } from "./InAndOutTiles";
import { resolveMotionPresetTarget } from "../../services/motion-preset-application";
import { MotionPresetsPanel, TextAnimationSection } from "./inspector";

/** One-click movements for the selected clip. Finer control stays in the properties on the right. */
export function AnimationsPanel() {
  const t = useT();
  const selected = useUIStore((s) => s.selectedItems);
  const project = useProjectStore((s) => s.project);
  const item = selected.length === 1 ? selected[0] : null;
  const isText = !!item && (project.textClips ?? []).some((clip) => clip.id === item.id);
  const media = item && project.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === item.id);
  const isSound = !!media && project.mediaLibrary.items.find((entry) => entry.id === media.mediaId)?.type === "audio";
  const moves = !!item && item.type !== "track" && !isSound && (isText || !!media || item.type.endsWith("-clip"));
  const clips = selected.filter((one) => one.type === "clip" || one.type.endsWith("-clip"));
  const target = item ? (resolveMotionPresetTarget(project, item.id)?.data as ClipLike | undefined) : undefined;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-3 pb-3">
          {(moves || clips.length > 1) && <><InAndOutTiles clip={target} /><DropTiles key={clips.map((one) => one.id).join()} clips={clips.map((one) => resolveMotionPresetTarget(project, one.id)?.data)} /></>}
          {clips.length > 1 ? null : !moves || !item ? (
            <p className="simple-hint" role="status">{t("Click a clip on the timeline, then pick a movement for it here.")}</p>
          ) : isText ? (
            <TextAnimationSection key={item.id} clipId={item.id} />
          ) : (
            <MotionPresetsPanel key={item.id} clipId={item.id} />
          )}
        </div>
      </ScrollArea>
      {media && <div className="px-3 pb-3"><TrackButton clipId={media.id} /></div>}
      <OpenLayers clipId={media?.id} add />
    </div>
  );
}
