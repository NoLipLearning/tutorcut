import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Clip, MediaItem, PlanarTrackData, Project, Rectangle, TrackingData } from "@openreel/core";
import { trackQualityRuns } from "@openreel/core/video/motion-track-data";
import { planarCornersAt } from "@openreel/core/video/planar-track";
import { Button, Input, Progress, ScrollArea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch, ToggleGroup, ToggleGroupItem } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { translateNow } from "@openreel/i18n/translate";
import { ArrowDown, Circle, EyeOff, Film, Image as ImageIcon, Lightbulb, Square, Type, Video, X } from "lucide-react";
import { getMotionTrackingBridge } from "../../bridges/motion-tracking-bridge";
import { getPlanarTrackBridge } from "../../bridges/planar-track-bridge";
import { readMotionTrackingAnalysis, removeMotionTracking } from "../../services/motion-tracking-edit";
import { applicationTargets } from "../../services/planar-track-apply";
import { readPlanarTrackAnalysis } from "../../services/planar-track-edit";
import { changeFollower, coverSurface, followWithEffect, followWithItem, followWithMedia, followWithShape, followWithText, followWithTheCamera, stopFollowing, whatFollows } from "../../services/track-attach";
import { useMotionTrackingOverlayStore } from "../../stores/motion-tracking-overlay-store";
import { toast } from "../../stores/notification-store";
import { defaultPlanarCorners, usePlanarTrackOverlayStore } from "../../stores/planar-track-overlay-store";
import { useProjectStore } from "../../stores/project-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useTrackPanelStore } from "../../stores/track-panel-store";
import { SoundRow } from "./inspector/SimpleAudioProperties";
import { MotionTrackQualityStrip } from "./inspector/MotionTrackQualityStrip";

/** The tracker calls a frame lost below this. */
const SURE = 0.6, SURE_SURFACE = 0.5;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;

function nameOf(project: Project, id: string, t: (key: string) => string): string {
  const text = project.textClips?.find((clip) => clip.id === id);
  if (text) return `${t("Text")}: ${text.text}`;
  const shape = project.shapeClips?.find((clip) => clip.id === id);
  if (shape) return t(shape.shapeType === "arrow" ? "Arrow" : shape.shapeType === "circle" ? "Circle" : shape.shapeType === "rectangle" ? "Frame" : "Shape");
  if (project.svgClips?.some((clip) => clip.id === id) || project.stickerClips?.some((clip) => clip.id === id)) return t("Sticker");
  const clip = project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === id);
  return project.mediaLibrary.items.find((item) => item.id === clip?.mediaId)?.name ?? t("Clip");
}

/** Put a box on something, press Track, choose what follows it. */
export function TrackPanel({ clipId }: { readonly clipId: string }) {
  const project = useProjectStore((state) => state.project), [kind, setKind] = useState<"thing" | "surface">(() => (readPlanarTrackAnalysis(clipId) && !readMotionTrackingAnalysis(clipId) ? "surface" : "thing"));
  const t = useT(), { close } = useTrackPanelStore.getState();
  const clip = project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId), media = project.mediaLibrary.items.find((item) => item.id === clip?.mediaId);
  const locked = !!project.timeline.tracks.find((track) => track.id === clip?.trackId)?.locked;
  // Tracking starts from what is on the screen, so the playhead has to be on this clip.
  useEffect(() => {
    const { playheadPosition, seekTo } = useTimelineStore.getState();
    if (clip && (playheadPosition < clip.startTime || playheadPosition >= clip.startTime + clip.duration)) seekTo(clip.startTime);
  }, [clipId]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the panel opens
  if (!clip || !media) return null;
  return (
    <section className="track-panel" aria-label={t("Track something")} data-testid="track-panel">
      <header><h2>{t("Track something")}</h2><Button size="sm" onClick={close}>{t("Done")}</Button></header>
      <ScrollArea className="min-h-0 flex-1">
        <fieldset className="simple-audio" disabled={locked}>
          <ToggleGroup type="single" value={kind} onValueChange={(next) => { if (next) setKind(next as typeof kind); }} aria-label={t("What to track")} className="grid grid-cols-2 gap-1">
            <ToggleGroupItem value="thing" className="h-8 text-xs">{t("A person or thing")}</ToggleGroupItem>
            <ToggleGroupItem value="surface" className="h-8 text-xs">{t("A screen or sign")}</ToggleGroupItem>
          </ToggleGroup>
          {kind === "thing" ? <Thing key={clipId} project={project} clip={clip} media={media} /> : <Surface key={clipId} project={project} clip={clip} media={media} />}
        </fieldset>
      </ScrollArea>
    </section>
  );
}

interface PartProps { readonly project: Project; readonly clip: Clip; readonly media: MediaItem }

/** The frame of the clip under the playhead. */
function useFrame(project: Project, clip: Clip) {
  const fps = project.settings.frameRate, frames = Math.max(1, Math.ceil(clip.duration * fps - 1e-6));
  const frame = useTimelineStore((state) => Math.max(0, Math.min(frames - 1, Math.round((state.playheadPosition - clip.startTime) * fps))));
  return { frame, frames, go: (to: number) => useTimelineStore.getState().seekTo(clip.startTime + to / fps) };
}

/** Runs one thing at a time and says what went wrong. */
function useWork() {
  const [busy, setBusy] = useState(false), running = useRef(false);
  const run = async (work: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true; setBusy(true);
    try { await work(); } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/cancelled/i.test(message)) toast.error(translateNow("Track something"), translateNow(message));
    } finally { running.current = false; setBusy(false); }
  };
  return { busy, run };
}

function Thing({ project, clip, media }: PartProps) {
  const t = useT(), { frame, frames, go } = useFrame(project, clip), { busy, run } = useWork(), bridge = getMotionTrackingBridge();
  const { width, height } = media.metadata, data = readMotionTrackingAnalysis(clip.id)?.data ?? null;
  const overlay = useMotionTrackingOverlayStore, [region, setRegion] = useState<Rectangle>(() => boxAt(data, frame) ?? { x: Math.round(width * 0.4), y: Math.round(height * 0.35), width: Math.round(width * 0.2), height: Math.round(height * 0.3) });
  const [moved, setMoved] = useState(false), [tracking, setTracking] = useState<{ readonly from: number; readonly share: number } | null>(null), [progress, setProgress] = useState(0);

  useEffect(() => {
    overlay.getState().open({ clipId: clip.id, region, mediaWidth: width, mediaHeight: height, searchMargin: Math.round(Math.max(width, height) / 30) });
    return () => overlay.getState().close(clip.id);
  }, [clip.id, width, height]); // eslint-disable-line react-hooks/exhaustive-deps -- opened once; what changes later goes through `show`
  const show = (next: Rectangle) => { setRegion(next); overlay.getState().mirror(clip.id, next); };
  // Away from the frame where it was drawn, the box goes back to the track.
  useEffect(() => { const at = boxAt(data, frame); setMoved(false); if (at) show(at); }, [data, frame]); // eslint-disable-line react-hooks/exhaustive-deps
  const drags = overlay((state) => (state.clipId === clip.id ? state.editRevision : 0));
  useEffect(() => {
    const drawn = overlay.getState();
    if (drags && drawn.clipId === clip.id && drawn.region) { setRegion({ ...drawn.region }); setMoved(true); }
  }, [drags]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => bridge.subscribe((state) => setProgress(state.progress)), [bridge]);
  useEffect(() => () => { if (bridge.getState().isTracking) bridge.cancelTracking(); }, [bridge, clip.id]);

  const track = (work: () => Promise<unknown>) => run(async () => { try { await work(); setMoved(false); } finally { setTracking(null); } });
  const around = () => track(async () => {
    const back = frame / Math.max(1, frames - 1);
    // The way back to the start of the clip comes first, then the rest.
    let half = 0;
    const watch = bridge.subscribe((state) => {
      const next = state.currentJob?.options.direction === "forward" && frame > 0 ? 1 : 0;
      if (next !== half) { half = next; setTracking({ from: back, share: 1 - back }); }
    });
    setTracking(frame > 0 ? { from: 0, share: back } : { from: 0, share: 1 });
    try { await bridge.trackAround(clip.id, region, frame, { confidenceThreshold: SURE }); } finally { watch(); }
  });
  const fix = () => track(async () => { setTracking({ from: 0, share: 1 }); await bridge.track(clip.id, region, { anchorFrame: frame, direction: "forward", merge: true, confidenceThreshold: SURE }); });

  return (
    <>
      {tracking ? (
        <Working value={(tracking.from + (tracking.share * progress) / 100) * 100} onCancel={() => bridge.cancelTracking()} />
      ) : !data ? (
        <>
          <p className="simple-hint">{t("In the picture, put the box on what you want to follow. Then press Track it.")}</p>
          <Button className="simple-audio-main" disabled={busy} onClick={() => void around()}>{t("Track it")}</Button>
        </>
      ) : (
        <Quality data={data} frames={frames} frame={frame} go={go} threshold={SURE} moved={moved} busy={busy} onFix={() => void fix()} onAgain={() => void around()} fixHint={t("If the box slips off, go to that moment, put the box back and press Fix from here.")} />
      )}
      {data && !tracking && <WhatFollows project={project} clip={clip} busy={busy} run={run} />}
    </>
  );
}

/** The box around the tracked thing at a frame, in pixels of the footage. */
function boxAt(data: TrackingData | null, frame: number): Rectangle | null {
  if (!data?.keyframes.length) return null;
  const key = data.keyframes.reduce((best, one) => (Math.abs(one.frame - frame) < Math.abs(best.frame - frame) ? one : best)), scale = key.scale ?? 1;
  const width = Math.round(data.region.width * scale), height = Math.round(data.region.height * scale);
  return { x: Math.round(key.position.x - width / 2), y: Math.round(key.position.y - height / 2), width, height };
}

function Working({ value, onCancel }: { readonly value: number; readonly onCancel: () => void }) {
  const t = useT();
  return (
    <div role="status" className="space-y-2" data-testid="track-progress">
      <div className="flex items-center justify-between text-xs"><span>{t("Tracking… {percent}%", { percent: String(Math.round(value)) })}</span><Button variant="ghost" size="sm" onClick={onCancel}>{t("Cancel")}</Button></div>
      <Progress value={value} aria-label={t("Tracking progress")} />
    </div>
  );
}

function Quality({ data, frames, frame, go, threshold, moved, busy, onFix, onAgain, fixHint }: {
  readonly data: TrackingData; readonly frames: number; readonly frame: number; readonly go: (frame: number) => void; readonly threshold: number;
  readonly moved: boolean; readonly busy: boolean; readonly onFix: () => void; readonly onAgain: () => void; readonly fixHint: string;
}) {
  const t = useT(), slips: { start: number; end: number }[] = [];
  for (const run of trackQualityRuns(data)) {
    const last = slips[slips.length - 1];
    if (run.kind !== "lost") continue;
    if (last && run.start - last.end <= data.frameRate / 2) last.end = run.end; else slips.push({ start: run.start, end: run.end });
  }
  return (
    <div className="space-y-2" data-testid="track-quality">
      <MotionTrackQualityStrip data={data} frameCount={frames} selectedFrame={frame} threshold={threshold} onSelect={go} />
      {slips.length === 0 ? <p className="simple-hint" role="status">{t("Followed from start to end.")} {fixHint}</p> : (
        <>
          <p className="simple-hint" role="status">{t("Here the track may have slipped. Go there, put the box back and press Fix from here.")}</p>
          <ul className="track-slips">{slips.slice(0, 6).map((slip) => (
            <li key={slip.start}><Button variant="ghost" size="sm" onClick={() => go(slip.start)}>{t("Go to {time}", { time: clock(slip.start / data.frameRate) })}</Button></li>
          ))}</ul>
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" variant={moved ? "default" : "secondary"} disabled={busy || !moved} onClick={onFix}>{t("Fix from here")}</Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={onAgain}>{t("Track again")}</Button>
      </div>
    </div>
  );
}

function PickMedia({ project, label, disabled, onPick }: { readonly project: Project; readonly label: string; readonly disabled: boolean; readonly onPick: (mediaId: string) => void }) {
  const items = project.mediaLibrary.items.filter((item) => item.type === "image" || item.type === "video"), t = useT();
  return (
    <Select value="" disabled={disabled || !items.length} onValueChange={onPick}>
      <SelectTrigger aria-label={label} className="h-8 min-w-0 text-xs"><SelectValue placeholder={items.length ? label : t("Import a picture first")} /></SelectTrigger>
      <SelectContent>{items.map((item) => <SelectItem key={item.id} value={item.id}>{item.type === "image" ? <ImageIcon size={13} aria-hidden className="mr-1.5 inline" /> : <Film size={13} aria-hidden className="mr-1.5 inline" />}{item.name}</SelectItem>)}</SelectContent>
    </Select>
  );
}

function WhatFollows({ project, clip, busy, run }: { readonly project: Project; readonly clip: Clip; readonly busy: boolean; readonly run: (work: () => Promise<unknown>) => Promise<void> }) {
  const t = useT(), [text, setText] = useState(""), follows = whatFollows(project, clip.id), now = () => useTimelineStore.getState().playheadPosition;
  const button = (icon: ReactNode, label: string, work: () => Promise<unknown>, disabled = false) => (
    <Button variant="secondary" size="sm" className="h-auto flex-col gap-1 py-2 text-[11px]" disabled={busy || disabled} onClick={() => void run(work)}>{icon}{label}</Button>
  );
  const tied = new Set(follows.items.map((item) => item.id)), end = clip.startTime + clip.duration;
  const others = [
    ...project.timeline.tracks.filter((track) => track.type !== "audio").flatMap((track) => track.clips), ...(project.textClips ?? []), ...(project.shapeClips ?? []), ...(project.svgClips ?? []), ...(project.stickerClips ?? []),
  ].filter((one) => one.id !== clip.id && !tied.has(one.id) && one.startTime < end && one.startTime + one.duration > clip.startTime && !project.timeline.tracks.find((track) => track.id === one.trackId)?.locked);
  return (
    <div className="space-y-3" data-testid="track-follow">
      <h3 className="track-heading">{t("What should follow it?")}</h3>
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); if (text.trim()) void run(async () => { await followWithText(clip.id, text.trim(), now()); setText(""); }); }}>
        <Input value={text} onChange={(event) => setText(event.target.value)} aria-label={t("Text that follows")} placeholder={t("Type a name or label")} className="h-8 text-xs md:text-xs" />
        <Button type="submit" size="sm" variant="secondary" className="gap-1.5" disabled={busy || !text.trim()}><Type size={13} aria-hidden />{t("Add text")}</Button>
      </form>
      <div className="grid grid-cols-3 gap-2">
        {button(<ArrowDown size={16} aria-hidden />, t("Arrow"), () => followWithShape(clip.id, "arrow", now()))}
        {button(<Circle size={16} aria-hidden />, t("Circle"), () => followWithShape(clip.id, "circle", now()))}
        {button(<Square size={16} aria-hidden />, t("Frame"), () => followWithShape(clip.id, "rectangle", now()))}
        {button(<EyeOff size={16} aria-hidden />, t("Hide it"), () => followWithEffect(clip.id, "spot-hide"))}
        {button(<Lightbulb size={16} aria-hidden />, t("Spotlight"), () => followWithEffect(clip.id, "spot-light"))}
        {button(<Video size={16} aria-hidden />, t("Camera"), () => followWithTheCamera(clip.id, { zoom: 1.6, smoothing: 60 }), !!follows.camera)}
      </div>
      <PickMedia project={project} label={t("Cover it with a picture or clip")} disabled={busy} onPick={(id) => void run(() => followWithMedia(clip.id, id))} />
      {others.length > 0 && (
        <Select value="" disabled={busy} onValueChange={(id) => void run(() => followWithItem(clip.id, id, now()))}>
          <SelectTrigger aria-label={t("Something on the timeline")} className="h-8 min-w-0 text-xs"><SelectValue placeholder={t("Something on the timeline")} /></SelectTrigger>
          <SelectContent>{others.map((one) => <SelectItem key={one.id} value={one.id}>{nameOf(project, one.id, t)}</SelectItem>)}</SelectContent>
        </Select>
      )}
      {(follows.items.length > 0 || follows.spots.length > 0 || follows.camera) && <h3 className="track-heading">{t("Following now")}</h3>}
      {follows.camera && (
        <Follower name={t("Camera")} busy={busy} onStop={() => run(() => stopFollowing(clip.id, { camera: true }))}>
          <SoundRow clipId={`${clip.id}:camera`} label="Zoom" value={Math.round(follows.camera.zoom * 100)} min={100} max={400} step={5} unit="%" settle={150} onChange={(zoom) => followWithTheCamera(clip.id, { zoom: zoom / 100, smoothing: whatFollows(useProjectStore.getState().project, clip.id).camera?.smoothing ?? 60 })} />
          <SoundRow clipId={`${clip.id}:camera`} label="Smoothness" value={follows.camera.smoothing} min={0} max={100} step={5} unit="%" settle={150} onChange={(smoothing) => followWithTheCamera(clip.id, { smoothing, zoom: whatFollows(useProjectStore.getState().project, clip.id).camera?.zoom ?? 1.6 })} />
        </Follower>
      )}
      {follows.spots.map((effect) => (
        <Follower key={effect.id} name={t(effect.type === "spot-hide" ? "Hidden spot" : "Spotlight")} busy={busy} onStop={() => run(() => stopFollowing(clip.id, { spot: effect.id }))}>
          <Look clipId={clip.id} effectId={effect.id} type={effect.type} params={effect.params} />
        </Follower>
      ))}
      {follows.items.map(({ id, options }) => {
        const { width, height } = project.settings, change = (next: Parameters<typeof changeFollower>[2]) => changeFollower(clip.id, id, next);
        const offset = () => whatFollows(useProjectStore.getState().project, clip.id).items.find((item) => item.id === id)?.options.offset ?? options.offset;
        return (
          <Follower key={id} name={nameOf(project, id, t)} busy={busy} onStop={() => run(() => removeMotionTracking(id))}>
            <SoundRow clipId={id} label="Left / right" value={Math.round((options.offset.x / width) * 100)} min={-100} max={100} step={1} unit="%" settle={150} onChange={(x) => change({ offset: { ...offset(), x: (x / 100) * width } })} />
            <SoundRow clipId={id} label="Up / down" value={Math.round((options.offset.y / height) * 100)} min={-100} max={100} step={1} unit="%" settle={150} onChange={(y) => change({ offset: { ...offset(), y: (y / 100) * height } })} />
            <Turn label={t("Grows with it")} checked={options.applyScale} disabled={busy} onChange={(applyScale) => void run(() => change({ applyScale }))} />
            <Turn label={t("Turns with it")} checked={options.applyRotation} disabled={busy} onChange={(applyRotation) => void run(() => change({ applyRotation }))} />
          </Follower>
        );
      })}
    </div>
  );
}

function Follower({ name, busy, onStop, children }: { readonly name: string; readonly busy: boolean; readonly onStop: () => void; readonly children?: ReactNode }) {
  const t = useT();
  return (
    <div className="track-follower" role="group" aria-label={name}>
      <div><span title={name}>{name}</span><Button variant="ghost" size="icon-sm" disabled={busy} aria-label={t("Stop following: {name}", { name })} title={t("Stop following")} onClick={onStop}><X size={13} aria-hidden /></Button></div>
      {children}
    </div>
  );
}

function Turn({ label, checked, disabled, onChange }: { readonly label: string; readonly checked: boolean; readonly disabled: boolean; readonly onChange: (on: boolean) => void }) {
  return <label className="flex items-center justify-between text-xs">{label}<Switch checked={checked} disabled={disabled} onCheckedChange={onChange} /></label>;
}

/** The one or two settings of a spot people change most; the rest is with the clip's effects. */
function Look({ clipId, effectId, type, params }: { readonly clipId: string; readonly effectId: string; readonly type: string; readonly params: Readonly<Record<string, unknown>> }) {
  const t = useT(), set = (next: Record<string, unknown>) => useProjectStore.getState().updateVideoEffect(clipId, effectId, next);
  if (type === "spot-light") return <SoundRow clipId={effectId} label="Darken the rest" value={Number(params.dim ?? 65)} min={0} max={100} step={1} unit="%" onChange={(dim) => { set({ dim }); }} />;
  return (
    <ToggleGroup type="single" value={String(params.style ?? "blur")} onValueChange={(style) => { if (style) set({ style }); }} aria-label={t("How to hide it")} className="grid grid-cols-3 gap-1">
      {([["blur", "Blur"], ["pixels", "Pixels"], ["solid", "Black"]] as const).map(([value, label]) => <ToggleGroupItem key={value} value={value} className="h-7 text-[11px]">{t(label)}</ToggleGroupItem>)}
    </ToggleGroup>
  );
}

/** The corners as a point track, so the same strip can draw how sure the tracker was. */
const asPoints = (data: PlanarTrackData): TrackingData => ({
  trackId: data.trackId, clipId: data.clipId, frameRate: data.frameRate, region: { x: 0, y: 0, width: 1, height: 1 }, confidence: data.confidence, lostFrames: data.lostFrames, manualFrames: data.manualFrames,
  keyframes: data.keyframes.map((key) => ({ frame: key.frame, position: { x: key.corners[0], y: key.corners[1] } })),
});

function Surface({ project, clip, media }: PartProps) {
  const t = useT(), { frame, frames, go } = useFrame(project, clip), { busy, run } = useWork(), bridge = getPlanarTrackBridge();
  const { width, height } = media.metadata, data = readPlanarTrackAnalysis(clip.id)?.data ?? null, overlay = usePlanarTrackOverlayStore;
  const [corners, setCorners] = useState<number[]>(() => (data && planarCornersAt(data, frame)?.corners) ?? defaultPlanarCorners(width, height)), [moved, setMoved] = useState(false), [state, setState] = useState(bridge.getState());
  useEffect(() => {
    overlay.getState().open({ clipId: clip.id, corners, mediaWidth: width, mediaHeight: height });
    return () => overlay.getState().close(clip.id);
  }, [clip.id, width, height]); // eslint-disable-line react-hooks/exhaustive-deps -- opened once; later changes are mirrored
  useEffect(() => { const at = data && planarCornersAt(data, frame)?.corners; setMoved(false); if (at) { setCorners([...at]); overlay.getState().mirror(clip.id, [...at]); } }, [data, frame]); // eslint-disable-line react-hooks/exhaustive-deps
  const drags = overlay((s) => (s.clipId === clip.id ? s.editRevision : 0));
  useEffect(() => { const drawn = overlay.getState(); if (drags && drawn.clipId === clip.id && drawn.corners) { setCorners([...drawn.corners]); setMoved(true); } }, [drags]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => bridge.subscribe(setState), [bridge]);
  useEffect(() => () => bridge.cancel(), [bridge, clip.id]);
  const track = (range: "clip" | "forward") => run(async () => { await bridge.track({ clipId: clip.id, corners, anchorFrame: frame, range, confidenceThreshold: SURE_SURFACE, merge: range === "forward" }); setMoved(false); });
  const covers = applicationTargets(project, clip.id);
  return (
    <>
      {state.isTracking ? <Working value={state.progress} onCancel={() => bridge.cancel()} /> : !data ? (
        <>
          <p className="simple-hint">{t("In the picture, drag the four corners onto the corners of the screen, sign or wall. Then press Track it.")}</p>
          <Button className="simple-audio-main" disabled={busy} onClick={() => void track("clip")}>{t("Track it")}</Button>
        </>
      ) : (
        <Quality data={asPoints(data)} frames={frames} frame={frame} go={go} threshold={SURE_SURFACE} moved={moved} busy={busy} onFix={() => void track("forward")} onAgain={() => void track("clip")} fixHint={t("If a corner slips off, go to that moment, put the corners back and press Fix from here.")} />
      )}
      {data && !state.isTracking && (
        <div className="space-y-3" data-testid="track-cover">
          <h3 className="track-heading">{t("What should be on it?")}</h3>
          <PickMedia project={project} label={t("Choose a picture or clip")} disabled={busy} onPick={(id) => void run(() => coverSurface(clip.id, id))} />
          {covers.map((cover) => <Follower key={cover.id} name={nameOf(project, cover.id, t)} busy={busy} onStop={() => void run(() => useProjectStore.getState().removeClip(cover.id))} />)}
        </div>
      )}
    </>
  );
}
