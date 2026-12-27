import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { sceneOfClip, type MotionComposition } from "@openreel/core";
import { Button, Input } from "@openreel/ui";
import { ArrowLeft, Diamond, Layers, Library, MoveHorizontal, Radar, Redo2, SlidersHorizontal, Undo2 } from "lucide-react";
import { useT } from "@openreel/i18n/react";
import { useProjectStore } from "../stores/project-store";
import { useLayersWindowStore } from "../stores/layers-window-store";
import { useTimelineStore } from "../stores/timeline-store";
import { toast } from "../stores/notification-store";
import { AnimationPresetsPanel } from "./components/AnimationPresetsPanel";
import { AssetPanel } from "./components/AssetPanel";
import { DeformPanel } from "./components/DeformPanel";
import { EffectsPanel } from "./components/EffectsPanel";
import { GraphEditorPanel } from "./components/GraphEditorPanel";
import { LayerPanel } from "./components/LayerPanel";
import { MasksPanel } from "./components/MasksPanel";
import { MotionSyncPanel } from "./components/MotionSyncPanel";
import { MotionTimeline } from "./components/MotionTimeline";
import { MotionToolRail } from "./components/MotionToolRail";
import { MotionTrackingPanel } from "./components/MotionTrackingPanel";
import { PropertiesPanel } from "./components/PropertiesPanel";
import { StageCanvas } from "./components/StageCanvas";
import { VariablesPanel } from "./components/VariablesPanel";
import { holdPointer } from "./edit-composition";
import { useMotionAudioPlayback } from "./hooks/use-motion-audio-playback";
import { useMotionPlayback } from "./hooks/use-motion-playback";
import { useMotionStore, type MotionRightTab } from "./stores/motion-store";

type Panel = readonly [id: MotionRightTab, label: string, render: (composition: MotionComposition) => ReactNode];

const GROUPS: ReadonlyArray<{ readonly label: string; readonly icon: typeof Layers; readonly panels: readonly Panel[] }> = [
  { label: "Edit", icon: SlidersHorizontal, panels: [
    ["properties", "Properties", (composition) => <PropertiesPanel composition={composition} embedded />],
    ["effects", "Effects", (composition) => <EffectsPanel composition={composition} embedded />],
    ["masks", "Masks", (composition) => <MasksPanel composition={composition} embedded />],
  ] },
  { label: "Animate", icon: Diamond, panels: [
    ["presets", "Presets", (composition) => <AnimationPresetsPanel composition={composition} embedded />],
    ["graph", "Curves", (composition) => <GraphEditorPanel composition={composition} embedded />],
    ["deform", "Deform", (composition) => <DeformPanel composition={composition} embedded />],
    ["sync", "Sync", (composition) => <MotionSyncPanel composition={composition} embedded />],
  ] },
  { label: "Track", icon: Radar, panels: [
    ["tracker", "Tracking", (composition) => <MotionTrackingPanel composition={composition} embedded />],
    ["variables", "Variables", (composition) => <VariablesPanel composition={composition} embedded />],
  ] },
];

const SIZES = { left: [300, 240, 520], right: [320, 280, 520], bottom: [300, 180, 640] } as const;
type Side = keyof typeof SIZES;
const clampSize = (side: Side, value: number) => Math.min(SIZES[side][2], Math.max(SIZES[side][1], value));

/** One size that is dragged (or nudged with the arrow keys) and remembered. Double-click puts it back. */
function useSize(side: Side, label: string) {
  const key = `tutorcut.layers.${side}`;
  const [size, setSize] = useState(() => { const stored = Number(localStorage.getItem(key)); return stored > 0 ? clampSize(side, stored) : SIZES[side][0]; });
  const latest = useRef(size);
  latest.current = size;
  const vertical = side === "bottom", sign = side === "left" ? 1 : -1;
  const set = (value: number) => { const next = clampSize(side, value); setSize(next); localStorage.setItem(key, String(Math.round(next))); };
  const handle = (
    <div role="separator" aria-label={label} aria-orientation={vertical ? "horizontal" : "vertical"} aria-valuemin={SIZES[side][1]} aria-valuemax={SIZES[side][2]} aria-valuenow={Math.round(size)} tabIndex={0}
      className={`group/h grid shrink-0 touch-none place-items-center outline-none focus-visible:bg-accent/30 ${vertical ? "h-2 cursor-row-resize" : "w-2 cursor-col-resize"}`}
      onDoubleClick={() => set(SIZES[side][0])}
      onKeyDown={(event: KeyboardEvent) => {
        const step = { ArrowRight: vertical ? 0 : 24, ArrowLeft: vertical ? 0 : -24, ArrowUp: vertical ? -24 : 0, ArrowDown: vertical ? 24 : 0 }[event.key];
        if (step) { event.preventDefault(); event.stopPropagation(); set(latest.current + sign * step); }
      }}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        const from = vertical ? event.clientY : event.clientX, start = latest.current, target = event.currentTarget;
        target.setPointerCapture(event.pointerId);
        const move = (now: globalThis.PointerEvent) => set(start + sign * ((vertical ? now.clientY : now.clientX) - from));
        const end = () => { target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", end); target.removeEventListener("pointercancel", end); };
        target.addEventListener("pointermove", move); target.addEventListener("pointerup", end); target.addEventListener("pointercancel", end);
      }}>
      <span className={`rounded-full bg-transparent transition-colors group-hover/h:bg-accent/50 ${vertical ? "h-1 w-12" : "h-12 w-1"}`} />
    </div>
  );
  return { size, handle };
}

/** The layers of one clip: stage, layer list, keys and curves, effects, masks and tracking. Covers the editor until it is closed. */
export function LayersWindow({ clipId }: { readonly clipId: string }) {
  const t = useT(), root = useRef<HTMLDivElement>(null);
  const project = useProjectStore((state) => state.project), close = useLayersWindowStore((state) => state.close);
  const clip = useMemo(() => project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId), [project.timeline.tracks, clipId]);
  const own = clip ? sceneOfClip(project, clip)?.composition : undefined, ownId = own?.id;
  const activeId = useMotionStore((state) => state.activeCompositionId), stack = useMotionStore((state) => state.compositionNavigationStack);
  const setActive = useMotionStore((state) => state.setActiveCompositionId), back = useMotionStore((state) => state.goBackComposition);
  const leftTab = useMotionStore((state) => state.leftTab), setLeftTab = useMotionStore((state) => state.setLeftTab);
  const rightTab = useMotionStore((state) => state.rightTab), setRightTab = useMotionStore((state) => state.setRightTab);
  const autoKeyframe = useMotionStore((state) => state.autoKeyframe), setAutoKeyframe = useMotionStore((state) => state.setAutoKeyframe);
  const columns = useMotionStore((state) => state.timelineColumnMode), setColumns = useMotionStore((state) => state.setTimelineColumnMode);
  const selected = useMotionStore((state) => state.selectedLayerIds);
  const undo = useProjectStore((state) => state.undo), redo = useProjectStore((state) => state.redo), upsert = useProjectStore((state) => state.upsertMotionComposition);
  const canUndo = useProjectStore((state) => state.canUndo()), canRedo = useProjectStore((state) => state.canRedo());
  const composition = (project.motionCompositions ?? []).find((one) => one.id === activeId) ?? own ?? null;
  const left = useSize("left", t("Resize the layer list")), right = useSize("right", t("Resize the controls")), bottom = useSize("bottom", t("Resize the timeline"));

  useEffect(() => {
    if (!ownId) return;
    setActive(ownId);
    const now = useTimelineStore.getState().playheadPosition, project = useProjectStore.getState().project;
    const shown = project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId), length = project.motionCompositions?.find((one) => one.id === ownId)?.duration ?? 0;
    // Start on the picture that the editor was showing.
    if (shown && now >= shown.startTime && now < shown.startTime + shown.duration) useMotionStore.getState().setPlayhead(Math.max(0, Math.min(length, shown.inPoint + (now - shown.startTime) * Math.abs(shown.speed ?? 1))));
    return () => useMotionStore.getState().pause();
  }, [ownId, clipId, setActive]);
  // Undo can take the layers away again (or the clip itself): then there is nothing left to show here.
  useEffect(() => { if (!ownId) close(); }, [ownId, close]);
  useEffect(() => {
    const before = document.activeElement;
    root.current?.focus();
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus(); };
  }, []);
  useEffect(() => { const hook = (window as { __openreelE2E?: { layers?: unknown } }).__openreelE2E; if (hook) hook.layers = useMotionStore; }, []);
  useMotionPlayback(composition);
  useMotionAudioPlayback(composition);

  const done = useCallback(() => {
    if (useMotionStore.getState().compositionNavigationStack.length) back(); else close();
  }, [back, close]);
  const history = async (step: typeof undo, title: string) => {
    const result = await step();
    if (!result.success) toast.warning(t(title), result.error?.message ? t(result.error.message) : undefined);
  };
  if (!composition || !own) return null;

  const group = GROUPS.find((one) => one.panels.some(([id]) => id === rightTab)) ?? GROUPS[0], panel = group.panels.find(([id]) => id === rightTab) ?? group.panels[0];
  const layer = selected.length === 1 ? composition.layers.find((one) => one.id === selected[0]) : undefined;
  const shownLength = clip ? Math.max(clip.outPoint, clip.inPoint + clip.duration * Math.abs(clip.speed ?? 1)) : 0;
  const tab = (active: boolean) => `h-7 flex-1 gap-1.5 px-2 text-xs ${active ? "bg-bg-3 text-fg" : "text-fg-3"}`;
  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={t("Layers")} tabIndex={-1} data-editor-shortcuts="off" onPointerDownCapture={holdPointer} className="layers-window absolute inset-0 z-[150] flex flex-col overflow-hidden bg-bg text-fg outline-none">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-bg-1 px-3">
        <Button variant="ghost" size="sm" className="gap-1.5" onClick={done}><ArrowLeft size={15} aria-hidden />{stack.length ? t("Back") : t("Back to timeline")}</Button>
        <Input key={`${composition.id}:${composition.name}`} aria-label={t("Name")} defaultValue={composition.name} className="mx-auto h-7 max-w-64 border-transparent bg-transparent text-center text-[13px] font-semibold hover:border-border"
          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
          onBlur={(event) => { const name = event.currentTarget.value.trim(); if (name && name !== composition.name) void upsert({ ...composition, name }); }} />
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Undo")} title={t("Undo")} disabled={!canUndo} onClick={() => void history(undo, "Undo")}><Undo2 size={15} aria-hidden /></Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Redo")} title={t("Redo")} disabled={!canRedo} onClick={() => void history(redo, "Redo")}><Redo2 size={15} aria-hidden /></Button>
        <Button size="sm" onClick={close}>{t("Done")}</Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <MotionToolRail />
        <aside className="flex min-h-0 shrink-0 flex-col border-r border-border bg-bg-1" style={{ width: left.size }}>
          <div role="tablist" aria-label={t("Layers and media")} className="flex shrink-0 gap-1 border-b border-border p-1.5">
            <Button role="tab" aria-selected={leftTab === "layers"} variant="ghost" className={tab(leftTab === "layers")} onClick={() => setLeftTab("layers")}><Layers size={13} aria-hidden />{t("Layers")}</Button>
            <Button role="tab" aria-selected={leftTab === "assets"} variant="ghost" className={tab(leftTab === "assets")} onClick={() => setLeftTab("assets")}><Library size={13} aria-hidden />{t("Media")}</Button>
          </div>
          <div className="min-h-0 flex-1">{leftTab === "assets" ? <AssetPanel composition={composition} /> : <LayerPanel composition={composition} />}</div>
        </aside>
        {left.handle}
        <main className="min-h-0 min-w-0 flex-1 overflow-hidden"><StageCanvas composition={composition} /></main>
        {right.handle}
        <aside className="flex min-h-0 shrink-0 flex-col border-l border-border bg-bg-1" style={{ width: right.size }}>
          <div role="tablist" aria-label={t("Controls")} className="flex shrink-0 gap-1 border-b border-border p-1.5">
            {GROUPS.map((one) => <Button key={one.label} role="tab" aria-selected={one === group} variant="ghost" className={tab(one === group)} onClick={() => { if (one !== group) setRightTab(one.panels[0][0]); }}><one.icon size={13} aria-hidden />{t(one.label)}</Button>)}
          </div>
          <div role="tablist" aria-label={t(group.label)} className="flex shrink-0 gap-3 border-b border-border px-3">
            {group.panels.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={id === panel[0]} onClick={() => setRightTab(id)} className={`-mb-px border-b-2 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring ${id === panel[0] ? "border-primary text-fg" : "border-transparent text-fg-3 hover:text-fg"}`}>{t(label)}</button>)}
          </div>
          <p className="shrink-0 truncate px-3 pt-2 text-[13px] font-semibold">{layer?.name ?? (selected.length ? t("{count} layers selected", { count: String(selected.length) }) : t("Whole clip"))}</p>
          <div className="min-h-0 flex-1 overflow-auto">{panel[2](composition)}</div>
        </aside>
      </div>
      {bottom.handle}
      <section className="min-h-0 shrink-0 border-t border-border bg-bg-1" style={{ height: bottom.size }}><MotionTimeline composition={composition} /></section>
      <footer className="flex h-8 shrink-0 items-center gap-1 border-t border-border bg-bg-1 px-2 text-[11px] text-fg-3">
        <Button variant="ghost" size="sm" aria-pressed={autoKeyframe} className={`h-6 gap-1.5 px-2 text-[11px] ${autoKeyframe ? "bg-bg-3 text-fg" : ""}`} onClick={() => setAutoKeyframe(!autoKeyframe)}><Diamond size={12} aria-hidden />{t("Add keys as I change things")}</Button>
        <Button variant="ghost" size="sm" aria-pressed={columns === "modes"} className="h-6 px-2 text-[11px]" onClick={() => setColumns(columns === "modes" ? "switches" : "modes")}>{columns === "modes" ? t("Show layer switches") : t("Show blend modes")}</Button>
        {composition.id === own.id && Math.abs(shownLength - own.duration) > 0.5 / own.frameRate && (
          <Button variant="ghost" size="sm" className="h-6 gap-1.5 px-2 text-[11px]" onClick={() => void upsert({ ...own, duration: shownLength })}><MoveHorizontal size={12} aria-hidden />{t("Match the clip's length")}</Button>
        )}
        <span className="ml-auto tabular-nums">{composition.width} × {composition.height}, {composition.frameRate} fps</span>
      </footer>
    </div>
  );
}
