import React from "react";
import { Loader2 } from "lucide-react";
import { lookFromText, lookToText } from "@openreel/core";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { learnLook } from "../../../services/clip-light-service";
import { useProjectStore } from "../../../stores/project-store";
import { toast } from "../../../stores/notification-store";

/** Above the settings of "Match a Look": takes the look from a picture or video of the project. Only its numbers are kept. */
export const MatchLookControls: React.FC<{
  params: Record<string, unknown>;
  disabled: boolean;
  onChange: (params: Record<string, unknown>) => void;
}> = ({ params, disabled, onChange }) => {
  const t = useT();
  const items = useProjectStore((state) => state.project.mediaLibrary.items).filter((item) => (item.type === "image" || item.type === "video") && item.blob);
  const [busy, setBusy] = React.useState(false);
  const look = params.look === "own" ? lookFromText(params.lookNumbers) : null;
  const learn = async (id: string) => {
    const item = items.find((one) => one.id === id);
    if (!item) return;
    setBusy(true);
    try {
      const learned = await learnLook(item);
      if (learned) onChange({ look: "own", lookNumbers: lookToText(learned), lookFrom: item.name });
      else toast.error(t("No look could be read from this file"));
    } catch {
      toast.error(t("No look could be read from this file"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 text-[10px] font-normal text-fg-2">{t("Learn a look from")}{busy && <Loader2 size={12} className="animate-spin" aria-hidden />}</span>
        <Select value="" disabled={disabled || busy || !items.length} onValueChange={(id) => void learn(id)}>
          <SelectTrigger aria-label={t("Learn a look from")} className="h-6 max-w-[150px] text-[10px]"><SelectValue placeholder={t("Picture or video")} /></SelectTrigger>
          <SelectContent>{items.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {look && (
        <>
          <div className="h-3 rounded-sm" aria-hidden style={{ background: `linear-gradient(to right, ${look.ramp.map((c) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`).join(", ")})` }} />
          {typeof params.lookFrom === "string" && <p className="truncate text-[10px] leading-4 text-fg-2">{t("Learned from {name}", { name: params.lookFrom })}</p>}
        </>
      )}
      {params.look === "own" && !look && <p className="text-[10px] leading-4 text-fg-2">{t("Choose a picture or video of your project whose look you like.")}</p>}
    </div>
  );
};
