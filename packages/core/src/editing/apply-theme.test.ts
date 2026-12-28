import { describe, expect, it } from "vitest";
import { DEFAULT_SHAPE_STYLE } from "../graphics/types";
import { BUILT_IN_GRAPHIC_TEMPLATES } from "../graphic-templates/built-in-templates";
import { insertGraphicTemplate } from "../graphic-templates/instances";
import { DEFAULT_TEXT_STYLE } from "../text/types";
import type { Project } from "../types/project";
import { applyTheme } from "./apply-theme";

const theme = { colors: ["#111111", "#222222", "#333333", "#444444"], font: "Lora" };
const text = (id: string, trackId: string, style: object = {}, more: object = {}) => ({ id, trackId, startTime: 0, duration: 3, text: id, style: { ...DEFAULT_TEXT_STYLE, ...style }, keyframes: [], ...more });
const shape = (id: string, style: object) => ({ id, trackId: "a", startTime: 0, duration: 3, type: "shape", shapeType: "rectangle", style: { ...DEFAULT_SHAPE_STYLE, ...style }, keyframes: [] });
const line = { color: "#ffffff", width: 8, opacity: 1 }, none = { color: "#ffffff", width: 0, opacity: 1 };
const project = {
  settings: { width: 1920, height: 1080, frameRate: 30 }, mediaLibrary: { items: [] },
  timeline: { duration: 3, subtitles: [], markers: [], tracks: [["a", {}], ["locked", { locked: true }], ["c", { role: "captions" }]].map(([id, more]) => ({ id, type: "video", name: id, clips: [], transitions: [], ...(more as object) })) },
  textClips: [text("title", "a"), text("bubble", "a", { backgroundBox: { color: "#abcdef80", paddingX: 1, paddingY: 1, radius: 1 } }, { runs: [{ text: "bub", style: { color: "#ff0000", fontFamily: "Inter" } }, { text: "ble", style: {} }] }), text("shut", "locked"), text("spoken", "c")],
  shapeClips: [shape("box", { fill: { type: "none", color: "#ffffff", opacity: 1 }, stroke: line }), shape("both", { fill: { type: "solid", color: "#ffffff", opacity: 1 }, stroke: line }), shape("blur", { stroke: none, lens: { kind: "blur", amount: 1, edge: 0 } })],
} as unknown as Project;

describe("a theme", () => {
  it("restyles titles, boxes and shapes, and leaves locked tracks, captions and blurs alone", () => {
    const { project: next, changed } = applyTheme(project, theme);
    expect(changed).toBe(4);
    const [title, bubble, shut, spoken] = next.textClips!;
    expect(title.style).toMatchObject({ color: "#333333", fontFamily: "Lora" });
    expect(bubble.style.backgroundBox?.color).toBe("#22222280");
    expect(bubble.runs).toEqual([{ text: "bub", style: { color: "#ff0000", fontFamily: "Lora" } }, { text: "ble", style: {} }]);
    expect([shut, spoken]).toEqual(project.textClips!.slice(2));
    expect(next.shapeClips!.map((clip) => [clip.style.fill.color, clip.style.stroke.color])).toEqual([["#ffffff", "#111111"], ["#111111", "#444444"], ["#3b82f6", "#ffffff"]]);
  });

  it("changes only what is selected, captions too", () => {
    const { project: next, changed } = applyTheme(project, theme, new Set(["spoken", "shut"]));
    expect(changed).toBe(1);
    expect(next.textClips![3].style.color).toBe("#333333");
    expect(next.textClips![0]).toEqual(project.textClips![0]);
  });

  it("goes through the settings of a graphic", () => {
    const template = BUILT_IN_GRAPHIC_TEMPLATES.find((one) => one.parameters.some((parameter) => parameter.id === "boxColor"))!;
    const added = insertGraphicTemplate(project, template, { trackId: "a", startTime: 0 });
    if (!added.ok) throw new Error(added.message);
    const member = added.project.textClips!.find((clip) => clip.text === "Sam Rivera")!;
    const { project: next } = applyTheme(added.project, theme, new Set([member.id]));
    expect(next.graphicInstances![0].values).toMatchObject({ tabColor: "#111111", boxColor: "#222222", nameColor: "#333333" });
    expect(next.textClips!.find((clip) => clip.id === member.id)?.style.color).toBe("#333333");
    expect(next.textClips!.find((clip) => clip.id === "title")).toEqual(project.textClips![0]);
  });
});
