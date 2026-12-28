import { lazy, Suspense, useState, type ReactNode } from "react";
import { Button } from "@openreel/ui";
import { Download, Import, Trash2 } from "lucide-react";
import { useT } from "@openreel/i18n/react";
import type { MotionShaderDef } from "@openreel/core";
import { myEffectsFile, removeMyEffect } from "../../../services/my-effects";
import { toast } from "../../../stores/notification-store";

const ImportEffectDialog = lazy(() => import("../ImportEffectDialog").then((module) => ({ default: module.ImportEffectDialog })));

/** Effects made elsewhere, for example by a chat assistant. They stay here for every project. */
export function MyEffects({ effects, card }: { effects: readonly MotionShaderDef[]; card: (def: MotionShaderDef) => ReactNode }) {
  const t = useT();
  const [importing, setImporting] = useState(false);
  const save = () => {
    const url = URL.createObjectURL(new Blob([myEffectsFile()], { type: "application/json" })), link = document.createElement("a");
    link.href = url;
    link.download = "my-effects.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const remove = async (def: MotionShaderDef) => {
    try { await removeMyEffect(def.id); toast.success(t("{name} removed", { name: def.name }), t("Videos that already use it keep it.")); }
    catch { toast.error(t("My effects"), t("The effect could not be removed.")); }
  };
  return (
    <section className="scene-cards" aria-label={t("My effects")}>
      <h3>{t("My effects")}</h3>
      <div className="flex gap-1.5">
        <Button variant="secondary" size="sm" className="flex-1 gap-1.5" onClick={() => setImporting(true)}><Import size={13} aria-hidden />{t("Import effect")}</Button>
        {effects.length > 0 && <Button variant="ghost" size="sm" className="gap-1.5" onClick={save}><Download size={13} aria-hidden />{t("Save to a file")}</Button>}
      </div>
      {effects.length === 0
        ? <p>{t("Paste an effect that ChatGPT or someone else wrote. It is checked first, then kept here for every project.")}</p>
        : <div className="workspace-catalog-grid grid grid-cols-2 gap-2">
            {effects.map((def) => (
              <div key={def.id} className="relative grid min-w-0">
                {card(def)}
                <Button variant="ghost" size="icon-sm" className="absolute right-1 top-1 h-6 w-6 bg-black/55 text-white/85" aria-label={t("Remove {name}", { name: def.name })} title={t("Remove {name}", { name: def.name })} onClick={() => void remove(def)}><Trash2 size={12} aria-hidden /></Button>
              </div>
            ))}
          </div>}
      {importing && <Suspense fallback={null}><ImportEffectDialog close={() => setImporting(false)} /></Suspense>}
    </section>
  );
}
