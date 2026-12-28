import { useState } from "react";
import { sceneOfClip, type Clip, type Project } from "@openreel/core";
import { Button } from "@openreel/ui";
import { Layers, Plus } from "lucide-react";
import { translateNow } from "@openreel/i18n/translate";
import { useT } from "@openreel/i18n/react";
import { toast } from "../../stores/notification-store";
import { useProjectStore } from "../../stores/project-store";

export const hasLayers = (project: Project, clip: Clip): boolean => {
  const type = project.mediaLibrary.items.find((item) => item.id === clip.mediaId)?.type;
  return type === "video" || type === "image" || !!sceneOfClip(project, clip);
};

async function start(run: (layers: typeof import("../../services/layers/layers")) => Promise<{ ok: boolean; message?: string }>): Promise<void> {
  try {
    const done = await run(await import("../../services/layers/layers"));
    if (!done.ok) toast.warning(translateNow("Layers"), done.message ? translateNow(done.message) : undefined);
  } catch (error) {
    toast.error(translateNow("Layers"), error instanceof Error ? error.message : String(error));
  }
}

export const openClipLayers = (clipId: string): Promise<void> => start((layers) => layers.openLayers(clipId));

/** Opens the clip's layers, and with `add` also offers a new empty clip made of layers. */
export function OpenLayers({ clipId, add = false }: { readonly clipId?: string; readonly add?: boolean }) {
  const t = useT(), [busy, setBusy] = useState(false);
  const usable = useProjectStore((state) => { const clip = clipId && state.project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId); return !!clip && hasLayers(state.project, clip); });
  const go = (work: Promise<void>) => { setBusy(true); void work.finally(() => setBusy(false)); };
  if (!usable && !add) return null;
  return (
    <section className={`open-layers space-y-2 p-3 ${add ? "border-t border-border" : "border-b border-border"}`} aria-label={t("Layers")} aria-busy={busy}>
      {add && <p className="text-[11px] leading-snug text-fg-3">{t("For detailed work: layers, keys with curves, masks, 3D and tracking in a window of their own.")}</p>}
      {(usable || add) && <Button variant="secondary" size="sm" className="w-full gap-1.5" disabled={busy || !usable} onClick={() => go(openClipLayers(clipId!))}><Layers size={13} aria-hidden />{t("Open clip as layers")}</Button>}
      {add && <Button variant="ghost" size="sm" className="w-full gap-1.5" disabled={busy} onClick={() => go(start((layers) => layers.addLayersClip()))}><Plus size={13} aria-hidden />{t("Add empty layers clip")}</Button>}
    </section>
  );
}
