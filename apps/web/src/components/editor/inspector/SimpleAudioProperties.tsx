import { useEffect, useId, useRef, useState } from "react";
import { Button, Progress, Switch } from "@openreel/ui";
import { findEnhanceSpeechEffect, getEnhanceSpeechMix, HYPER_SOUND_PRESETS, type Clip } from "@openreel/core";
import { useT } from "@openreel/i18n/react";
import { useProjectStore } from "../../../stores/project-store";
import { useTimelineStore } from "../../../stores/timeline-store";
import { useUIStore } from "../../../stores/ui-store";
import { startEnhanceJob, useEnhanceStatus } from "../../../services/enhance-speech";
import { clipGainPoints, commitClipGainPoints } from "../../../services/clip-gain-edit";
import {
  audibleClip, cleanUpVoice, evenOutOf, isMono, lowerOthersOf, LOWER_OTHERS_DB, NOISE_AMOUNT, pitchOf, setEvenOut, setFade,
  setLowerOthers, setMono, setNoiseRemoval, setPitch, setSilence, trySound,
} from "../../../services/simple-audio";
import { setSoundLook, soundLookOf } from "../../../services/hyper-edit/quick-tools";
import { InspectorSlider } from "./shell/InspectorSlider";
import { ValueField } from "./PrimaryVideoProperties";

interface RowProps {
  clipId: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => Promise<unknown> | void;
  disabled?: boolean;
  /** Write this long after the last change, for edits that are heavy to apply. */
  settle?: number;
}

/** One slider with its number. The slider moves at once; writes run one after another, and the newest value wins. */
export function SoundRow({ clipId, label, value, min, max, step, unit, onChange, disabled, settle = 0 }: RowProps) {
  const t = useT();
  const [draft, setDraft] = useState<number | null>(null);
  const waiting = useRef<number | null>(null);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const write = useRef(onChange);
  write.current = onChange;
  const flush = async () => {
    if (busy.current) return;
    busy.current = true;
    while (waiting.current !== null) {
      const next = waiting.current;
      waiting.current = null;
      await trySound(async () => write.current(next));
    }
    busy.current = false;
    setDraft(null);
  };
  useEffect(() => () => {
    if (timer.current) { clearTimeout(timer.current); void flush(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const change = (next: number) => {
    setDraft(next);
    waiting.current = next;
    if (timer.current) clearTimeout(timer.current);
    if (settle) timer.current = setTimeout(() => { timer.current = null; void flush(); }, settle);
    else void flush();
  };
  const shown = draft ?? value;
  return (
    <div className="simple-audio-row">
      <span>{t(label)}</span>
      <InspectorSlider historyKey={`${clipId}:${label}`} aria-label={t(label)} value={[shown]} min={min} max={max} step={step} disabled={disabled} onValueChange={([next]) => change(next)} />
      <ValueField label={t("{label} value", { label: t(label) })} value={shown} min={min} max={max} step={step} unit={unit} disabled={disabled} displayPrecision={step < 1 ? 1 : 0} onChange={change} />
    </div>
  );
}

function Toggle({ label, hint, checked, disabled, onChange, children }: {
  label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void; children?: React.ReactNode;
}) {
  const t = useT();
  const id = useId();
  return (
    <div className="simple-audio-toggle">
      <div>
        <label htmlFor={id}>{t(label)}</label>
        <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
      </div>
      {hint && !checked && <p>{t(hint)}</p>}
      {checked && children}
    </div>
  );
}

/** The simple screen's sound properties: everything most videos need, one control each. */
export function SimpleAudioProperties({ clipId }: { clipId: string }) {
  const project = useProjectStore((state) => state.project);
  const clip = audibleClip(clipId);
  const t = useT();
  if (!clip) return <p className="simple-hint">{t("This clip has no sound.")}</p>;
  const locked = project.timeline.tracks.find((track) => track.id === clip.trackId)?.locked ?? false;
  return <Controls key={clip.id} clip={clip} locked={locked} canSeparate={project.mediaLibrary.items.find((item) => item.id === clip.mediaId)?.type === "video" && project.timeline.tracks.find((track) => track.id === clip.trackId)?.type !== "audio"} />;
}

function Controls({ clip, locked, canSeparate }: { clip: Clip; locked: boolean; canSeparate: boolean }) {
  const t = useT();
  const id = clip.id;
  const noise = findEnhanceSpeechEffect(clip) ? getEnhanceSpeechMix(clip.audioEffects) : 0;
  const status = useEnhanceStatus(id);
  const even = evenOutOf(clip);
  const lower = lowerOthersOf(clip);
  const hasRange = useTimelineStore((state) => state.loopEnd > state.loopStart);
  const points = clipGainPoints(clip);
  const longestFade = Math.max(0.1, clip.duration / 2);
  const run = (work: () => Promise<unknown>) => void trySound(work);
  return (
    <fieldset className="simple-audio" disabled={locked} data-testid="simple-audio">
      <SoundRow clipId={id} label="Volume" value={Math.round(clip.volume * 100)} min={0} max={200} step={1} unit="%" disabled={locked}
        onChange={async (percent) => {
          // The points on the volume line keep their shape: they are raised or lowered together.
          const current = audibleClip(id);
          if (!current) return;
          const lane = clipGainPoints(current);
          const factor = current.volume > 0 ? percent / 100 / current.volume : 0;
          await useProjectStore.getState().executeAction({ id: crypto.randomUUID(), timestamp: Date.now(), type: "audio/setVolume", params: { clipId: id, volume: percent / 100 } });
          if (lane.length && factor > 0) await commitClipGainPoints(id, lane.map((point) => ({ ...point, value: Math.min(4, point.value * factor) })));
        }} />
      {points.length > 0 && <Button variant="ghost" size="sm" className="simple-audio-link" onClick={() => void commitClipGainPoints(id, null)}>{t("Remove volume points")}</Button>}
      <SoundRow clipId={id} label="Fade in" value={clip.fade?.fadeIn ?? 0} min={0} max={longestFade} step={0.1} unit="s" disabled={locked} onChange={(seconds) => setFade(id, "fadeIn", seconds)} />
      <SoundRow clipId={id} label="Fade out" value={clip.fade?.fadeOut ?? 0} min={0} max={longestFade} step={0.1} unit="s" disabled={locked} onChange={(seconds) => setFade(id, "fadeOut", seconds)} />
      <SoundRow clipId={id} label="Pitch" value={pitchOf(clip)} min={-12} max={12} step={1} unit="" disabled={locked} onChange={(semitones) => setPitch(id, semitones)} />

      <Button className="simple-audio-main" data-testid="clean-up-voice" disabled={locked || (noise > 0 && even > 0)} onClick={() => run(() => cleanUpVoice(id))}>{t(noise > 0 && even > 0 ? "Voice cleaned up" : "Clean up voice")}</Button>

      <Toggle label="Remove background noise" hint="Takes noise and echo out of a voice." checked={noise > 0} disabled={locked} onChange={(on) => run(() => setNoiseRemoval(id, on ? NOISE_AMOUNT : 0))}>
        <SoundRow clipId={id} label="Amount" value={noise} min={5} max={100} step={5} unit="%" disabled={locked} settle={250} onChange={(amount) => setNoiseRemoval(id, amount)} />
        {status.state === "running" && <div role="status" className="simple-audio-progress"><span>{t("Cleaning the sound…")}</span><Progress value={Math.round(status.fraction * 100)} className="h-1.5" /></div>}
        {status.state === "failed" && <p role="alert">{t("The noise could not be removed.")} <Button variant="ghost" size="sm" className="simple-audio-link" onClick={() => void startEnhanceJob(id)}>{t("Try again")}</Button></p>}
      </Toggle>
      <Toggle label="Even out volume" hint="Brings loud and quiet parts closer together." checked={even > 0} disabled={locked} onChange={(on) => run(() => setEvenOut(id, on ? 50 : 0))}>
        <SoundRow clipId={id} label="Amount" value={even} min={1} max={100} step={1} unit="%" disabled={locked} onChange={(amount) => setEvenOut(id, amount)} />
      </Toggle>
      <Toggle label="Lower other sound" hint="Turns the other tracks down while this clip plays." checked={lower !== null} disabled={locked} onChange={(on) => run(() => setLowerOthers(id, on ? LOWER_OTHERS_DB : null))}>
        <SoundRow clipId={id} label="Lower by" value={lower ?? LOWER_OTHERS_DB} min={3} max={40} step={1} unit="dB" disabled={locked} onChange={(amount) => setLowerOthers(id, amount)} />
      </Toggle>
      <Toggle label="Mix to mono" hint="Plays the same sound in both ears." checked={isMono(clip)} disabled={locked} onChange={(on) => run(() => setMono(id, on))} />

      <div role="group" aria-label={t("Sound looks")}>
        <p className="simple-audio-heading">{t("Sound looks")}</p>
        <div className="simple-audio-buttons">
          {HYPER_SOUND_PRESETS.map((look) => (
            <Button key={look.id} variant={soundLookOf(clip) === look.id ? "default" : "outline"} size="sm" disabled={locked} title={t(look.description)} aria-pressed={soundLookOf(clip) === look.id}
              onClick={() => run(() => setSoundLook(id, soundLookOf(clip) === look.id ? null : look.id))}>{t(look.label)}</Button>
          ))}
        </div>
      </div>
      <div className="simple-audio-buttons">
        <Button variant="outline" size="sm" disabled={locked} onClick={() => run(() => setSilence([clip], true))}>{t(hasRange ? "Silence marked section" : "Silence clip")}</Button>
        <Button variant="outline" size="sm" disabled={locked || !points.some((point) => point.value === 0)} onClick={() => run(() => setSilence([clip], false))}>{t("Restore sound")}</Button>
        {canSeparate && <Button variant="outline" size="sm" disabled={locked} onClick={() => run(async () => {
          const result = await useProjectStore.getState().separateAudio(id);
          if (!result.success) throw new Error(result.error?.message);
          useUIStore.getState().select({ type: "clip", id });
        })}>{t("Separate audio")}</Button>}
      </div>
    </fieldset>
  );
}
