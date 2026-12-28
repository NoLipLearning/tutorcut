import { useState } from "react";
import { Button, Slider } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { DROP_MOVES, dropOf, putDrop, type DropMove } from "../../services/drop-and-bounce";

const NAMES: Record<DropMove, string> = { none: "None", drop: "Drop in", fall: "Fall down", throw: "Throw in", float: "Float around" };
let lastBounce = 40;

/** The selected things fall, bounce off each other and pile up at the bottom of the picture. */
export function DropTiles({ clips }: { clips: readonly Parameters<typeof dropOf>[0][] }) {
  const t = useT(), all = clips.map(dropOf), now = all[0] ?? dropOf(undefined), same = all.every((one) => one.move === now.move);
  const [bounce, setBounce] = useState(now.bounce ?? lastBounce);
  const commit = (value: number) => { lastBounce = value; if (same && now.move !== "none") void putDrop(now.move, value); };
  return (
    <section className="in-and-out drop-tiles" aria-label={t("Drop and bounce")}>
      <h3>{t("Drop and bounce")}</h3>
      <div>
        {DROP_MOVES.map((move) => (
          <Button key={move} variant="ghost" data-drop={move} aria-pressed={same && now.move === move} onClick={() => void putDrop(move, bounce)}>
            <span aria-hidden="true"><i /><i /></span>
            {t(NAMES[move])}
          </Button>
        ))}
      </div>
      <label className="title-3d-move drop-bounce">
        {t("Bounciness")}
        <Slider aria-label={t("Bounciness")} min={0} max={100} step={5} value={[bounce]} onValueChange={([value]) => setBounce(value)} onValueCommit={([value]) => commit(value)} />
      </label>
    </section>
  );
}
