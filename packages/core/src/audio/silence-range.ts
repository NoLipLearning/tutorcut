import type { AutomationPoint } from "../types/timeline";
import { sampleClipAutomation } from "./clip-automation-sample";

/** Silence starts and ends with this short a fade, so it cannot click. */
const EDGE_SECONDS = 0.01;
const QUIET = 1e-4;
const SAME = 1e-6;

/** The volume lane with nothing audible between `from` and `to` (seconds into the clip). */
export function silenceRange(
  points: readonly AutomationPoint[], volume: number, duration: number, from: number, to: number,
): AutomationPoint[] {
  const start = Math.max(0, from), end = Math.min(duration, to);
  if (end - start <= SAME) return [...points];
  const edge = Math.min(EDGE_SECONDS, (end - start) / 4);
  const at = (time: number) => sampleClipAutomation(points, time, volume).value;
  const before = start <= SAME ? [{ time: 0, value: 0 }] : [{ time: start, value: at(start) }, { time: start + edge, value: 0 }];
  const after = end >= duration - SAME ? [{ time: duration, value: 0 }] : [{ time: end - edge, value: 0 }, { time: end, value: at(end) }];
  // A lane starts at the clip volume; without a point there, the first ramp would begin at the wrong level.
  const lead = start > SAME && !points.some((point) => point.time < start) ? [{ time: 0, value: volume }] : [];
  return [
    ...lead,
    ...points.filter((point) => point.time < start - SAME),
    ...before, ...after,
    ...points.filter((point) => point.time > end + SAME),
  ];
}

/**
 * Takes every silent stretch that touches `from`..`to` out of the lane, so the sound joins the levels on either side.
 * A lane that ends up flat at the clip's volume is gone (null).
 */
export function restoreRange(
  points: readonly AutomationPoint[], volume: number, from: number, to: number,
): AutomationPoint[] | null {
  const kept: AutomationPoint[] = [];
  for (let i = 0; i < points.length;) {
    let end = i;
    while (end < points.length && points[end].value <= QUIET) end++;
    if (end > i && points[end - 1].time >= from - SAME && points[i].time <= to + SAME) i = end;
    else do kept.push(points[i++]); while (i < end);
  }
  return kept.some((point) => Math.abs(point.value - volume) > QUIET) ? kept : null;
}
