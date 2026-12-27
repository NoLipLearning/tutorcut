import { useState } from "react";
import { Button, Progress } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { STAGE_PRESETS, type StagePresetId } from "@openreel/core/motion/motion-stage";
import { toast } from "../../../stores/notification-store";

const picture = (id: string, moving: boolean) => `${import.meta.env.BASE_URL}scene-previews/${id}${moving ? "" : "-still"}.webp`;

/** The 3D scenes of the Hyperjumper Style folder. One click puts a scene at the playhead, filled with the project's own pictures. */
export function SceneCards() {
  const t = useT();
  const [moving, setMoving] = useState<string | null>(null);
  const [work, setWork] = useState<number | null>(null);
  const add = async (preset: StagePresetId, label: string) => {
    if (work !== null) return;
    setWork(0);
    try {
      const { addScene } = await import("../../../services/scenes/scenes");
      const done = await addScene({ preset }, setWork);
      if (done.ok) toast.success(t(label), t("The scene is at the playhead. Change its pictures, words and colors in Properties."));
      else toast.warning(t("3D scene"), t(done.message));
    } catch (error) {
      toast.error(t("3D scene"), error instanceof Error ? error.message : String(error));
    } finally {
      setWork(null);
    }
  };
  return (
    <section className="scene-cards" aria-label={t("3D scenes")} aria-busy={work !== null}>
      <h3>{t("3D scenes")}</h3>
      <p>{t("Uses the pictures you selected, or everything in the project. People are cut out of photos for you.")}</p>
      {work !== null && <div role="status" className="space-y-1 text-xs"><span>{t("Finding people and cutting them out…")}</span><Progress value={work * 100} /></div>}
      <div className="workspace-catalog-grid grid grid-cols-2 gap-2">
        {STAGE_PRESETS.map(({ id, label, description }) => (
          <Button key={id} type="button" variant="ghost" disabled={work !== null} aria-label={t("Add {label}", { label: t(label) })} title={t(description)} onClick={() => void add(id, label)}
            onMouseEnter={() => setMoving(id)} onMouseLeave={() => setMoving(null)} onFocus={() => setMoving(id)} onBlur={() => setMoving(null)}
            className="scene-card h-auto min-w-0 flex-col items-stretch gap-0 whitespace-normal rounded-[7px] border border-border bg-bg-1 p-0 text-left hover:bg-bg-2">
            <img src={picture(id, moving === id)} alt="" className="aspect-video w-full rounded-t-[6px] object-cover" draggable={false} />
            <span className="block px-2 pt-1.5 text-[10.5px] font-bold leading-tight text-fg">{t(label)}</span>
            <span className="block px-2 pb-1.5 pt-0.5 text-[9.5px] font-normal leading-tight text-fg-muted">{t(description)}</span>
          </Button>
        ))}
      </div>
    </section>
  );
}
