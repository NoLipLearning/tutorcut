import { useState } from "react";
import { Button, Label, Slider, Switch } from "@openreel/ui";
import { Lock, LockOpen, Shuffle, Zap } from "lucide-react";
import { useT } from "@openreel/i18n/react";
import { hyperShotOf } from "@openreel/core";
import { useProjectStore } from "../../../stores/project-store";
import { useTimelineStore } from "../../../stores/timeline-store";
import { useHyperEditDialogStore } from "../../../stores/hyper-edit-dialog-store";
import { toast } from "../../../stores/notification-store";
import type { changeHyperEdit } from "../../../services/hyper-edit/hyper-edit";
import { hyperRecipeOf } from "../../../services/hyper-edit/recipe";

/** The big button on top of the Hyperjumper Style effects; on a finished auto-edit it becomes its controls. */
export function HyperEditCard() {
  const t = useT();
  const recipe = useProjectStore((state) => hyperRecipeOf(state.project));
  const tracks = useProjectStore((state) => state.project.timeline.tracks);
  const shot = useTimelineStore((state) => {
    for (const track of tracks) for (const clip of track.clips) if (state.playheadPosition >= clip.startTime - 1e-6 && state.playheadPosition < clip.startTime + clip.duration - 1e-6) { const found = hyperShotOf(clip); if (found !== null) return found; }
    return null;
  });
  const [busy, setBusy] = useState(false);
  const [wild, setWild] = useState<number | null>(null);
  const change = async (what: Parameters<typeof changeHyperEdit>[0]) => {
    setBusy(true);
    try {
      const done = await (await import("../../../services/hyper-edit/hyper-edit")).changeHyperEdit(what);
      if (!done.ok) toast.warning(t("Hyperjumper Auto-Edit"), t(done.message ?? ""));
    } catch (error) {
      toast.error(t("Hyperjumper Auto-Edit"), error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
      setWild(null);
    }
  };
  const make = <Button className="w-full gap-1.5" variant={recipe ? "ghost" : "default"} onClick={() => useHyperEditDialogStore.getState().open()}><Zap size={14} aria-hidden />{recipe ? t("Make another edit") : t("Hyperjumper Auto-Edit")}</Button>;
  if (!recipe) return <div className="hyper-edit-card">{make}<p>{t("Makes a whole video in this style from your clips and a song.")}</p></div>;
  const locked = shot !== null && recipe.locked.includes(shot), level = wild ?? recipe.options.wildness;
  return (
    <div className="hyper-edit-card" aria-busy={busy}>
      <Button className="w-full gap-1.5" disabled={busy} onClick={() => void change({ shuffle: "all" })}><Shuffle size={14} aria-hidden />{t("Shuffle all")}</Button>
      <div className="grid grid-cols-2 gap-1.5">
        <Button variant="secondary" size="sm" disabled={busy || shot === null || locked} onClick={() => void change({ shuffle: shot! })}>{t("Shuffle this shot")}</Button>
        <Button variant="secondary" size="sm" className="gap-1" disabled={busy || shot === null} aria-pressed={locked} onClick={() => void change({ lock: shot!, on: !locked })}>
          {locked ? <Lock size={12} aria-hidden /> : <LockOpen size={12} aria-hidden />}{locked ? t("Unlock shot") : t("Lock this shot")}
        </Button>
      </div>
      <p>{recipe.locked.length ? t("{count} shots are locked and stay as they are.", { count: String(recipe.locked.length) }) : t("The shot under the playhead. Lock the ones you like, then shuffle the rest.")}</p>
      <div className="flex items-center gap-2 text-xs">
        <Label>{t("Wildness")}</Label>
        <Slider aria-label={t("Wildness")} min={1} max={5} step={1} value={[level]} disabled={busy || recipe.locked.length > 0} onValueChange={([value]) => setWild(value)} onValueCommit={([value]) => void change({ options: { wildness: value } })} />
        <span className="tabular-nums">{level}</span>
      </div>
      <div className="flex items-center justify-between text-xs">
        <Label htmlFor="hyper-scenes">{t("3D scenes")}</Label>
        <Switch id="hyper-scenes" checked={!!recipe.options.scenes} disabled={busy || recipe.locked.length > 0} onCheckedChange={(scenes) => void change({ options: { scenes } })} />
      </div>
      <div className="flex items-center justify-between text-xs">
        <Label htmlFor="hyper-softer">{t("Softer flashes")}</Label>
        <Switch id="hyper-softer" checked={recipe.options.softer} disabled={busy || recipe.locked.length > 0} onCheckedChange={(softer) => void change({ options: { softer } })} />
      </div>
      {recipe.flashesPerSecond > 3 && <p role="note">{t("Flashing lights: up to {flashes} flashes in a second.", { flashes: String(recipe.flashesPerSecond) })}</p>}
      {make}
    </div>
  );
}
