import type { ReactNode } from "react";
import { Button, ScrollArea } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import type { Clip } from "@openreel/core";
import { translateNow } from "@openreel/i18n/translate";
import { toast } from "../../stores/notification-store";
import { useUIStore } from "../../stores/ui-store";
import {
  addVisualizer, audibleClip, cleanUpVoice, LOWER_OTHERS_DB, NOISE_AMOUNT, selectedSoundClips, setEvenOut, setFade, setLowerOthers,
  setMono, setNoiseRemoval, setOverallVolume, setPitch, setSilence, trySound,
} from "../../services/simple-audio";
import { useProjectStore } from "../../stores/project-store";
import { SoundRow } from "./inspector/SimpleAudioProperties";
import { AUDIO_TILE_DRAG_MIME } from "./audio-tile-drag";

interface Tile {
  id: string;
  label: string;
  icon: ReactNode;
  apply: (clip: Clip) => Promise<unknown>;
}

const path = (d: string) => <svg viewBox="0 0 48 28" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const fade = (clip: Clip) => Math.min(1, clip.duration / 2);

const EFFECTS: Tile[] = [
  { id: "clean-up", label: "Clean up voice", icon: path("M6 14h3l2-6 3 12 3-9 2 3h5M32 6v6M29 9h6M39 15v6M36 18h6"), apply: (clip) => cleanUpVoice(clip.id) },
  { id: "noise", label: "Remove noise", icon: path("M4 14l2-3 2 5 2-4 2 4 2-5 2 6 2-3h4M26 14h18"), apply: (clip) => setNoiseRemoval(clip.id, NOISE_AMOUNT) },
  { id: "even", label: "Even out volume", icon: path("M6 9v10M12 4v20M18 11v6M30 8v12M36 8v12M42 8v12"), apply: (clip) => setEvenOut(clip.id, 50) },
  { id: "lower", label: "Lower other sound", icon: path("M4 8h12l6 11h6l6-11h10M18 5h12"), apply: (clip) => setLowerOthers(clip.id, LOWER_OTHERS_DB) },
  { id: "fade-in", label: "Fade in", icon: path("M5 23L30 6h13M5 23h38"), apply: (clip) => setFade(clip.id, "fadeIn", fade(clip)) },
  { id: "fade-out", label: "Fade out", icon: path("M5 6h13l25 17M5 23h38"), apply: (clip) => setFade(clip.id, "fadeOut", fade(clip)) },
  { id: "pitch-up", label: "Higher voice", icon: path("M6 20c5 0 5-6 10-6s5-6 10-6h6M32 3l6 5-6 5"), apply: (clip) => setPitch(clip.id, 4) },
  { id: "pitch-down", label: "Deeper voice", icon: path("M6 8c5 0 5 6 10 6s5 6 10 6h6M32 15l6 5-6 5"), apply: (clip) => setPitch(clip.id, -4) },
  { id: "silence", label: "Silence", icon: path("M5 14h2l2-7 3 14 2-7h2M20 14h10M34 14h2l2-7 3 14 2-7"), apply: (clip) => setSilence([clip], true) },
  { id: "cut-silences", label: "Cut out silences", icon: path("M4 14h2l2-7 3 14 2-7h2M33 14h2l2-7 3 14 2-7h2M19 7l10 14M29 7L19 21"), apply: async (clip) => (await import("../../services/cut-review")).startSilenceReview(clip.id) },
  { id: "cut-fillers", label: "Cut out filler words", icon: path("M6 5h36v14H26l-6 5v-5H6zM18 9l12 7M30 9l-12 7"), apply: async (clip) => (await import("../../services/cut-review")).startFillerReview(clip.id) },
  { id: "mono", label: "Mix to mono", icon: path("M5 7h10l9 7h18M5 21h10l9-7"), apply: (clip) => setMono(clip.id, true) },
];
const VISUALIZERS: (Omit<Tile, "apply"> & { kind: "bars" | "wave" | "circle" })[] = [
  { id: "visualizer-bars", kind: "bars", label: "Bars", icon: path("M7 24v-6M13 24V10M19 24V4M25 24v-9M31 24V8M37 24v-5M43 24v-9") },
  { id: "visualizer-wave", kind: "wave", label: "Wave", icon: path("M4 14c4 0 4-9 8-9s4 18 8 18 4-14 8-14 4 9 8 9 4-4 8-4") },
  { id: "visualizer-circle", kind: "circle", label: "Circle", icon: path("M31 14a7 7 0 1 1-14 0 7 7 0 0 1 14 0M24 4V2M24 26v-2M36 14h3M9 14h3M32 6l2-2M14 24l2-2M32 22l2 2M14 4l2 2") },
];

/** Runs a tile on a clip it was dropped on. */
export async function applyAudioTile(tileId: string, clipId: string): Promise<boolean> {
  const clip = audibleClip(clipId);
  if (!clip) {
    toast.warning(translateNow("This clip has no sound."));
    return false;
  }
  const visual = VISUALIZERS.find((tile) => tile.id === tileId);
  if (visual) return !!(await addVisualizer(visual.kind, clip));
  const effect = EFFECTS.find((tile) => tile.id === tileId);
  if (!effect || !(await trySound(() => effect.apply(clip)))) return false;
  useUIStore.getState().select({ type: "clip", id: clip.id });
  return true;
}

async function applyToSelection(tile: Tile): Promise<void> {
  const clips = selectedSoundClips();
  if (!clips.length) {
    toast.info(translateNow("Pick a clip first"), translateNow("Click a clip with sound on the timeline, or drag this onto one."));
    return;
  }
  // One review at a time.
  for (const clip of tile.id.startsWith("cut-") ? clips.slice(0, 1) : clips) await trySound(() => tile.apply(clip));
}

function Grid({ tiles }: { tiles: readonly (Pick<Tile, "id" | "label" | "icon"> & { run: () => void })[] }) {
  const t = useT();
  return (
    <div className="audio-tiles">
      {tiles.map((tile) => (
        <Button key={tile.id} type="button" variant="ghost" draggable data-audio-tile={tile.id} onClick={tile.run}
          onDragStart={(event) => { event.dataTransfer.effectAllowed = "copy"; event.dataTransfer.setData(AUDIO_TILE_DRAG_MIME, tile.id); }}>
          <span>{tile.icon}</span>
          {t(tile.label)}
        </Button>
      ))}
    </div>
  );
}

/** The simple screen's audio effects: click to put one on the selected clip, or drag it onto a clip. */
export function AudioEffectTiles() {
  const t = useT();
  const volume = useProjectStore((state) => state.project.timeline.masterAudioRack?.volume ?? 1);
  return (
    <ScrollArea className="h-full">
      <div className="px-3 pb-3 pt-3">
        <div className="simple-audio audio-overall" data-testid="overall-volume">
          <SoundRow clipId="overall" label="Overall volume" value={Math.round(volume * 100)} min={0} max={200} step={1} unit="%" onChange={(percent) => setOverallVolume(percent / 100)} />
        </div>
        <Grid tiles={EFFECTS.map((tile) => ({ ...tile, run: () => void applyToSelection(tile) }))} />
        <h3 className="audio-tiles-title">{t("Show the sound")}</h3>
        <Grid tiles={VISUALIZERS.map((tile) => ({ ...tile, run: () => void trySound(() => addVisualizer(tile.kind)) }))} />
      </div>
    </ScrollArea>
  );
}
