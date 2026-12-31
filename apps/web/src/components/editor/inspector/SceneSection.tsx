import { useEffect, useId, useMemo, useState } from "react";
import { Button, Input, Label, Progress, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Slider, Switch } from "@openreel/ui";
import { MoveHorizontal, RotateCcw, Shuffle } from "lucide-react";
import { sceneOfClip } from "@openreel/core";
import { SCENE_EXTRAS } from "@openreel/core/motion/motion-stage-scenes";
import { STAGE_CAMERA_MOVES, TRAVELLING_SCENES } from "@openreel/core/motion/motion-stage-cameras";
import { STAGE_DETAIL_LOOKS, STAGE_LOOKS, STAGE_PRESETS, stageOf, type StagePresetId } from "@openreel/core/motion/motion-stage";
import { useT } from "@openreel/i18n/react";
import { useProjectStore } from "../../../stores/project-store";
import { toast } from "../../../stores/notification-store";
import type { SceneChange } from "../../../services/scenes/scenes";

type Simple = "every" | "light" | "blur" | "shake" | "wash" | "lines" | "pieces" | "moment" | "pointX" | "pointY" | "tempo";
/** Where a control stands until it is moved. */
const USUAL: Partial<Record<Simple, number>> = { pieces: 1, moment: 0.3, pointX: 0.5, pointY: 0.45 };

/** The simple controls of a 3D scene: what is in it, what it says, its color, and how lively it is. */
export function SceneSection({ clipId }: { readonly clipId: string }) {
  const t = useT(), id = useId();
  const project = useProjectStore((state) => state.project);
  const clip = useMemo(() => project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId), [project.timeline.tracks, clipId]);
  const scene = clip && sceneOfClip(project, clip), stage = scene ? stageOf(scene.composition) : null, recipe = stage?.recipe;
  const [words, setWords] = useState(recipe?.words ?? "");
  const [draft, setDraft] = useState<Partial<Record<Simple, number>>>({});
  const [work, setWork] = useState<number | null>(null);
  useEffect(() => { setWords(recipe?.words ?? ""); setDraft({}); }, [recipe]);
  const used = useMemo(() => new Set([...(recipe?.cast ?? []), ...(recipe?.pictures ?? [])]), [recipe]);
  if (!clip || !stage || !recipe || !stage.preset) return null;
  const preset = STAGE_PRESETS.find((one) => one.id === stage.preset)!, media = project.mediaLibrary.items.filter((item) => !item.isPending && !item.isPlaceholder && (item.type === "image" || item.type === "video"));
  const change = async (what: SceneChange) => {
    setWork(0);
    try {
      const done = await (await import("../../../services/scenes/scenes")).changeScene(clipId, what, setWork);
      if (!done.ok) toast.warning(t("3D scene"), t(done.message));
    } catch (error) {
      toast.error(t("3D scene"), error instanceof Error ? error.message : String(error));
    } finally {
      setWork(null);
    }
  };
  const busy = work !== null, length = clip.duration * Math.abs(clip.speed ?? 1);
  const slider = (key: Simple, label: string, min: number, max: number, step: number, show: (value: number) => string) => {
    const value = draft[key] ?? recipe[key] ?? USUAL[key] ?? 0;
    return (
      <div className="flex items-center gap-2 text-xs">
        <Label className="w-24 shrink-0">{t(label)}</Label>
        <Slider aria-label={t(label)} min={min} max={max} step={step} value={[value]} disabled={busy} onValueChange={([next]) => setDraft((now) => ({ ...now, [key]: next }))} onValueCommit={([next]) => void change({ [key]: next })} />
        <span className="w-12 shrink-0 text-right tabular-nums text-fg-3">{show(value)}</span>
      </div>
    );
  };
  const pick = (key: "look" | "detail" | "camera", label: string, options: readonly { readonly id: string; readonly label: string }[]) => (
    <div className="flex items-center justify-between gap-2 text-xs">
      <Label className="shrink-0">{t(label)}</Label>
      <Select value={recipe[key] || "plain"} disabled={busy} onValueChange={(value) => void change({ [key]: value === "plain" ? "" : value })}>
        <SelectTrigger aria-label={t(label)} className="h-7 w-44 text-xs"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="plain">{t("As designed")}</SelectItem>{options.map((one) => <SelectItem key={one.id} value={one.id}>{t(one.label)}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
  const looks = STAGE_LOOKS[stage.preset], letters = stage.preset === "bent-words";
  const extras = SCENE_EXTRAS[stage.preset] ?? [];
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  if (stage.edited) {
    return (
      <section className="scene-section space-y-2 border-b border-border p-3" aria-label={t("3D scene")} aria-busy={busy}>
        <p className="text-[11px] leading-snug text-fg-3">{t("You changed this scene by hand in its layers. Starting over brings back the ready-made one and these simple controls.")}</p>
        <Button variant="ghost" size="sm" className="gap-1.5" disabled={busy} onClick={() => void change({})}><RotateCcw size={13} aria-hidden />{t("Start over")}</Button>
      </section>
    );
  }
  return (
    <section className="scene-section space-y-3 border-b border-border p-3" aria-label={t("3D scene")} aria-busy={busy}>
      <div className="flex items-center gap-2">
        <Select value={stage.preset} disabled={busy} onValueChange={(value) => void change({ preset: value as StagePresetId })}>
          <SelectTrigger aria-label={t("Scene")} className="h-8 min-w-0 flex-1 text-[13px]"><SelectValue /></SelectTrigger>
          <SelectContent>{STAGE_PRESETS.map((one) => <SelectItem key={one.id} value={one.id}>{t(one.label)}</SelectItem>)}</SelectContent>
        </Select>
        <Button variant="secondary" size="sm" className="gap-1.5" disabled={busy} onClick={() => void change({ seed: 1 + Math.floor(Math.random() * 999_983) })}><Shuffle size={13} aria-hidden />{t("Shuffle")}</Button>
      </div>
      {looks && pick("look", letters ? "Solid letters" : stage.preset === "projector-stage" ? "Light in the air" : "Kind of gem", looks)}
      {preset.words && (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-words`} className="text-xs">{t("Words")}</Label>
          <Input id={`${id}-words`} value={words} disabled={busy} className="h-8 text-[13px]" onChange={(event) => setWords(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} onBlur={() => { if (words !== recipe.words) void change({ words }); }} />
        </div>
      )}
      {(stage.preset === "bent-words" || stage.preset === "magnetic-alphabet") && <>
        {stage.preset === "bent-words" && !recipe.look && slider("lines", "Lines", 0, 6, 1, (value) => (value ? String(value) : t("Auto")))}
        <div className="flex items-center justify-between text-xs">
          <Label htmlFor={`${id}-letters`}>{t("Letter color")}</Label>
          <input key={recipe.letters} id={`${id}-letters`} type="color" defaultValue={recipe.letters || "#ffffff"} disabled={busy} className="h-7 w-10 cursor-pointer rounded border border-border bg-transparent"
            onBlur={(event) => { const { value } = event.currentTarget; if (value !== (recipe.letters || "#ffffff")) void change({ letters: value }); }} />
        </div>
      </>}
      <div className="space-y-1.5">
        <Label className="text-xs">{t("Pictures in the scene")}</Label>
        {media.length ? (
          <div className="grid max-h-36 grid-cols-5 gap-1.5 overflow-y-auto" role="group" aria-label={t("Pictures in the scene")}>
            {media.map((item) => (
              <button key={item.id} type="button" aria-pressed={used.has(item.id)} aria-label={item.name} title={item.name} disabled={busy}
                onClick={() => void change({ mediaIds: used.has(item.id) ? [...used].filter((one) => one !== item.id) : [...used, item.id] })}
                className={`relative aspect-square overflow-hidden rounded-md border-2 bg-bg-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${used.has(item.id) ? "border-primary" : "border-transparent opacity-45"}`}>
                {item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : <span className="block truncate px-1 text-[10px]">{item.name}</span>}
              </button>
            ))}
          </div>
        ) : <p className="text-[11px] text-fg-3">{t("Import some pictures to put them in the scene.")}</p>}
        {busy && <div role="status"><Progress value={work * 100} /></div>}
      </div>
      <div className="flex items-center justify-between text-xs">
        <Label htmlFor={`${id}-color`}>{t(stage.preset === "bent-words" ? "Edge color" : "Color")}</Label>
        <div className="flex items-center gap-2">
          {recipe.color && <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" disabled={busy} onClick={() => void change({ color: "" })}>{t("Scene colors")}</Button>}
          <input key={recipe.color} id={`${id}-color`} type="color" defaultValue={recipe.color || "#ffffff"} disabled={busy} className="h-7 w-10 cursor-pointer rounded border border-border bg-transparent"
            onBlur={(event) => { const { value } = event.currentTarget; if (value !== (recipe.color || "#ffffff")) void change({ color: value }); }} />
        </div>
      </div>
      {extras.includes("pieces") && slider("pieces", "Pieces", 0.25, 2, 0.05, percent)}
      {extras.includes("moment") && slider("moment", "When it happens", 0, 1, 0.05, percent)}
      {extras.includes("point") && slider("pointX", "Point across", 0, 1, 0.01, percent)}
      {extras.includes("point") && slider("pointY", "Point down", 0, 1, 0.01, percent)}
      {(extras.includes("tempo") || recipe.camera === "beat-tilt") && slider("tempo", "Hits", 0, 2, 0.05, (value) => (value ? t("{count} s", { count: value.toFixed(2) }) : t("Beat")))}
      {!TRAVELLING_SCENES.includes(stage.preset) && pick("camera", "Camera move", STAGE_CAMERA_MOVES)}
      {slider("every", "New picture", 1, 30, 1, (value) => t("{count} fr", { count: String(value) }))}
      {slider("light", "Light", 0, 2, 0.05, percent)}
      {pick("detail", "Strong light", STAGE_DETAIL_LOOKS)}
      {(stage.preset === "projector-stage" || !!recipe.detail) && (
        <div className="flex items-center justify-between text-xs">
          <Label htmlFor={`${id}-opening`}>{t(stage.preset === "projector-stage" ? "Starts dark, like an old projector" : "The light hits and settles")}</Label>
          <Switch id={`${id}-opening`} checked={!!recipe.opening} disabled={busy} onCheckedChange={(opening) => void change({ opening })} />
        </div>
      )}
      {slider("wash", "Soft light and haze", 0, 1, 0.05, percent)}
      {slider("blur", "Focus blur", 0, 2, 0.05, percent)}
      {slider("shake", "Camera shake", 0, 3, 0.05, percent)}
      {Math.abs(length - recipe.duration) > 0.05 && (
        <Button variant="secondary" size="sm" className="w-full gap-1.5" disabled={busy} onClick={() => void change({ duration: length })}><MoveHorizontal size={13} aria-hidden />{t("Fit the camera move to the clip")}</Button>
      )}
    </section>
  );
}
