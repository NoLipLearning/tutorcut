import type { ShapeClip, ShapeLens, ShapeStyle, ShapeType } from "@openreel/core";
import { useProjectStore } from "../stores/project-store";
import { useTimelineStore } from "../stores/timeline-store";
import { useUIStore } from "../stores/ui-store";
import { insertTimelineOverlay } from "../stores/project/insert-timeline-overlay";
import { currentTheme } from "../stores/theme-kit-store";

/** Things that point at a part of the video. Each is an ordinary shape on the timeline: it moves, turns, fades and follows a track like any other. */
export const CALLOUT_IDS = ["arrow", "box", "circle", "highlight", "spotlight", "blur", "pixels", "magnify"] as const;
export type CalloutId = (typeof CALLOUT_IDS)[number];

const SECONDS = 5;
const line = (color: string, width = 8): ShapeStyle["stroke"] => ({ color, width, opacity: 1 });
const NONE: ShapeStyle["fill"] = { type: "none", color: "#ffffff", opacity: 1 }, NO_LINE = line("#ffffff", 0);

interface Callout { type: ShapeType; size: [number, number]; style: Partial<ShapeStyle> }

const lens = (type: ShapeType, size: [number, number], how: ShapeLens, style: Partial<ShapeStyle> = {}): Callout => ({ type, size, style: { fill: { type: "solid", color: "#ffffff", opacity: 1 }, stroke: NO_LINE, ...style, lens: how } });

/** Sizes are pixels of a 1080-line frame. */
function calloutOf(id: CalloutId): Callout {
  const color = currentTheme()?.colors[0] ?? "#ff3b30";
  switch (id) {
    case "arrow": return { type: "arrow", size: [380, 130], style: { fill: { type: "solid", color, opacity: 1 }, stroke: NO_LINE, shadow: { color: "rgba(0,0,0,0.45)", blur: 14, offsetX: 0, offsetY: 5 } } };
    case "box": return { type: "rectangle", size: [420, 260], style: { fill: NONE, stroke: line(color), cornerRadius: 14 } };
    case "circle": return { type: "ellipse", size: [360, 260], style: { fill: NONE, stroke: line(color) } };
    case "highlight": return lens("rectangle", [520, 80], { kind: "marker", amount: 100, edge: 0 }, { fill: { type: "solid", color: "#ffe94a", opacity: 1 }, cornerRadius: 8 });
    case "spotlight": return lens("ellipse", [560, 420], { kind: "light", amount: 65, edge: 35 });
    case "blur": return lens("rectangle", [420, 200], { kind: "blur", amount: 45, edge: 15 });
    case "pixels": return lens("rectangle", [420, 200], { kind: "pixels", amount: 30, edge: 0 });
    case "magnify": return lens("ellipse", [380, 380], { kind: "magnify", amount: 25, edge: 0 }, { stroke: line("#ffffff", 8) });
  }
}

/** Puts one on the timeline at the playhead and selects it. */
export async function addCallout(id: CalloutId): Promise<ShapeClip | null> {
  const { type, size: [width, height], style } = calloutOf(id), start = useTimelineStore.getState().playheadPosition;
  const created = await insertTimelineOverlay(start, SECONDS, (trackId) =>
    useProjectStore.getState().createShapeClip(trackId, start, type, SECONDS, { ...style, keepLines: true }, { extent: { width, height } }));
  if (created) useUIStore.getState().select({ type: "shape-clip", id: created.id, trackId: created.trackId });
  return created;
}
