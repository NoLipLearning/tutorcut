import { Button } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { inAndOutOf, putInAndOut, type InAndOut } from "../../services/in-and-out";
import type { ClipLike } from "../../services/clip-entry-exit-animation";

const NAMES: Record<InAndOut, string> = { none: "None", fade: "Fade", grow: "Grow", below: "From below", side: "From the side", blur: "Blur" };

/** One click for both ends: it comes in at the start and leaves the same way at the end. */
export function InAndOutTiles({ clip }: { clip?: ClipLike }) {
  const t = useT();
  const current = clip ? inAndOutOf(clip) : null;
  return (
    <section className="in-and-out" aria-label={t("In and out")}>
      <h3>{t("In and out")}</h3>
      <div>
        {(Object.keys(NAMES) as InAndOut[]).map((look) => (
          <Button key={look} variant="ghost" data-in-and-out={look} aria-pressed={current === look} onClick={() => void putInAndOut(look)}>
            <span aria-hidden="true"><i /></span>
            {t(NAMES[look])}
          </Button>
        ))}
      </div>
    </section>
  );
}
