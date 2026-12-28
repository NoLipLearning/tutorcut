import type { MotionStage, StageCameraKey, StageIngredients, StageVector } from "./motion-stage";

/** Camera moves that can replace the one a ready-made scene comes with. Each keeps the things the scene looks at in the frame. */
export interface StageCameraMove {
  readonly id: string;
  readonly label: string;
  readonly path: (stage: MotionStage, given: Pick<StageIngredients, "duration" | "width" | "height" | "beats" | "tempo">) => readonly StageCameraKey[];
}
const DEG = Math.PI / 180;
/** Seconds of every hit in the scene: the beats of the music, or a steady tempo. */
export function sceneHits({ duration, beats, tempo }: Pick<StageIngredients, "duration" | "beats" | "tempo">): number[] {
  if (!tempo && beats?.length) return beats.filter((time) => time >= 0 && time <= duration);
  const every = Math.max(0.1, tempo || 0.5);
  return Array.from({ length: Math.min(4000, Math.floor(duration / every + 1e-6) + 1) }, (_, i) => i * every);
}
/** What the scene's own camera ends up looking at, how much of it fits in the frame, and which way it leans first. */
function subject(stage: MotionStage) {
  const last = stage.camera[stage.camera.length - 1] ?? { position: [0, 1.5, 7], target: [0, 1.2, 0], fov: 40 }, first = stage.camera[0] ?? last;
  const far = (key: Pick<StageCameraKey, "position" | "target">) => Math.hypot(...key.position.map((value, i) => value - key.target[i]));
  return { target: last.target as StageVector, half: Math.max(...[first, last].map((key) => far(key) * Math.tan(((key.fov ?? 40) / 2) * DEG))), side: first.position[0] > 0 ? 1 : -1 };
}
/** A place `turn` degrees around the target and `lift` degrees above it, from where `half` fills half the frame. The camera stays above the floor. */
function around(target: StageVector, half: number, fov: number, turn: number, lift: number, floor: boolean): StageVector {
  const far = half / Math.tan((fov / 2) * DEG), up = target[1] + far * Math.sin(lift * DEG);
  return [target[0] + far * Math.cos(lift * DEG) * Math.sin(turn * DEG), floor ? Math.max(0.35, up) : up, target[2] + far * Math.cos(lift * DEG) * Math.cos(turn * DEG)];
}
export const STAGE_CAMERA_MOVES: readonly StageCameraMove[] = [
  { id: "wide-tilt", label: "Wide and tilting", path: (stage, { duration }) => {
    const { target, half, side } = subject(stage), fov = 78, at = (share: number, turn: number, lift: number, roll: number, close: number): StageCameraKey => ({ time: duration * share, position: around(target, half * close, fov, turn * side, lift, !!stage.floor), target, fov, roll: roll * side, ease: "smooth" });
    return [at(0, -24, -7, 15, 1.12), at(0.5, 3, 5, -9, 1), at(1, 26, 14, 13, 0.92)];
  } },
  { id: "beat-tilt", label: "Tilts on every beat", path: (stage, given) => {
    const { target, half, side } = subject(stage), fov = 66, hits = sceneHits(given), quick = 0.16, keys: StageCameraKey[] = [];
    const pose = (n: number, share: number): Omit<StageCameraKey, "time"> => { const to = (n % 2 ? 1 : -1) * side; return { position: around(target, half * (1.06 - 0.1 * share), fov, to * (9 + 5 * share), 4, !!stage.floor), target, fov, roll: to * -11 }; };
    // It swings over quickly at a hit and drifts on until the next one.
    const starts = hits.filter((time, i) => i === 0 || time - hits[i - 1] > 0.05);
    if (!starts.length || starts[0] > 0) keys.push({ ...pose(0, 0), time: 0 });
    starts.forEach((time, i) => {
      const next = Math.min(given.duration, starts[i + 1] ?? given.duration), n = i + (starts[0] > 0 ? 1 : 0), swing = Math.min(quick, (next - time) * 0.6);
      if (time > 0) keys.push({ ...pose(n - 1, 1), time, ease: "linear" }, { ...pose(n, 0), time: time + swing, ease: "out" }); else keys.push({ ...pose(n, 0), time: 0 });
    });
    keys.push({ ...pose(starts.length - (starts[0] > 0 ? 0 : 1), 1), time: Math.max(given.duration, (keys[keys.length - 1]?.time ?? 0) + 0.01), ease: "linear" });
    return keys;
  } },
  { id: "low-arc", label: "Low half circle", path: (stage, { duration }) => {
    const { target, half, side } = subject(stage), fov = 58;
    return Array.from({ length: 9 }, (_, i): StageCameraKey => { const share = i / 8, turn = (-48 + 96 * share) * side; return { time: duration * share, position: around(target, half * 1.1, fov, turn, -4 + 10 * share, !!stage.floor), target, fov, roll: -turn * 0.12, ease: "linear" }; });
  } },
  { id: "crash-in", label: "Crash in", path: (stage, { duration }) => {
    const { target, half, side } = subject(stage), hit = Math.min(0.45, duration * 0.3), at = (time: number, close: number, fov: number, turn: number, roll: number, ease: StageCameraKey["ease"]): StageCameraKey => ({ time, position: around(target, half * close, fov, turn * side, 5, !!stage.floor), target, fov, roll: roll * side, ease });
    return [at(0, 3.4, 62, -14, -22, "linear"), at(hit, 0.98, 62, 4, 5, "out"), at(duration, 0.82, 62, 9, 1, "smooth")];
  } },
];
/** Scenes that are a journey: another camera would miss them. */
export const TRAVELLING_SCENES: readonly string[] = ["word-canyon", "light-tunnel", "reality-accordion", "frame-anatomy", "gravity-collapse", "impossible-room", "memory-carousel", "letter-flight"];
