import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Alert, AlertDescription, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label, Progress,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Slider, Switch, Textarea,
} from "@openreel/ui";
import { Music, Zap } from "lucide-react";
import { getMediaItemCapabilities, type MediaItem } from "@openreel/core";
import { useT } from "@openreel/i18n/react";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore } from "../../stores/ui-store";
import { useHyperEditDialogStore } from "../../stores/hyper-edit-dialog-store";
import { toast } from "../../stores/notification-store";
import { makeHyperEdit, type HyperStage } from "../../services/hyper-edit/hyper-edit";

const STAGES: Readonly<Record<HyperStage, readonly [string, number, number]>> = {
  look: ["Looking for the best moments…", 0, 0.45],
  people: ["Cutting people out for the 3D scenes…", 0.45, 0.6],
  listen: ["Listening to the song…", 0.6, 0.7],
  plan: ["Planning the edit…", 0.7, 0.72],
  check: ["Checking every shot…", 0.72, 1],
};
const SHAPES: readonly (readonly [string, string, number, number])[] = [["wide", "Wide (16:9)", 1920, 1080], ["tall", "Tall (9:16)", 1080, 1920], ["square", "Square (1:1)", 1080, 1080]];
const LENGTHS = [10, 15, 30, 45, 60, 90];
export const WILDNESS_NAMES = ["Calm", "Lively", "Fast", "Wild", "Relentless"] as const;
const ready = (item: MediaItem) => !item.isPending && !item.isPlaceholder;
// Cut-outs made for 3D scenes come from pictures that are here already.
const madeHere = (item: MediaItem) => / cut-out\.png$/.test(item.name);

/** One question per row, and good answers already filled in: most people only press the button. */
export function HyperEditDialog() {
  const t = useT(), id = useId();
  const close = useHyperEditDialogStore((state) => state.close);
  const items = useProjectStore((state) => state.project.mediaLibrary.items);
  const settings = useProjectStore((state) => state.project.settings);
  const pictures = useMemo(() => items.filter((item) => ready(item) && (item.type === "video" || item.type === "image")), [items]);
  const sounds = useMemo(() => items.filter((item) => ready(item) && getMediaItemCapabilities(item).audio), [items]);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => {
    const picked = useUIStore.getState().selectedItems.map((item) => item.id).filter((value) => pictures.some((item) => item.id === value));
    return new Set(picked.length > 1 ? picked : pictures.filter((item) => !madeHere(item)).map((item) => item.id));
  });
  const [music, setMusic] = useState(() => (sounds.find((item) => item.type === "audio") ?? sounds[0])?.id ?? "none");
  const [remix, setRemix] = useState(true);
  const [seconds, setSeconds] = useState(30);
  const [shape, setShape] = useState(() => (settings.width === settings.height ? "square" : settings.width > settings.height ? "wide" : "tall"));
  const [wildness, setWildness] = useState(4);
  const [words, setWords] = useState("");
  const [scenes, setScenes] = useState(true);
  const [softer, setSofter] = useState(false);
  const [work, setWork] = useState<{ label: string; share: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);

  const own = chosen.has(music);
  const toggle = (value: string) => setChosen((now) => { const next = new Set(now); if (!next.delete(value)) next.add(value); return next; });
  const make = async () => {
    const controller = new AbortController(), [, , width, height] = SHAPES.find(([value]) => value === shape)!;
    job.current = controller;
    setError(null);
    setWork({ label: STAGES.look[0], share: 0 });
    try {
      const done = await makeHyperEdit({
        mediaIds: pictures.filter((item) => chosen.has(item.id)).map((item) => item.id), musicId: music === "none" ? null : music,
        options: { width, height, fps: 30, seconds, wildness, words: words.split("\n"), music: remix ? "remix" : "keep", scenes, softer },
      }, (stage, share) => { const [label, from, to] = STAGES[stage]; setWork({ label, share: from + (to - from) * share }); }, controller.signal);
      if (!done.ok) { setError(done.message); return; }
      const flashes = done.plan.flashesPerSecond;
      toast.success(t("Your Hyperjumper edit is ready"), flashes > 3
        ? t("It has flashing lights: up to {flashes} flashes in a second. Turn on Softer flashes if someone sensitive to them will watch.", { flashes: String(flashes) })
        : t("It is in a timeline of its own. Shuffle, lock and calm it in Effects, Hyperjumper Style."));
      close();
    } catch (caught) {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      if (job.current === controller) { job.current = null; setWork(null); }
    }
  };
  const choice = (label: string, value: string, change: (value: string) => void, options: readonly (readonly [string, string])[]) => (
    <div className="space-y-1.5">
      <Label htmlFor={`${id}-${label}`} className="text-xs">{t(label)}</Label>
      <Select value={value} onValueChange={change} disabled={work !== null}>
        <SelectTrigger id={`${id}-${label}`} aria-label={t(label)} className="h-8 w-full text-[13px]"><SelectValue /></SelectTrigger>
        <SelectContent>{options.map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => { if (!open) { job.current?.abort(); close(); } }}>
      <DialogContent className="max-w-xl border-border bg-bg-1 text-fg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm"><Zap size={16} className="text-primary" aria-hidden />{t("Hyperjumper Auto-Edit")}</DialogTitle>
          <DialogDescription className="text-xs text-fg-3">{t("Makes a whole video from your clips, cut to your song. Your own timeline stays as it is.")}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[62vh] space-y-4 overflow-y-auto pr-1">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <Label>{t("Clips and pictures")}</Label>
              <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" disabled={work !== null || !pictures.length}
                onClick={() => setChosen(new Set(chosen.size === pictures.length ? [] : pictures.map((item) => item.id)))}>
                {chosen.size === pictures.length ? t("Choose none") : t("Choose all")}
              </Button>
            </div>
            {pictures.length ? (
              <div className="grid grid-cols-5 gap-1.5" role="group" aria-label={t("Clips and pictures")}>
                {pictures.map((item) => (
                  <button key={item.id} type="button" aria-pressed={chosen.has(item.id)} aria-label={item.name} title={item.name} disabled={work !== null} onClick={() => toggle(item.id)}
                    className={`relative aspect-video overflow-hidden rounded-md border-2 bg-bg-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${chosen.has(item.id) ? "border-primary" : "border-transparent opacity-45"}`}>
                    {item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : <span className="block truncate px-1 text-[10px]">{item.name}</span>}
                  </button>
                ))}
              </div>
            ) : <p className="rounded-md bg-bg-2 px-3 py-4 text-xs text-fg-3">{t("Import some clips or pictures first, then come back here.")}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {choice("Sound", music, setMusic, [...sounds.map((item) => [item.id, item.name] as const), ["none", t("No sound")]])}
            {choice("Music", own ? "keep" : remix ? "remix" : "keep", (value) => setRemix(value === "remix"), own || music === "none" ? [["keep", t("Keep it as it is")]] : [["remix", t("Remix it: faster, chopped, louder")], ["keep", t("Keep it as it is")]])}
            {choice("Length", String(seconds), (value) => setSeconds(Number(value)), LENGTHS.map((value) => [String(value), t("{value} seconds", { value: String(value) })]))}
            {choice("Shape", shape, (value) => setShape(value as typeof shape), SHAPES.map(([value, label]) => [value, t(label)]))}
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs"><Label htmlFor={`${id}-wild`}>{t("Wildness")}</Label><span className="text-fg-3">{t(WILDNESS_NAMES[wildness - 1])}</span></div>
            <Slider id={`${id}-wild`} aria-label={t("Wildness")} min={1} max={5} step={1} value={[wildness]} disabled={work !== null} onValueChange={([value]) => setWildness(value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-words`} className="text-xs">{t("Words to show, one title per line (optional)")}</Label>
            <Textarea id={`${id}-words`} rows={3} value={words} disabled={work !== null} onChange={(event) => setWords(event.target.value)} className="text-[13px]" />
          </div>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <Label htmlFor={`${id}-scenes`} className="text-xs">{t("3D scenes")}</Label>
              <p className="text-[11px] text-fg-3">{t("Some shots become 3D scenes with your pictures, your words and the people in them.")}</p>
            </div>
            <Switch id={`${id}-scenes`} checked={scenes} disabled={work !== null} onCheckedChange={setScenes} />
          </div>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <Label htmlFor={`${id}-softer`} className="text-xs">{t("Softer flashes")}</Label>
              <p className="text-[11px] text-fg-3">{t("At most three flashes in any second, safer for people sensitive to them.")}</p>
            </div>
            <Switch id={`${id}-softer`} checked={softer} disabled={work !== null} onCheckedChange={setSofter} />
          </div>
          {work && <div className="space-y-1.5" role="status"><div className="flex items-center gap-2 text-xs"><Music size={13} aria-hidden />{t(work.label)}</div><Progress value={work.share * 100} /></div>}
          {error && <Alert variant="destructive"><AlertDescription>{t(error)}</AlertDescription></Alert>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => { job.current?.abort(); close(); }}>{t("Cancel")}</Button>
          <Button disabled={work !== null || !chosen.size} onClick={() => void make()}>{t("Make the edit")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
