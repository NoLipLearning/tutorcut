import type { ShapeClip } from "../graphics/types";
import { GRAPHIC_LAYER_MEMBER_KEY, type GraphicParameter } from "../graphic-templates/types";
import { setGraphicParameters } from "../graphic-templates/instances";
import type { TextClip } from "../text/types";
import type { Project } from "../types/project";

/** Colors in the order main, box, text, second. */
export interface ThemeLook { readonly colors: readonly string[]; readonly font: string }

/** A see-through color stays as see-through as it was. */
const recolor = (old: unknown, next: string): string => (typeof old === "string" && /^#[0-9a-f]{8}$/i.test(old) ? next + old.slice(7) : next);
const memberOf = (clip: { readonly metadata?: unknown }): unknown => (clip.metadata as Record<string, unknown> | undefined)?.[GRAPHIC_LAYER_MEMBER_KEY];

/** Captions have a look of their own, set for all of them at once. */
export function isCaption(project: Project, clip: TextClip): boolean {
  return typeof (clip.metadata as Record<string, unknown> | undefined)?.captionSource === "string" || project.timeline.tracks.some((track) => track.id === clip.trackId && (track.role === "captions" || track.name.trim().toLowerCase() === "captions"));
}

function textInTheme(clip: TextClip, { colors: [, box, text], font }: ThemeLook): TextClip {
  const { style } = clip;
  return {
    ...clip,
    style: {
      ...style, fontFamily: font, color: text,
      ...(style.backgroundColor && style.backgroundColor !== "transparent" ? { backgroundColor: recolor(style.backgroundColor, box) } : {}),
      ...(style.backgroundBox ? { backgroundBox: { ...style.backgroundBox, color: recolor(style.backgroundBox.color, box) } } : {}),
      ...(style.fill ? { fill: { type: "solid" as const, color: text } } : {}),
    },
    // Words with a color of their own keep it: they are meant to stand out.
    ...(clip.runs ? { runs: clip.runs.map((run) => (run.style.fontFamily ? { ...run, style: { ...run.style, fontFamily: font } } : run)) } : {}),
  };
}

/** Null for what has no color of its own to change: blurs, magnifiers and pictures. */
function shapeInTheme(clip: ShapeClip, { colors: [main, , , second] }: ThemeLook): ShapeClip | null {
  const { style } = clip, filled = style.fill.type === "solid" && style.fill.opacity > 0, lined = style.stroke.width > 0 && style.stroke.opacity > 0;
  if (style.lens || (!filled && !lined)) return null;
  return { ...clip, style: { ...style, ...(filled ? { fill: { ...style.fill, color: main } } : {}), ...(lined ? { stroke: { ...style.stroke, color: filled ? second : main } } : {}) } };
}

function graphicValue(parameter: GraphicParameter, old: unknown, { colors: [main, box, text], font }: ThemeLook): string | undefined {
  if (parameter.type === "font") return font;
  if (parameter.type !== "color") return undefined;
  const name = `${parameter.id} ${parameter.label}`;
  if (/accent/i.test(name)) return recolor(old, main);
  if (parameter.targets.some((target) => target.property === "textColor")) return recolor(old, text);
  return recolor(old, /plate|box|card|pill|slot|back/i.test(name) ? box : main);
}

/** Gives titles, shapes and graphics the theme's colors and font. Only those in `ids`, or all of them. Locked tracks stay as they are. */
export function applyTheme(project: Project, theme: ThemeLook, ids?: ReadonlySet<string>): { readonly project: Project; readonly changed: number } {
  const open = new Set(project.timeline.tracks.filter((track) => !track.locked).map((track) => track.id));
  let changed = 0, next = project;
  const wanted = (clip: { readonly id: string; readonly trackId: string }) => open.has(clip.trackId) && (!ids || ids.has(clip.id));
  // The parts of a graphic are made anew from its settings, so its settings are what changes.
  const graphics = new Set<string>();
  for (const clip of [...(project.textClips ?? []), ...(project.shapeClips ?? [])]) { const owner = memberOf(clip); if (typeof owner === "string" && ids?.has(clip.id)) graphics.add(owner); }
  for (const graphic of project.graphicInstances ?? []) {
    if (!open.has(graphic.trackId) || (ids && !ids.has(graphic.id) && !graphics.has(graphic.id))) continue;
    const updates = Object.fromEntries(graphic.template.parameters.flatMap((one) => { const value = graphicValue(one, graphic.values[one.id] ?? one.defaultValue, theme); return value === undefined ? [] : [[one.id, value]]; }));
    const result = Object.keys(updates).length ? setGraphicParameters(next, graphic.id, updates) : null;
    if (result?.ok) { next = result.project; changed += 1; }
  }
  const textClips = next.textClips?.map((clip) => {
    if (memberOf(clip) || !wanted(clip) || (!ids && isCaption(project, clip))) return clip;
    changed += 1;
    return textInTheme(clip, theme);
  });
  const shapeClips = next.shapeClips?.map((clip) => {
    const styled = memberOf(clip) || !wanted(clip) ? null : shapeInTheme(clip, theme);
    if (styled) changed += 1;
    return styled ?? clip;
  });
  return { project: { ...next, ...(textClips ? { textClips } : {}), ...(shapeClips ? { shapeClips } : {}) }, changed };
}
