import { useState } from "react";
import { Button } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { translateNow } from "@openreel/i18n/translate";
import { addCameraView, CAMERA_VIEWS } from "../../services/camera-views";
import { toast } from "../../stores/notification-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useUIStore } from "../../stores/ui-store";

/** The shot under the playhead as seen by a camcorder, a security camera and so on, with titles that can be changed. */
export function CameraViewTiles() {
  const t = useT(), [busy, setBusy] = useState(false), exporting = useUIStore((state) => state.exportState.isExporting);
  const add = async (id: string) => {
    setBusy(true);
    try {
      const [first] = await addCameraView(id, useTimelineStore.getState().playheadPosition);
      useUIStore.getState().select({ type: "text-clip", ...first });
    } catch (error) {
      toast.error(translateNow("Could not add this camera view"), error instanceof Error ? error.message : undefined);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="in-and-out title-3d-tiles camera-view-tiles" aria-label={t("Camera views")}>
      <div>
        {CAMERA_VIEWS.map((view) => (
          <Button key={view.id} variant="ghost" disabled={busy || exporting} aria-label={t("Add camera view: {name}", { name: t(view.name) })} onClick={() => { void add(view.id); }}>
            <span aria-hidden="true"><img src={`${import.meta.env.BASE_URL}camera-views/${view.id}.webp`} alt="" loading="lazy" draggable={false} /></span>
            {t(view.name)}
          </Button>
        ))}
      </div>
    </section>
  );
}
