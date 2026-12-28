import React from "react";
import { AudioLines, Loader2 } from "lucide-react";
import { Button } from "@openreel/ui";
import { LAB_EFFECT_SPECS, LAB_LOOKS, labNeedsPerson, labPersonMissing, readSoundPeaks, watchLabPerson, type LabEffectType } from "@openreel/core";
import { useT } from "@openreel/i18n/react";
import { useProjectStore } from "../../../stores/project-store";
import { toast } from "../../../stores/notification-store";

/** Settings that belong to the clip, not to the look: a ready-made look leaves them alone. */
const KEPT = new Set(["time", "seed", "amount"]);

/** What the "Effects Lab" effects have above their sliders: three ready-made looks, the sound, and a note when nobody is found. */
export const LabEffectControls: React.FC<{
  type: LabEffectType;
  clipId: string;
  effectId: string;
  params: Record<string, unknown>;
  disabled: boolean;
  onChange: (params: Record<string, unknown>) => void;
}> = ({ type, clipId, effectId, params, disabled, onChange }) => {
  const t = useT();
  const [busy, setBusy] = React.useState(false);
  const missing = React.useSyncExternalStore(watchLabPerson, () => labPersonMissing(effectId));
  const defaults = Object.fromEntries(LAB_EFFECT_SPECS[type].params.filter((param) => !KEPT.has(param.key)).map((param) => [param.key, param.default]));
  const rings = type === "lab-sound-fossils" ? readSoundPeaks(params.peaks).length : 0;
  const listen = async () => {
    setBusy(true);
    try {
      const { listenToClip } = await import("../../../services/hyper-edit/clip-sound");
      const peaks = await listenToClip(useProjectStore.getState().project, clipId);
      onChange({ peaks });
      if (!peaks) toast.info(t("No loud hits found"), t("The rings keep a steady beat instead."));
    } catch {
      toast.error(t("The sound could not be read"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="flex gap-1" role="group" aria-label={t("Ready-made looks")}>
        {LAB_LOOKS[type].map((look) => {
          const all: Record<string, unknown> = { ...defaults, ...look.params }, active = Object.entries(all).every(([key, value]) => params[key] === value);
          return (
            <Button key={look.label} type="button" size="sm" variant={active ? "default" : "outline"} aria-pressed={active} disabled={disabled} className="h-auto min-h-7 flex-1 whitespace-normal px-1 py-1 text-[10px] leading-3" onClick={() => onChange(all)}>
              {t(look.label)}
            </Button>
          );
        })}
      </div>
      {type === "lab-sound-fossils" && (
        <>
          <Button type="button" variant="outline" size="sm" disabled={disabled || busy} className="h-7 w-full text-[11px]" onClick={() => void listen()}>
            {busy ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <AudioLines size={12} aria-hidden />} {rings ? t("Listen again") : t("Listen to the sound")}
          </Button>
          <p className="text-[10px] leading-4 text-fg-2">
            {rings ? t("{count} loud hits found. Listen again after you move or trim the clip.", { count: rings }) : t("Until then the rings follow a steady beat.")}
          </p>
        </>
      )}
      {missing && labNeedsPerson(type, params) && (
        <p role="status" className="text-[10px] leading-4 text-amber-500">{t("No person found in this frame, so this effect has nobody to work with here.")}</p>
      )}
    </>
  );
};
