import type { ReactNode } from "react";
import { ClipboardPaste, Copy, Magnet, Redo2, Scissors, SquareSplitHorizontal, Trash2, Undo2, ZoomIn, ZoomOut } from "lucide-react";
import { Button, Slider } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { keyboardShortcuts } from "../../services/keyboard-shortcuts";
import { useTimelineStore } from "../../stores/timeline-store";

/** 74 -> "1:14", 3674 -> "1:01:14". */
export function clockTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds + 1e-6));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

function Clock({ duration }: { duration: number }) {
  const t = useT();
  // The label changes once a second, so playback does not redraw it for every frame.
  const now = useTimelineStore((state) => clockTime(state.playheadPosition));
  return <p className="simple-clock"><strong>{now}</strong> {t("of {duration}", { duration: clockTime(duration) })}</p>;
}

export function SimpleTimelineToolbar({ duration, canUndo, canRedo, canEdit, snapping, onToggleSnap, zoom, minZoom, maxZoom, onZoom, onZoomIn, onZoomOut, onUndo, onRedo, onSplit, onDelete }: {
  duration: number;
  canUndo: boolean;
  canRedo: boolean;
  /** Something on the timeline is selected and not locked. */
  canEdit: boolean;
  snapping: boolean;
  onToggleSnap: () => void;
  zoom: number;
  minZoom: number;
  maxZoom: number;
  onZoom: (zoom: number) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSplit: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const run = (id: string) => () => { keyboardShortcuts.runCommand(id); };
  const tool = (label: string, icon: ReactNode, onClick: () => void, disabled = false, pressed?: boolean) => (
    <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>{icon}</Button>
  );
  // Zoom feels even when each step multiplies: the slider moves over the logarithm.
  const low = Math.log(minZoom);
  const span = Math.log(maxZoom) - low;
  return (
    <div className="simple-timeline-toolbar">
      <div>
        {tool(t("Undo"), <Undo2 aria-hidden />, onUndo, !canUndo)}
        {tool(t("Redo"), <Redo2 aria-hidden />, onRedo, !canRedo)}
        <span className="simple-divider" />
        {tool(t("Cut"), <Scissors aria-hidden />, run("editing.cut"), !canEdit)}
        {tool(t("Copy"), <Copy aria-hidden />, run("editing.copy"), !canEdit)}
        {tool(t("Paste"), <ClipboardPaste aria-hidden />, run("editing.paste"))}
        {tool(t("Split at playhead"), <SquareSplitHorizontal aria-hidden />, onSplit, duration <= 0)}
        {tool(t("Delete"), <Trash2 aria-hidden />, onDelete, !canEdit)}
      </div>
      <Clock duration={duration} />
      <div>
        {tool(snapping ? t("Snapping is on") : t("Snapping is off"), <Magnet aria-hidden />, onToggleSnap, false, snapping)}
        <span className="simple-divider" />
        {tool(t("Zoom out"), <ZoomOut aria-hidden />, onZoomOut)}
        <Slider aria-label={t("Timeline zoom")} className="simple-zoom" min={0} max={100} step={0.5}
          value={[((Math.log(zoom) - low) / span) * 100]} onValueChange={([value]) => onZoom(Math.exp(low + (value / 100) * span))} />
        {tool(t("Zoom in"), <ZoomIn aria-hidden />, onZoomIn)}
        <Button type="button" variant="ghost" className="simple-fit" title={t("Show the whole video")} onClick={run("timeline.fitTimeline")}>{t("Fit")}</Button>
      </div>
    </div>
  );
}
