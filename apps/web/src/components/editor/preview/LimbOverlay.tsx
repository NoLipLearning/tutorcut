import { useState } from "react";
import { useT } from "@openreel/i18n/react";
import { limbOf, limbPoints, LIMB_POINTS, moveLimbPoint, type LimbClip, type LimbPoint } from "../../../services/limb-points";
import { EndHandles } from "./EndHandles";

const NAMES: Record<LimbPoint, string> = { joint: "Shoulder", rest: "Hand in the picture", hand: "Hand goes to" };

/** Three dots for a Bendy Limb: where the limb starts, where its end is in the picture, and where that should go. */
export function LimbOverlay({ clip, frame, playhead }: { clip: LimbClip | null; frame: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null; playhead: number }) {
  const t = useT(), [live, setLive] = useState<{ point: LimbPoint; x: number; y: number } | null>(null), effect = limbOf(clip);
  if (!clip || !effect || !frame?.width || !frame.height || playhead < clip.startTime || playhead >= clip.startTime + clip.duration) return null;
  const stored = limbPoints(clip, effect, playhead), at = (point: LimbPoint) => (live?.point === point ? live : stored[point]);
  const place = (point: LimbPoint) => ({ x: frame.x + (at(point).x / 100) * frame.width, y: frame.y + (at(point).y / 100) * frame.height });
  const [joint, rest, hand] = LIMB_POINTS.map(place);
  return (
    <div data-testid="limb-overlay" className="limb-overlay absolute inset-0 pointer-events-none">
      <svg className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
        <line x1={joint.x} y1={joint.y} x2={rest.x} y2={rest.y} strokeDasharray="4 4" />
        <line x1={joint.x} y1={joint.y} x2={hand.x} y2={hand.y} />
      </svg>
      <EndHandles handles={LIMB_POINTS.map((point) => ({ id: point, label: t(NAMES[point]), ...place(point) }))} onStart={() => {}}
        onDrag={(id, x, y) => setLive({ point: id as LimbPoint, x: Math.min(100, Math.max(0, ((x - frame.x) / frame.width) * 100)), y: Math.min(100, Math.max(0, ((y - frame.y) / frame.height) * 100)) })}
        onEnd={() => { if (live) void moveLimbPoint(clip.id, effect.id, live.point, live, playhead).finally(() => setLive(null)); }} />
    </div>
  );
}
