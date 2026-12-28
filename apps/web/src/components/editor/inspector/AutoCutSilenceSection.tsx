import { useEffect } from "react";
import { Button, Progress } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { Search } from "@/icons/lucide-compat";
import { startSilenceReview } from "../../../services/cut-review";
import { useCutReviewStore } from "../../../stores/cut-review-store";
import { useProjectStore } from "../../../stores/project-store";

export interface SilenceActivity {
  stage: 2 | 3 | 4;
  status: "running" | "ready" | "done";
  progress: number;
  message: string;
}

/** Finds the silences of a clip. The review bar over the timeline does the rest: nothing is cut from here. */
export function AutoCutSilenceSection({ clipId, onActivity }: { clipId: string; onActivity?: (activity: SilenceActivity | null) => void }) {
  const t = useT();
  const hasAudio = useProjectStore((state) => {
    const media = state.project.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === clipId)?.mediaId;
    const type = state.project.mediaLibrary.items.find((item) => item.id === media)?.type;
    return type === "audio" || type === "video";
  });
  const share = useCutReviewStore((state) => (state.listening?.clipId === clipId ? state.listening.share : null));
  const reviewing = useCutReviewStore((state) => state.review?.kind === "silences" && state.review.clipId === clipId);
  const ended = useCutReviewStore((state) => state.ended);

  useEffect(() => {
    if (!onActivity) return;
    if (share !== null) onActivity({ stage: 2, status: "running", progress: Math.round(share * 100), message: t("Listening for silences…") });
    else if (reviewing) onActivity({ stage: 3, status: "ready", progress: 100, message: t("The cuts are red on the timeline. Hear them, then cut.") });
    else if (ended === "cut") onActivity({ stage: 4, status: "done", progress: 100, message: t("Silence Removed") });
    else onActivity(null);
  }, [share, reviewing, ended, onActivity, t]);

  if (!hasAudio) return null;
  return (
    <div className="space-y-3">
      {share !== null ? (
        <Progress aria-label={t("Listening for silences…")} value={Math.round(share * 100)} className="h-1" />
      ) : (
        <Button type="button" className="h-8 w-full gap-1.5 text-xs" disabled={reviewing} onClick={() => void startSilenceReview(clipId)}>
          <Search size={14} aria-hidden />
          {t("Find silences")}
        </Button>
      )}
      <p className="text-[11px] leading-4 text-fg-3">
        {reviewing ? t("The cuts are red on the timeline. Hear them, then cut.") : t("Every cut is shown on the timeline first. Nothing is cut until you say so.")}
      </p>
    </div>
  );
}
