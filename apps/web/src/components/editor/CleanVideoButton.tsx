import { Button } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { Sparkles } from "lucide-react";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore } from "../../stores/ui-store";
import { canTrack } from "./OpenTrack";

/** One click takes the noise out of a video, a second click puts it back. The settings are under Effects, as for any effect. */
export function CleanVideoButton({ clipId }: { readonly clipId: string }) {
  const t = useT(), clip = useProjectStore((state) => state.project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId));
  const usable = useProjectStore((state) => canTrack(state.project, clip)), exporting = useUIStore((state) => state.exportState.isExporting);
  const cleaned = clip?.effects.find((effect) => effect.type === "look-clean" && effect.enabled);
  return usable ? <Button variant="secondary" size="sm" className="w-full gap-1.5 aria-pressed:text-accent" disabled={exporting} aria-pressed={Boolean(cleaned)} data-testid="clean-video"
    onClick={() => { const store = useProjectStore.getState(); if (cleaned) store.removeVideoEffect(clipId, cleaned.id); else void store.addVideoEffect(clipId, "look-clean"); }}>
    <Sparkles size={13} aria-hidden />{t("Clean up video")}</Button> : null;
}
