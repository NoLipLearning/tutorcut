import type { ReactNode } from "react";
import { Button } from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { addCallout, type CalloutId } from "../../../services/callouts";

/** A little screen with the callout on it, so its look says what it does. */
const PICTURES: Record<CalloutId, ReactNode> = {
  arrow: <path d="M14 31 36 19.5 34 15.5 48 14 41 26 39 23 15 32.500Z" fill="#ff3b30" />,
  bubble: <path d="M15 8H49A4 4 0 0 1 53 12V20A4 4 0 0 1 49 24H29L22 33 23 24H15A4 4 0 0 1 11 20V12A4 4 0 0 1 15 8ZM17 13.5V15H47V13.5ZM17 17.5V19H38V17.5Z" fill="#1f6feb" fillRule="evenodd" />,
  box: <rect x="16" y="11" width="32" height="18" rx="2" fill="none" stroke="#ff3b30" strokeWidth="2.5" />,
  circle: <ellipse cx="32" cy="20" rx="17" ry="11" fill="none" stroke="#ff3b30" strokeWidth="2.5" />,
  highlight: <rect x="12" y="15" width="34" height="8" rx="1" fill="#ffe94a" style={{ mixBlendMode: "multiply" }} />,
  spotlight: <path d="M0 0H64V40H0ZM32 9A15 11 0 1 0 32 31 15 11 0 1 0 32 9Z" fill="#000" fillOpacity=".62" fillRule="evenodd" />,
  blur: <><rect x="10" y="13" width="44" height="13" rx="2" fill="#b9c0cb" /><rect x="14" y="16" width="34" height="7" rx="3.5" fill="#98a1af" style={{ filter: "blur(2px)" }} /></>,
  pixels: <g>{["#aab2bf", "#8d96a5", "#c3c9d2", "#7f8998", "#b4bbc6", "#949dab", "#a1a9b7", "#cbd0d8", "#8892a1", "#bcc3cd", "#99a2b0", "#adb5c1"].map((color, i) => <rect key={i} x={14 + (i % 6) * 6} y={13 + Math.floor(i / 6) * 6.5} width="6" height="6.5" fill={color} />)}</g>,
  magnify: <><circle cx="33" cy="20" r="12" fill="#f4f6f9" stroke="#fff" strokeWidth="2.5" /><rect x="25" y="16.5" width="17" height="6" rx="1" fill="#8d96a5" /></>,
};
const NAMES: Record<CalloutId, string> = { arrow: "Arrow", bubble: "Speech bubble", box: "Box", circle: "Circle", highlight: "Highlight", spotlight: "Spotlight", blur: "Blur", pixels: "Pixelate", magnify: "Magnifier" };

export function PointAtTiles() {
  const t = useT();
  return (
    <>
      <h3>{t("Point at it")}</h3>
      <div className="point-at-tiles">
        {(Object.keys(NAMES) as CalloutId[]).map((id) => (
          <Button key={id} variant="ghost" data-callout={id} onClick={() => void addCallout(id)}>
            <svg viewBox="0 0 64 40" aria-hidden="true">
              <rect width="64" height="40" fill="#dfe3e9" />
              <rect x="8" y="7" width="22" height="3" rx="1" fill="#9aa3b1" />
              {[17, 23, 29].map((y, i) => <rect key={y} x="8" y={y - 1} width={[44, 36, 40][i]} height="3" rx="1" fill="#b7bec9" />)}
              {PICTURES[id]}
            </svg>
            <span>{t(NAMES[id])}</span>
          </Button>
        ))}
      </div>
    </>
  );
}
