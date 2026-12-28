import type { ShapeClip, TextClip, TextStyle, ShapeLens, ShapeStyle, ShapeType } from "@openreel/core";
import { translateNow } from "@openreel/i18n/translate";
import { useProjectStore } from "../stores/project-store";
import { useTimelineStore } from "../stores/timeline-store";
import { useUIStore } from "../stores/ui-store";
import { insertTimelineOverlay } from "../stores/project/insert-timeline-overlay";
import { currentTheme } from "../stores/theme-kit-store";

/** Things that point at a part of the video. Each is an ordinary shape on the timeline: it moves, turns, fades and follows a track like any other. */
export const CALLOUT_IDS = ["arrow", "bubble", "box", "circle", "highlight", "spotlight", "blur", "pixels", "magnify"] as const;
export type CalloutId = (typeof CALLOUT_IDS)[number];

const SECONDS = 5;
const line = (color: string, width = 8): ShapeStyle["stroke"] => ({ color, width, opacity: 1 });
const NONE: ShapeStyle["fill"] = { type: "none", color: "#ffffff", opacity: 1 }, NO_LINE = line("#ffffff", 0);

interface Callout { type: ShapeType; size: [number, number]; style: Partial<ShapeStyle> }

const lens = (type: ShapeType, size: [number, number], how: ShapeLens, style: Partial<ShapeStyle> = {}): Callout => ({ type, size, style: { fill: { type: "solid", color: "#ffffff", opacity: 1 }, stroke: NO_LINE, ...style, lens: how } });

/** Sizes are pixels of a 1080-line frame. */
function calloutOf(id: Exclude<CalloutId, "bubble">): Callout {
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

/** The size of a text is in pixels of the video itself. */
function bubbleStyle(): Partial<TextStyle> {
  const { width, height } = useProjectStore.getState().project.settings, px = (size: number) => Math.round((size * Math.min(width, height)) / 1080), theme = currentTheme();
  return {
    ...(theme ? { fontFamily: theme.font } : {}), fontSize: px(56), fontWeight: 700, color: theme?.colors[2] ?? "#ffffff", strokeWidth: 0, textAlign: "center",
    shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, backgroundBox: { color: theme?.colors[1] ?? "#1f6feb", paddingX: px(40), paddingY: px(26), radius: px(28), tail: { x: px(-90), y: px(150) } },
  };
}

async function addBubble(start: number): Promise<TextClip | null> {
  const created = await insertTimelineOverlay(start, SECONDS, (trackId) => useProjectStore.getState().createTextClip(trackId, start, translateNow("Write here"), SECONDS, bubbleStyle()));
  if (created) useUIStore.getState().select({ type: "text-clip", id: created.id, trackId: created.trackId });
  return created;
}

/** Puts one on the timeline at the playhead and selects it. */
export async function addCallout(id: CalloutId): Promise<ShapeClip | TextClip | null> {
  if (id === "bubble") return addBubble(useTimelineStore.getState().playheadPosition);
  const { type, size: [width, height], style } = calloutOf(id), start = useTimelineStore.getState().playheadPosition;
  const created = await insertTimelineOverlay(start, SECONDS, (trackId) =>
    useProjectStore.getState().createShapeClip(trackId, start, type, SECONDS, { ...style, keepLines: true }, { extent: { width, height } }));
  if (created) useUIStore.getState().select({ type: "shape-clip", id: created.id, trackId: created.trackId });
  return created;
}

const LENS_NAMES: Record<ShapeLens["kind"], string> = { blur: "Blur", pixels: "Pixelate", light: "Spotlight", magnify: "Magnifier", marker: "Highlight" };
const TYPE_NAMES: Record<string, string> = { rectangle: "Rectangle", circle: "Circle", ellipse: "Ellipse", triangle: "Triangle", arrow: "Arrow", line: "Line", polygon: "Polygon", star: "Star", path: "Shape" };

/** What a shape is called on the timeline and in its settings, before translation. */
export function shapeName(clip: { readonly shapeType: string; readonly style?: ShapeStyle; readonly visualizer?: unknown }): string {
  if (clip.visualizer) return "Sound visualizer";
  const { style, shapeType } = clip;
  if (style?.lens) return LENS_NAMES[style.lens.kind];
  if (style?.keepLines && style.fill.type === "none") return shapeType === "rectangle" ? "Box" : "Circle";
  return TYPE_NAMES[shapeType] ?? "Shape";
}
