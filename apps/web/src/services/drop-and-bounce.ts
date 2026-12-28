/** Lets the selected things fall, bounce off each other and pile up. The movement is worked out once and kept as keys. */
import type { ShapeClip, StickerClip, SVGClip, TextClip } from "@openreel/core";
import { simulateDrop, thinPoses, type DropBody } from "@openreel/core/editing/drop-physics";
import { interpretedDisplaySize } from "@openreel/core/media/interpretation";
import { getCaptionWrapWidth } from "@openreel/core/text/title-engine";
import { getCompoundClipId } from "@openreel/core/timeline/timeline-items";
import type { Project } from "@openreel/core/types/project";
import type { Keyframe, Transform } from "@openreel/core/types/timeline";
import { resolveCanvasFitDimensions } from "@openreel/core/video/canvas-fit";
import { displayLayoutWidth, normalizeSequencePar } from "@openreel/core/video/sequence-par";
import { translateNow } from "@openreel/i18n/translate";
import { graphicSize, type MeasureText } from "../components/editor/preview/item-at-point";
import { textSelectionLayout } from "../components/editor/preview/text-selection-layout";
import { useEngineStore } from "../stores/engine-store";
import { toast } from "../stores/notification-store";
import { useUIStore } from "../stores/ui-store";
import { commitSequenceEdit } from "./sequence-commands";

export const DROP_MOVES = ["none", "drop", "fall", "throw", "float"] as const;
export type DropMove = (typeof DROP_MOVES)[number];

const PREFIX = "physics-", OVERLAYS = ["textClips", "shapeClips", "svgClips", "stickerClips"] as const;
const PLACE = new Set(["position.x", "position.y", "rotation"]);
type Any = { readonly id: string; readonly trackId: string; readonly startTime: number; readonly duration: number; readonly transform: Transform; readonly keyframes?: readonly Keyframe[] };
/** What moves: its box, and how its position is counted. */
interface Item { readonly clip: Any; readonly width: number; readonly height: number; readonly offset: { x: number; y: number }; readonly round: boolean; readonly origin: { x: number; y: number }; readonly unit: { x: number; y: number } }

function itemsOf(project: Project, ids: ReadonlySet<string>, measure: MeasureText): Item[] {
  const par = normalizeSequencePar(project.settings.pixelAspectRatio), width = displayLayoutWidth(project.settings.width, par), { height } = project.settings;
  const open = new Set(project.timeline.tracks.filter((track) => !track.locked && track.type !== "audio").map((track) => track.id)), items: Item[] = [];
  const share = { origin: { x: 0, y: 0 }, unit: { x: width, y: height } };
  const boxed = (clip: Any, size: { width: number; height: number }, rest: Pick<Item, "origin" | "unit" | "round">) => {
    const { scale, anchor } = clip.transform, w = size.width * Math.abs(scale.x), h = size.height * Math.abs(scale.y);
    items.push({ clip, width: w, height: h, offset: { x: (0.5 - (anchor?.x ?? 0.5)) * size.width * scale.x, y: (0.5 - (anchor?.y ?? 0.5)) * size.height * scale.y }, ...rest });
  };
  const mine = (clip: Any) => ids.has(clip.id) && open.has(clip.trackId);
  for (const clip of (project.textClips ?? []) as readonly TextClip[]) {
    if (!mine(clip) || !clip.text.trim()) continue;
    const size = measure(clip), line = clip.style.fontSize * clip.style.lineHeight, box = textSelectionLayout(size.width, size.lines, line, clip.style, { ...clip.transform, rotation: 0 });
    // Letters are lower than their line, and would float above the floor. A box drawn behind them is not.
    const plain = !clip.style.backgroundBox && (!clip.style.backgroundColor || clip.style.backgroundColor === "transparent");
    const air = plain ? Math.max(0, line - clip.style.fontSize * 0.8) * Math.abs(clip.transform.scale.y) : 0;
    items.push({ clip, width: box.width, height: Math.max(4, box.height - air), offset: { x: box.left + box.width / 2, y: box.top + box.height / 2 }, round: false, ...share });
  }
  for (const clip of [...(project.shapeClips ?? []), ...(project.svgClips ?? []), ...(project.stickerClips ?? [])] as (ShapeClip | SVGClip | StickerClip)[]) {
    if (!mine(clip) || (clip.metadata as Record<string, unknown> | undefined)?.graphicInstanceId) continue;
    const size = graphicSize(clip, width, height), ratio = (size.width * clip.transform.scale.x) / (size.height * clip.transform.scale.y || 1);
    boxed(clip, size, { ...share, round: "shapeType" in clip && (clip.shapeType === "circle" || clip.shapeType === "ellipse") && Math.abs(ratio) > 0.8 && Math.abs(ratio) < 1.25 });
  }
  const media = new Map(project.mediaLibrary.items.map((item) => [item.id, item]));
  for (const clip of project.timeline.tracks.flatMap((track) => track.clips)) {
    const item = media.get(clip.mediaId);
    if (!mine(clip) || item?.type === "audio" || (!item && getCompoundClipId(clip) === null)) continue;
    const display = item ? interpretedDisplaySize(item) : { width, height }, { crop, fitMode } = clip.transform;
    const size = resolveCanvasFitDimensions(fitMode, (display.width || width) * (crop?.width ?? 1), (display.height || height) * (crop?.height ?? 1), width, height);
    boxed(clip, size, { origin: { x: width / 2, y: height / 2 }, unit: { x: par, y: 1 }, round: false });
  }
  return items.filter((item) => item.width > 0 && item.height > 0);
}

const turned = ({ x, y }: { x: number; y: number }, angle: number) => ({ x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) });
/** The same thing always gets the same "chance". */
const chance = (index: number, salt: number) => { const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453; return (value - Math.floor(value)) * 2 - 1; };

function starts(items: readonly Item[], move: DropMove, frame: { width: number; height: number }, gravity: number): DropBody[] {
  const scale = frame.height / 1080, bodies: DropBody[] = [];
  const placed = items.map((item) => {
    const angle = (item.clip.transform.rotation * Math.PI) / 180, middle = turned(item.offset, angle), { position } = item.clip.transform;
    return { item, angle, x: item.origin.x + position.x * item.unit.x + middle.x, y: item.origin.y + position.y * item.unit.y + middle.y };
  });
  // The lowest falls first, so that things land in the order in which they stand.
  placed.sort((a, b) => a.item.clip.startTime - b.item.clip.startTime || b.y - a.y || a.x - b.x);
  placed.forEach(({ item, angle, x, y }, index) => {
    const { clip, width, height, round } = item, big = width > frame.width * 0.9 || height > frame.height * 0.9, from = clip.startTime, to = clip.startTime + clip.duration;
    const body = { id: clip.id, x, y, angle, width, height, round, from, to }, reach = Math.hypot(width, height) / 2;
    if (move === "drop") {
      let top = 0;
      for (const other of bodies) if (Math.abs(other.from - from) < 0.5 && Math.abs(other.x - x) < reach + Math.hypot(other.width, other.height) / 2) top = Math.min(top, other.y - Math.hypot(other.width, other.height) / 2);
      bodies.push({ ...body, y: top - (big ? height / 2 : reach) - 30 * scale - Math.abs(chance(index, 1)) * 120 * scale * (big ? 0 : 1), angle: angle + (big ? 0 : chance(index, 2) * 0.16), spin: big ? 0 : chance(index, 3) * 0.9 });
    } else if (move === "throw") {
      const side = x < frame.width / 2 || (Math.abs(x - frame.width / 2) < 1 && index % 2 === 0) ? -1 : 1, up = (620 + Math.abs(chance(index, 4)) * 260) * scale;
      const begin = side < 0 ? -reach - 10 * scale : frame.width + reach + 10 * scale, high = Math.min(y, frame.height - height / 2 - 60 * scale), drop = Math.max(0, frame.height - height / 2 - high);
      const flight = (up + Math.sqrt(up * up + 2 * gravity * drop)) / gravity, wait = Math.min(0.12 * index, clip.duration * 0.4);
      bodies.push({ ...body, x: begin, y: high, vx: (x - begin) / flight, vy: big ? 0 : -up, spin: big ? 0 : -side * (2 + chance(index, 5)), from: from + wait });
    } else if (move === "fall") bodies.push({ ...body, from: from + Math.min(0.5, clip.duration * 0.3) + index * 0.03, spin: big ? 0 : chance(index, 6) * 0.7, vx: big ? 0 : chance(index, 7) * 120 * scale });
    else {
      const way = Math.PI * (0.25 + 0.5 * Math.round(Math.abs(chance(index, 8)) * 3)) + chance(index, 9) * 0.35, fast = 430 * scale;
      bodies.push({ ...body, vx: Math.cos(way) * fast, vy: Math.sin(way) * fast, spin: big ? 0 : chance(index, 10) * 0.6 });
    }
  });
  return bodies;
}

export function withDrop(project: Project, ids: ReadonlySet<string>, move: DropMove, bounce: number, measure: MeasureText): { readonly project: Project; readonly changed: number } {
  const items = itemsOf(project, ids, measure), keys = new Map<string, Keyframe[]>();
  if (move === "none") for (const { clip } of items) keys.set(clip.id, []);
  else {
    const frame = { width: displayLayoutWidth(project.settings.width, normalizeSequencePar(project.settings.pixelAspectRatio)), height: project.settings.height }, float = move === "float", gravity = float ? 0 : 2.6 * frame.height;
    const poses = simulateDrop(starts(items, move, frame, gravity), { ...frame, gravity, bounce: float ? 1 : (bounce / 100) * 0.85, friction: float ? 0 : 0.45, lid: float }, Math.min(60, Math.max(24, project.settings.frameRate || 30)));
    const name = `${PREFIX}${move}-${Math.round(bounce)}-`;
    for (const { clip, offset, origin, unit } of items) {
      const path = thinPoses(poses.get(clip.id) ?? [], 0.6 * (frame.height / 1080), 0.0035);
      keys.set(clip.id, path.flatMap((pose, index) => {
        const middle = turned(offset, pose.angle), time = Math.min(clip.duration, Math.max(0, pose.time - clip.startTime));
        const values = { "position.x": (pose.x - middle.x - origin.x) / unit.x, "position.y": (pose.y - middle.y - origin.y) / unit.y, rotation: (pose.angle * 180) / Math.PI };
        return Object.entries(values).map(([property, value]): Keyframe => ({ id: `${name}${property}-${index}-${clip.id}`, time, property, value, easing: "linear" }));
      }));
    }
  }
  const next = <C extends { readonly id: string }>(clip: C): C => {
    const made = keys.get(clip.id);
    if (!made) return clip;
    const old = (clip as unknown as Any).keyframes ?? [];
    return { ...clip, keyframes: [...old.filter((key) => !key.id.startsWith(PREFIX) && (move === "none" || !PLACE.has(key.property))), ...made] };
  };
  const tracks = project.timeline.tracks.map((track) => (track.clips.some((clip) => keys.has(clip.id)) ? { ...track, clips: track.clips.map(next) } : track));
  const overlays = Object.fromEntries(OVERLAYS.flatMap((field) => (project[field] ? [[field, (project[field] as readonly Any[]).map(next)]] : [])));
  return { project: { ...project, timeline: { ...project.timeline, tracks }, ...overlays }, changed: keys.size };
}

/** What a clip does now, read back from its keys. */
export function dropOf(clip: { readonly keyframes?: readonly { readonly id: string }[] } | undefined): { readonly move: DropMove; readonly bounce: number | null } {
  const [, move, bounce] = clip?.keyframes?.map((key) => /^physics-([a-z]+)-(\d+)-/.exec(key.id)).find(Boolean) ?? [];
  return { move: DROP_MOVES.includes(move as DropMove) ? (move as DropMove) : "none", bounce: bounce ? Number(bounce) : null };
}

/** On everything that is selected, in one undo step. */
export async function putDrop(move: DropMove, bounce: number): Promise<void> {
  const ids = new Set(useUIStore.getState().selectedItems.map((item) => item.id)), titles = useEngineStore.getState().getTitleEngine();
  const result = await commitSequenceEdit("Drop and bounce", (project) => {
    const wide = displayLayoutWidth(project.settings.width, normalizeSequencePar(project.settings.pixelAspectRatio));
    const made = withDrop(project, ids, move, bounce, (clip) => {
      const measured = titles?.measureText(clip.text, clip.style, getCaptionWrapWidth(clip, wide)), lines = clip.text.split("\n");
      return { width: measured?.width ?? clip.style.fontSize * Math.max(...lines.map((line) => line.length)) * 0.6, lines: measured?.lines.length ?? lines.length };
    });
    return made.changed ? { ok: true, project: made.project } : { ok: false, message: translateNow("Select a clip on an unlocked track first.") };
  });
  if (!result.ok) toast.warning(translateNow("Animations"), result.message);
}
