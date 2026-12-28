/** Ready-made views of a camera: an effect on the shot and titles with what the camera writes on it, which stay editable. */
import { TitleEngine, type Clip, type Project } from "@openreel/core";
import { LOOK_PRESETS } from "@openreel/core/video/look-effects";
import { PRO_EFFECT_DEFAULTS, type ProEffectType } from "@openreel/core/video/pro-effects";
import { EditingSession } from "./agent/editing-session";
import { placeTitle } from "./lower-third-presets";
import { ensureFontFamily } from "./project-fonts";

interface CameraText {
  readonly text: string | ((now: Date) => string);
  /** Place in the picture, counted in picture heights from the edges: the first from the left (or, when negative, the right), the second from the top (or the bottom). */
  readonly at: readonly [x: number, y: number];
  readonly size?: number;
}
export interface CameraView {
  readonly id: string;
  readonly name: string;
  readonly effects: readonly { readonly type: ProEffectType; readonly params: Readonly<Record<string, unknown>> }[];
  readonly color: string;
  readonly texts: readonly CameraText[];
}

const FONT = "Space Mono";
const two = (value: number) => String(value).padStart(2, "0");
const day = (now: Date) => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const look = (id: string) => LOOK_PRESETS.find((preset) => preset.id === `look-${id}`)!;

export const CAMERA_VIEWS: readonly CameraView[] = [
  { id: "camcorder", name: "Camcorder", color: "#f5f5f5", effects: [look("view-finder")],
    texts: [{ text: "REC", at: [0.125, 0.105] }, { text: (now) => `PM 6:42\n${MONTHS[now.getMonth()]}. ${now.getDate()} 1996`, at: [0.105, -0.16], size: 1.1 }] },
  { id: "security", name: "Security camera", color: "#f5f5f5", effects: [look("view-security")],
    texts: [{ text: "CAM 02  ENTRANCE", at: [0.07, 0.09] }, { text: (now) => `${day(now)}  ${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`, at: [-0.07, -0.09] }] },
  { id: "night", name: "Night vision", color: "#c8ffb0", effects: [{ type: "look-view", params: { kind: "night", marks: "finder" } }],
    texts: [{ text: "NIGHT SHOT", at: [0.125, 0.105] }, { text: "IR ON  GAIN 24 dB", at: [0.105, -0.125] }] },
  { id: "drone", name: "Heat camera", color: "#ffffff", effects: [{ type: "look-view", params: { kind: "heat", noise: 15, lines: 10, marks: "aim" } }],
    texts: [{ text: "ALT 120 m\nSPD 14 km/h", at: [0.07, 0.12] }, { text: "36.6 °C", at: [-0.07, 0.09] }] },
];

/** The topmost picture or video at a time. */
export function clipAt(project: Project, time: number): Clip | undefined {
  for (const track of project.timeline.tracks) {
    if (track.hidden || track.locked || (track.type !== "video" && track.type !== "image")) continue;
    const clip = track.clips.find((one) => time >= one.startTime - 1e-6 && time < one.startTime + one.duration - 1e-6);
    if (clip) return clip;
  }
  return undefined;
}

/** The view on the clip at `time`, for as long as it lasts. One undo step. */
export async function addCameraView(id: string, time: number, now = new Date()): Promise<{ id: string; trackId: string }[]> {
  await ensureFontFamily(FONT, 700).catch(() => undefined);
  const view = CAMERA_VIEWS.find((one) => one.id === id)!, session = new EditingSession(), transaction = session.beginTransaction(), engine = new TitleEngine();
  const { width, height } = session.getProject().settings, clip = clipAt(session.getProject(), time);
  for (const effect of clip ? view.effects : []) {
    const result = await session.applyAction({ id: crypto.randomUUID(), timestamp: Date.now(), type: "effect/add", params: { clipId: clip!.id, effectType: effect.type, params: { ...PRO_EFFECT_DEFAULTS[effect.type], ...effect.params } } });
    if (!result.success) throw new Error(result.error?.message ?? "Could not change this clip.");
  }
  const start = clip?.startTime ?? time, duration = clip?.duration ?? 5, made: { id: string; trackId: string }[] = [];
  // In a tall picture the lines of the camera still have to fit beside each other.
  const unit = Math.min(height, width * 0.9);
  for (const { text, at: [x, y], size = 1 } of view.texts) {
    const right = x < 0;
    made.push(await placeTitle(session, start, duration, (trackId, startTime) => engine.createTextClip({
      trackId, startTime, duration, text: typeof text === "string" ? text : text(now),
      style: { fontFamily: FONT, fontSize: Math.round(unit * 0.04 * size), fontWeight: 700, color: view.color, strokeWidth: 0, textAlign: right ? "right" : "left", verticalAlign: "middle", lineHeight: 1, letterSpacing: Math.round(unit * 0.001), shadowColor: "rgba(0,0,0,0.6)", shadowBlur: Math.round(unit * 0.004), shadowOffsetX: 0, shadowOffsetY: 0 },
      transform: { position: { x: right ? 1 + (x * height) / width : (x * height) / width, y: y < 0 ? 1 + y : y } },
    })));
  }
  await session.commitTransaction(transaction, `Add ${view.name.toLowerCase()}`);
  return made;
}
