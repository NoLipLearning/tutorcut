import React from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from "@openreel/ui";
import { ChevronDown } from "@/icons/lucide-compat";
import { effectMove, effectStart, EFFECT_MOVEMENTS, hasEffectTiming, movementSeconds, softened } from "@openreel/core/video/effect-timing";
import { useT } from "@openreel/i18n/react";
import { useProjectStore } from "../../../stores/project-store";
import { PropertySlider } from "./shell/PropertySlider";

/** A part of an effect's settings that stays folded until it is asked for. */
export const FoldedSettings: React.FC<{ title: string; open?: boolean; children: React.ReactNode }> = ({ title, open = false, children }) => (
  <Collapsible defaultOpen={open}>
    <CollapsibleTrigger className="group flex w-full items-center justify-between py-1 text-left text-[10px] font-medium text-fg-2 hover:text-fg">
      {title}
      <ChevronDown size={12} className="transition-transform group-data-[state=open]:rotate-180" aria-hidden />
    </CollapsibleTrigger>
    <CollapsibleContent><div className="space-y-3 pt-1">{children}</div></CollapsibleContent>
  </Collapsible>
);

const Choice: React.FC<{ label: string; value: string; options: readonly (readonly [value: string, name: string])[]; disabled: boolean; onChange: (value: string) => void }> = ({ label, value, options, disabled, onChange }) => (
  <div className="flex items-center justify-between gap-2">
    <span className="text-fg-2 font-normal text-[10px]">{label}</span>
    <Select value={value} disabled={disabled} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-6 max-w-[150px] text-[10px]"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent>
    </Select>
  </div>
);

/** When an effect starts, how long it lasts and how it moves: the same for every effect. */
export const EffectTimingControls: React.FC<{
  effect: { readonly type: string; readonly params: Readonly<Record<string, unknown>> };
  disabled: boolean;
  onChange: (params: Record<string, unknown>) => void;
}> = ({ effect: { type, params }, disabled, onChange }) => {
  const t = useT();
  const start = effectStart(params), move = effectMove(params), of = (key: string, or: number) => (typeof params[key] === "number" ? (params[key] as number) : or);
  const none = useProjectStore((s) => start === "marker" ? !s.project.timeline.markers?.length : start !== "clip" && !s.project.timeline.beatMarkers?.some((beat) => start === "beat" || beat.isDownbeat));
  const seconds = (value: number) => `${Number(value.toFixed(2))} s`, fades = typeof params.amount === "number", made = EFFECT_MOVEMENTS[type];
  const probe = { amount: 100 };
  return (
    <FoldedSettings title={t("Timing")} open={hasEffectTiming({ params })}>
      <Choice label={t("Starts")} value={start} disabled={disabled} onChange={(startOn) => onChange({ startOn })}
        options={[["clip", t("With the clip")], ["beat", t("On every beat")], ["bar", t("On every bar")], ["marker", t("At every marker")]]} />
      {none && <p role="status" className="text-[10px] leading-4 text-fg-2">{start === "marker" ? t("There are no markers on the timeline yet, so this effect doesn't show.") : t("The timeline has no beats yet, so this effect doesn't show. Use Detect Beats on the music.")}</p>}
      <PropertySlider label={t("Starts later")} value={of("startOffset", 0)} min={start === "clip" ? 0 : -1} max={5} step={0.01} isDisabled={disabled} formatValue={seconds} onChange={(startOffset) => onChange({ startOffset })} />
      <PropertySlider label={t("Lasts")} value={of("playFor", 0)} min={0} max={10} step={0.05} isDisabled={disabled} formatValue={(value) => (value <= 0 ? t("All the time") : seconds(value))} onChange={(playFor) => onChange({ playFor })} />
      {(fades || made) && <Choice label={t("Movement")} value={move} disabled={disabled} onChange={(next) => onChange({ move: next, moveTime: next === "own" ? movementSeconds(type) : of("moveTime", 0.6) })}
        options={[["none", t("None")], ...(fades ? [["hit", t("Hit and fade")], ["in", t("Fade in")]] as const : []), ...(made ? [["own", t(made.label)]] as const : [])]} />}
      {move !== "none" && <PropertySlider label={t("Movement length")} value={of("moveTime", 0.6)} min={0.05} max={10} step={0.05} isDisabled={disabled} formatValue={seconds} onChange={(moveTime) => onChange({ moveTime })} />}
      {softened(type, probe) !== probe && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-fg-2 font-normal text-[10px]">{t("Softer flashes")}</span>
          <Switch aria-label={t("Softer flashes")} checked={params.softFlash === true} disabled={disabled} onCheckedChange={(softFlash) => onChange({ softFlash })} />
        </div>
      )}
    </FoldedSettings>
  );
};
