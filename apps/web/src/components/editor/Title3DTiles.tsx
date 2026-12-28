import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@openreel/ui";
import type { TextClip } from "@openreel/core";
import { TITLE_3D_LOOKS, TITLE_3D_LOOK_NAMES, TITLE_3D_MOVES, TITLE_3D_MOVE_NAMES, title3DSettings, type Title3DLook, type Title3DMove } from "@openreel/core/text/title-3d";
import { useT } from "@openreel/i18n/react";
import { insertTimelineOverlay } from "../../stores/project/insert-timeline-overlay";
import { useProjectStore } from "../../stores/project-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useUIStore } from "../../stores/ui-store";

/** Drawn by the app itself: "Aa" in each material. */
const picture = (look: Title3DLook) => `${import.meta.env.BASE_URL}title-3d/${look}.webp`;
/** The color a new title starts with, for the materials that take it from the text. */
const COLOR: Partial<Record<Title3DLook, string>> = { glass: "#9fd8ff", neon: "#ff3ea5", plastic: "#ff4a3d" };

const LookTile = ({ look, pressed, label, onClick }: { look: Title3DLook | null; pressed?: boolean; label?: string; onClick: () => void }) => {
  const t = useT(), name = look ? t(TITLE_3D_LOOK_NAMES[look]) : t("None");
  return (
    <Button variant="ghost" data-title-3d={look ?? "none"} aria-label={label} aria-pressed={pressed} onClick={onClick}>
      <span aria-hidden="true">{look ? <img src={picture(look)} alt="" loading="lazy" draggable={false} /> : null}</span>
      {name}
    </Button>
  );
};

/** What the selected titles are made of and how they move. One click changes all of them in one step. */
export function Title3DTiles({ clips }: { clips: readonly TextClip[] }) {
  const t = useT(), first = clips[0]?.text3d, look = first?.enabled ? first.look ?? null : null;
  const change = (build: (clip: TextClip) => TextClip["text3d"]) => {
    const store = useProjectStore.getState();
    store.beginHistoryGroup("3D title");
    try { for (const clip of clips) store.updateText3D(clip.id, build(clip)); } finally { store.endHistoryGroup(); }
  };
  return (
    <>
      <div className="in-and-out title-3d-tiles" role="group" aria-label={t("3D title")}>
        <h3>{t("3D title")}</h3>
        <div>
          <LookTile look={null} pressed={!first?.enabled} onClick={() => change(() => undefined)} />
          {TITLE_3D_LOOKS.map((one) => <LookTile key={one} look={one} pressed={look === one} onClick={() => change((clip) => title3DSettings(clip, one))} />)}
        </div>
      </div>
      {look && (
        <div className="title-3d-move">
          <span aria-hidden="true">{t("Movement")}</span>
          <Select value={first?.move ?? "sway"} onValueChange={(move) => change((clip) => clip.text3d && { ...clip.text3d, move: move as Title3DMove })}>
            <SelectTrigger aria-label={t("Movement")} className="h-8 min-w-0 flex-1 rounded-[7px] border-border bg-bg-1 px-2.5 text-[12px] font-medium text-fg-2"><SelectValue /></SelectTrigger>
            <SelectContent>{TITLE_3D_MOVES.map((move) => <SelectItem key={move} value={move}>{t(TITLE_3D_MOVE_NAMES[move])}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}
    </>
  );
}

async function addTitle3D(look: Title3DLook): Promise<void> {
  const time = useTimelineStore.getState().playheadPosition, { height } = useProjectStore.getState().project.settings;
  const created = await insertTimelineOverlay(time, 5, (trackId) => {
    const store = useProjectStore.getState();
    const clip = store.createTextClip(trackId, time, "Your Title", 5, { fontSize: Math.round(height * 0.17), fontWeight: 800, color: COLOR[look] ?? "#ffffff", strokeWidth: 0, shadowBlur: 0 });
    return clip && (store.updateText3D(clip.id, title3DSettings(clip, look)) ?? clip);
  });
  if (created) useUIStore.getState().select({ type: "text-clip", id: created.id, trackId: created.trackId });
}

/** The titles to add, in the text panel. */
export function AddTitle3D() {
  const t = useT();
  return (
    <section className="in-and-out title-3d-tiles" aria-label={t("3D titles")}>
      <div>{TITLE_3D_LOOKS.map((look) => <LookTile key={look} look={look} label={t("Add 3D title: {name}", { name: t(TITLE_3D_LOOK_NAMES[look]) })} onClick={() => { void addTitle3D(look); }} />)}</div>
    </section>
  );
}
