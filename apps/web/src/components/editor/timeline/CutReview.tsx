/** The review of proposed cuts: a bar over the timeline and the cuts themselves, red on the tracks they go through. */
import { useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronLeft, ChevronRight, Music, Play, Scissors, X } from "lucide-react";
import { Button, Progress, Slider, Switch } from "@openreel/ui";
import type { Track } from "@openreel/core";
import { useT } from "@openreel/i18n/react";
import { translateNow } from "@openreel/i18n/translate";
import { applyReview, clipLayout, hearCut, retuneSilences, skipCutsWhilePlaying } from "../../../services/cut-review";
import { useCutReviewStore, type CutReviewKind, type ReviewCut } from "../../../stores/cut-review-store";
import { toast } from "../../../stores/notification-store";
import { useProjectStore } from "../../../stores/project-store";
import { useTimelineStore } from "../../../stores/timeline-store";
import { useUIStore } from "../../../stores/ui-store";
import "./cut-review.css";

const TITLES: Record<CutReviewKind, string> = { silences: "Cut out silences", fillers: "Remove filler words", pauses: "Remove pauses" };

const seconds = (value: number) => value.toFixed(1);

export function CutReviewBar() {
  const t = useT();
  const { review, listening, focusId, skip, close, change, toggleTrack, setSkip } = useCutReviewStore();
  const tracks = useProjectStore((state) => state.project.timeline.tracks);
  const busy = useUIStore((state) => state.exportState.isExporting);

  useEffect(() => skipCutsWhilePlaying(), []);
  // Any other edit moves the clips away from under the cuts, so the review ends instead of cutting the wrong place.
  useEffect(() => {
    if (review && review.layout !== clipLayout(useProjectStore.getState().project)) {
      close();
      toast.info(translateNow("Cut review closed"), translateNow("The timeline changed. Look for the cuts again."));
    }
  }, [tracks, review, close]);

  if (listening) {
    const percent = Math.round(listening.share * 100), title = listening.task === "fillers" ? t("Listening for filler words…") : t("Listening for silences…");
    return (
      <section className="cut-review" aria-label={t("Cut review")}>
        <strong>{title}</strong>
        <Progress className="cut-review-progress" aria-label={title} value={percent} />
        {listening.message && <span aria-live="polite">{t(listening.message)}</span>}
        <span className="cut-review-end"><Button type="button" variant="ghost" size="sm" onClick={() => close()}>{t("Cancel")}</Button></span>
      </section>
    );
  }
  if (!review) return null;

  const { cuts, tuning } = review;
  const on = cuts.filter((cut) => cut.on), saved = on.reduce((sum, cut) => sum + cut.end - cut.start, 0);
  const index = cuts.findIndex((cut) => cut.id === focusId), focused = cuts[index];
  const own = tracks.find((track) => track.clips.some((clip) => clip.id === review.clipId))?.id;
  // Only tracks with sound that lies under a cut: for the others there is nothing to choose.
  const others = tracks.filter((track) => track.type === "audio" && track.id !== own && !track.locked &&
    track.clips.some((clip) => cuts.some((cut) => clip.startTime < cut.end && clip.startTime + clip.duration > cut.start)));
  const step = (by: number) => {
    if (!cuts.length) return;
    const now = useTimelineStore.getState().playheadPosition;
    const from = index >= 0 ? index + by : by >= 0 ? Math.max(0, cuts.findIndex((cut) => cut.end > now)) : cuts.length - 1;
    hearCut(cuts[(from + cuts.length) % cuts.length].id);
  };
  const cut = () => {
    const outcome = applyReview();
    if (outcome.success) toast.success(t("Cuts made: {count}", { count: String(on.length) }), t("The video is {seconds} s shorter. Undo brings everything back.", { seconds: seconds(outcome.removed ?? saved) }));
    else toast.error(t("Nothing was cut"), outcome.message);
  };
  const tune = (label: string, value: number, min: number, max: number, by: number, text: string, onChange: (value: number) => void) => (
    <label className="cut-review-tune">
      <span>{label}</span>
      <Slider aria-label={label} min={min} max={max} step={by} value={[value]} onValueChange={([next]) => onChange(next)} />
      <output>{text}</output>
    </label>
  );

  return (
    <section className="cut-review" aria-label={t("Cut review")} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
      <strong>{t(TITLES[review.kind])}</strong>
      <span className="cut-review-sum" aria-live="polite" data-testid="cut-review-sum">
        {cuts.length ? t("Cuts: {on} of {all}, {seconds} s shorter", { on: String(on.length), all: String(cuts.length), seconds: seconds(saved) }) : t("Nothing this quiet. Raise the level or allow shorter pauses.")}
      </span>
      <span className="cut-review-hear">
        <Button type="button" variant="ghost" size="icon" aria-label={t("Hear the cut before")} title={t("Hear the cut before")} disabled={!cuts.length} onClick={() => step(-1)}><ChevronLeft aria-hidden /></Button>
        <Button type="button" variant="ghost" size="sm" disabled={!cuts.length} title={t("Plays this place the way it will sound")} onClick={() => step(0)}><Play aria-hidden />{index >= 0 ? t("Hear cut {number}", { number: String(index + 1) }) : t("Hear a cut")}</Button>
        <Button type="button" variant="ghost" size="icon" aria-label={t("Hear the next cut")} title={t("Hear the next cut")} disabled={!cuts.length} onClick={() => step(1)}><ChevronRight aria-hidden /></Button>
        {focused && <Button type="button" variant="secondary" size="sm" onClick={() => change(focused.id, { on: !focused.on })}>{focused.on ? t("Keep this part") : t("Cut this part")}</Button>}
      </span>
      {tuning && <>
        {tune(t("Quieter than"), tuning.settings.threshold, -70, -20, 1, `${tuning.settings.threshold} dB`, (threshold) => retuneSilences({ threshold }))}
        {tune(t("Longer than"), tuning.settings.minSilenceDuration, 0.2, 3, 0.1, `${seconds(tuning.settings.minSilenceDuration)} s`, (minSilenceDuration) => retuneSilences({ minSilenceDuration }))}
        {tune(t("Breath to leave"), tuning.settings.paddingBefore, 0, 0.5, 0.05, `${tuning.settings.paddingBefore.toFixed(2)} s`, (pad) => retuneSilences({ paddingBefore: pad, paddingAfter: pad }))}
      </>}
      {others.map((track) => (
        <label key={track.id} className="cut-review-check" title={t("On: this track keeps playing and is not cut, as music should.")}>
          <Switch checked={review.leaveTrackIds.includes(track.id)} onCheckedChange={() => toggleTrack(track.id)} aria-label={t("Don't cut {track}", { track: track.name })} />
          <Music aria-hidden />{t("Don't cut {track}", { track: track.name })}
        </label>
      ))}
      <label className="cut-review-check">
        <Switch checked={skip} onCheckedChange={setSkip} aria-label={t("Play without the red parts")} />
        {t("Play without the red parts")}
      </label>
      <span className="cut-review-end">
        <Button type="button" variant="ghost" size="sm" onClick={() => close()}><X aria-hidden />{t("Cancel")}</Button>
        <Button type="button" size="sm" disabled={!on.length || busy} onClick={cut}><Scissors aria-hidden />{t("Make the cuts")}</Button>
      </span>
    </section>
  );
}

/** The cuts on the tracks. A click keeps a part or cuts it again, the edges can be dragged. */
export function CutZones({ tracks, rowHeights, pixelsPerSecond, scrollX, viewportWidth, originX = 0 }: {
  tracks: readonly Track[];
  rowHeights: ReadonlyMap<string, number>;
  pixelsPerSecond: number;
  scrollX: number;
  viewportWidth: number;
  originX?: number;
}) {
  const t = useT();
  const { review, focusId, change, focus } = useCutReviewStore();
  const drag = useRef<{ id: string; edge: "start" | "end"; offset: number } | null>(null);
  const rows = useMemo(() => {
    let top = 0;
    return tracks.map((track) => {
      const row = { id: track.id, top, height: rowHeights.get(track.id) ?? 0, locked: track.locked || track.syncLock === false };
      top += row.height;
      return row;
    });
  }, [tracks, rowHeights]);
  if (!review) return null;
  const from = scrollX / pixelsPerSecond - 1, to = (scrollX + viewportWidth) / pixelsPerSecond + 1;
  const cutRows = rows.filter((row) => row.height > 0 && !row.locked && !review.leaveTrackIds.includes(row.id));
  const height = rows.reduce((sum, row) => sum + row.height, 0);

  const grab = (cut: ReviewCut, edge: "start" | "end") => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { id: cut.id, edge, offset: event.clientX - cut[edge] * pixelsPerSecond };
      focus(cut.id);
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const held = drag.current;
      if (held?.id === cut.id && held.edge === edge) change(cut.id, { [edge]: (event.clientX - held.offset) / pixelsPerSecond });
    },
    onPointerUp: () => { drag.current = null; },
    onPointerCancel: () => { drag.current = null; },
  });

  return (
    <div className="cut-zones" style={{ height, left: originX }}>
      {review.cuts.filter((cut) => cut.end > from && cut.start < to).map((cut) => {
        const width = Math.max(3, (cut.end - cut.start) * pixelsPerSecond), length = cut.end - cut.start;
        const name = cut.text
          ? t("“{text}” at {time} s, {length} s", { text: cut.text, time: seconds(cut.start), length: length.toFixed(2) })
          : t("Silence at {time} s, {length} s", { time: seconds(cut.start), length: length.toFixed(2) });
        return (
          <div key={cut.id} className="cut-zone" data-on={cut.on} data-focus={cut.id === focusId} style={{ left: cut.start * pixelsPerSecond, width }}>
            {cutRows.map((row) => <i key={row.id} style={{ top: row.top, height: row.height }} />)}
            <button type="button" className="cut-zone-body" aria-pressed={cut.on} aria-label={name} title={`${name}\n${cut.on ? t("Click to keep this part") : t("Click to cut this part")}`}
              onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => { event.stopPropagation(); focus(cut.id); change(cut.id, { on: !cut.on }); }} />
            {cut.on && width >= 16 && (["start", "end"] as const).map((edge) => (
              <span key={edge} className="cut-zone-edge" data-edge={edge} title={t("Drag to change where the cut is")} {...grab(cut, edge)} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} />
            ))}
          </div>
        );
      })}
    </div>
  );
}
