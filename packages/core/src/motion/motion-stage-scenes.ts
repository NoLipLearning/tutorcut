import type { MotionAsset } from "./types";
import type { MotionStage, StageCameraKey, StageIngredients, StageItem, StageVector } from "./motion-stage";
import { actMix, actSmooth, stageLetters, stageLetterWidth, type StageAmountKey } from "./motion-stage-acts";
import { sceneHits } from "./motion-stage-cameras";

/** The scenes where the picture itself comes apart, folds or gathers. `buildStage` in motion-stage.ts calls these. */
export interface SceneTools {
  readonly base: Pick<MotionStage, "preset" | "seed" | "grain" | "vignette" | "shake">;
  readonly words: string;
  readonly every: number;
  readonly side: number;
  /** Width divided by height of the frame, and how far the camera steps back for a tall one. */
  readonly wide: number;
  readonly back: number;
  readonly roll: (n: number) => number;
  readonly stand: (asset: MotionAsset, index: number, at: StageVector, height: number, extra?: Partial<StageItem>) => StageItem;
}
type Build = (given: StageIngredients, tools: SceneTools) => MotionStage;

const DEG = Math.PI / 180;
/** How far away something `height` tall fills the frame from top to bottom. */
const fills = (height: number, fov: number) => height / (2 * Math.tan((fov / 2) * DEG));
const share = (value: number | undefined, usual: number) => Math.max(0, Math.min(1, value ?? usual));
const many = (usual: number, given: StageIngredients, least: number, most: number) => Math.round(Math.max(least, Math.min(most, usual * (given.pieces ?? 1))));
/** Every picture there is; cut-outs when there is nothing else. */
const pagesOf = ({ pictures, cast }: StageIngredients) => (pictures.length ? pictures : cast).map((asset) => asset.id);

const accordion: Build = (given, { base, side, wide }) => {
  const { duration } = given, ids = pagesOf(given), tall = 4, fov = 36, near = fills(tall, fov) * 0.97, turns = Math.max(1, Math.min(8, Math.round(duration / 2)));
  const pages = ids.length > 1 ? ids : [...ids, ...ids], slot = duration / turns, first = share(given.moment, 0.15) * slot * 0.9, keys: StageAmountKey[] = [{ time: 0, value: 0 }], camera: StageCameraKey[] = [];
  const front: StageCameraKey = { time: 0, position: [0, tall / 2, near], target: [0, tall / 2, 0], fov };
  for (let i = 0; i < turns; i++) {
    const from = i * slot + first, to = Math.max(from + 0.2, (i + 1) * slot - Math.min(0.35, slot * 0.12)), way = i % 2 ? -side : side;
    keys.push({ time: from, value: i, ease: "linear" }, { time: to, value: i + 1, ease: "smooth" });
    camera.push({ ...front, time: from }, { time: (from + to) / 2, position: [2.7 * way, tall * 0.72, near * 1.12], target: [0, tall / 2, 0], fov, roll: -3 * way }, { ...front, time: to });
  }
  return {
    ...base, background: given.color ?? "#14161c", mist: 0, ambient: 0.4, floor: { kind: "plain", color: given.color ?? "#23262f" },
    items: [{ id: "paper", name: "Paper", ...(pages.length ? {} : { color: given.color ?? "#e9e2d2" }), position: [0, 0, 0], height: tall, aspect: wide, cover: true, look: "glow", shadow: true, sheet: { kind: "fold", parts: many(10, given, 3, 40), pages, keys } }],
    lights: [{ color: "#fff1dd", strength: 260, position: [-3 * side, 7, 6], target: [0, 1, 0], angle: 38, shadow: true, softness: 0.8 }],
    debris: [{ kind: "dust", amount: 0.25, speed: 0.15, colors: ["#ffffff"] }], camera, blur: 0.12, glow: 0.12, shake: 0, vignette: 0.2, grain: 0.15,
  };
};

const anatomy: Build = (given, { base, side, wide }) => {
  const { duration } = given, tall = 4, fov = 40, near = fills(tall, fov) * 0.97, first = duration * share(given.moment, 0.1) * 0.6, at = (part: number) => first + (duration - first) * part;
  const still: StageCameraKey = { time: 0, position: [0, tall / 2, near], target: [0, tall / 2, 0], fov };
  return {
    ...base, background: "#020306", mist: 0.05, mistColor: given.color ?? "#1d3a66", ambient: 0.4,
    items: [{ id: "picture", name: "Picture", assets: pagesOf(given).slice(0, 1), color: "#ffffff", position: [0, 0, 0], height: tall, aspect: wide, cover: true, look: "glow", shadow: false,
      sheet: { kind: "layers", parts: many(180, given, 12, 250), spread: 11, keys: [{ time: first, value: 0 }, { time: at(0.34), value: 1 }, { time: at(0.66), value: 1 }, { time: at(0.93), value: 0 }] } }],
    lights: [], debris: [{ kind: "dust", amount: 0.5, speed: 0.3, colors: [given.color ?? "#a9c8ff"] }],
    camera: [still, { ...still, time: first }, { time: at(0.3), position: [2.6 * side, 2.7, near * 0.95], target: [-0.3 * side, 1.9, -1], fov: 46, roll: 4 * side },
      { time: at(0.5), position: [0.7 * side, 1.7, 1.6], target: [-0.5 * side, 2.1, -4], fov: 58, roll: -5 * side, focus: 3.4 }, { time: at(0.68), position: [-1.9 * side, 2.3, 2.6], target: [0.4 * side, 1.9, -3], fov: 52, roll: 3 * side }, { ...still, time: at(0.95) }],
    blur: 0.25, glow: 0.3, shake: 0, vignette: 0.15, grain: 0.15,
  };
};

const collapse: Build = (given, { base, side, wide, roll, stand, back }) => {
  const { duration, cast, pictures } = given, fov = 42, eye: StageVector = [0, 1.6, 7.2 * back], deep = -4.5, start = duration * share(given.moment, 0.35) * 0.9, end = Math.min(duration * 0.97, start + Math.max(0.5, Math.min(2.2, duration * 0.5)));
  // The point is chosen on the screen, so it is put where that spot of the frame is, a little behind the middle of the scene.
  const depth = -1, high = 2 * (eye[2] - depth) * Math.tan((fov / 2) * DEG), to: StageVector = [(share(given.pointX, 0.5) - 0.5) * high * wide, eye[1] + (0.5 - share(given.pointY, 0.45)) * high, depth], tall = 2 * (eye[2] - deep) * Math.tan((fov / 2) * DEG) * 1.12;
  const said = (given.words ?? "").trim(), letters = said ? stageLetters(said, Math.min(6.4, 3.7 * wide * back), 1.5 * Math.min(1.6, back), cast.length ? 3.35 : 1.7) : [], prints = pictures.slice(1, 7), tone = given.color ?? "#ffd9a0";
  return {
    ...base, background: "#030305", mist: 0.05, mistColor: "#20242e", ambient: 0.5, pull: { to, start, end, swirl: 0.8 * side },
    items: [
      { id: "world", name: "World", ...(pictures.length ? { assets: [pictures[0].id] } : { color: given.color ?? "#58607a" }), position: [0, eye[1] - tall / 2, deep], height: tall, aspect: wide, cover: true, look: "glow", strength: 0.85, shadow: false, sheet: { kind: "shards", parts: many(420, given, 24, 1600) } },
      ...prints.map((asset, i): StageItem => { const to_ = i % 2 ? 1 : -1; return { id: `print-${i}`, name: asset.name, assets: [asset.id], position: [to_ * side * (1.7 + Math.floor(i / 2) * 1.05) * Math.min(1, wide), 0.15 + roll(20 + i) * 2.1, -2.4 + i * 0.35], rotation: [0, -to_ * 14, (roll(30 + i) - 0.5) * 22], height: 1.05, aspect: 1.25, cover: true, border: "#f3efe6", depth: 0.03, look: "lit", shadow: true, sway: 2 }; }),
      ...cast.slice(0, 4).map((asset, i) => stand(asset, i, [[0, 0, 0.4], [-1.7 * side, 0, -0.6], [1.75 * side, 0, -0.9], [-2.9 * side, 0, -1.6]][i] as unknown as StageVector, 2.3, { sway: 1 })),
      ...letters.map((one, i): StageItem => ({ id: `letter-${i}`, name: one.letter, words: one.letter, letter: true, position: [one.x, one.y, 0.9], height: one.height, depth: 0.16, look: "glow", strength: 0.95, color: given.letters || "#ffffff", shadow: false })),
      { id: "core", name: "Core", words: "●", position: [to[0], to[1] - 0.5, to[2]], height: 1, look: "glow", color: tone, strength: 7, shadow: false, fixed: true,
        keys: ([[start - 0.05, 0, "smooth"], [start + (end - start) * 0.25, 0.07, "out"], [end - 0.12, 0.3, "in"], [end, 0.62, "out"], [Math.max(end + 0.05, Math.min(duration, end + 0.4)), 0.03, "out"]] as const).map(([time, size, ease]) => ({ time, size, ease, position: [to[0], to[1] - size / 2, to[2]] })) },
    ],
    lights: [{ color: "#fff2e0", strength: 210, position: [3 * side, 5, 6], target: [0, 1, -1], angle: 38, shadow: true }, { color: tone, strength: 9, position: [to[0], to[1], to[2] + 1.5], target: [0, 1, -4], angle: 65 }],
    debris: [{ kind: "dust", amount: 0.9, speed: 0.15, colors: ["#ffffff", tone] }, { kind: "shards", amount: 0.3, speed: 0.05, colors: ["#8a8f9c", "#ffffff"] }],
    camera: [{ time: 0, position: eye, target: [0, eye[1], 0], fov }, { time: start, position: [0, eye[1], eye[2] * 0.985], target: [0, eye[1], 0], fov, ease: "linear" }, { time: end, position: [to[0] * 0.35, actMix(eye[1], to[1], 0.35), eye[2] * 0.72], target: to, fov: 50, roll: 14 * side, ease: "in" }, { time: Math.max(end + 0.05, duration), position: [to[0] * 0.35, actMix(eye[1], to[1], 0.35), eye[2] * 0.76], target: to, fov: 48, roll: 16 * side, ease: "out" }],
    blur: 0.2, glow: 0.45, rays: 0.35, raysFrom: to, shake: 0.35,
  };
};

const room: Build = (given, { base, side, wide, stand }) => {
  const { duration, cast } = given, ids = pagesOf(given), size = 4.4, long = size * 1.02, fov = 64, count = many(Math.max(3, Math.min(9, Math.round(duration * 0.8) + 2)), given, 2, 16), middle = size / 2;
  const cap = fills(size / Math.max(1, wide), fov) * 0.94, first = Math.min(1, duration * 0.2), begins = cap * 0.7, to = -(count - 1) * long + cap, pace = (begins - to) / (duration * 0.96 - first), tones = ["#d9d2c5", "#8fa3b8", "#c98f6b", "#7d9b86", "#b7a1c4"];
  /** The camera waits a moment while the first picture opens, and then never stops. */
  const along = (time: number) => (time < first ? actMix(cap, begins, (time / first) ** 3) : Math.max(to, begins - pace * (time - first)));
  /** It turns a quarter on its way through every room, so the next picture is upright again when it arrives. */
  const turnAt = (z: number) => { const through = Math.max(0, (z - cap) / -long); return 90 * side * (Math.floor(through) + actSmooth(0.15, 0.85, through % 1)); };
  const spin = (degrees: number, x: number, y: number): readonly [number, number] => [x * Math.cos(degrees * DEG) - y * Math.sin(degrees * DEG), middle + x * Math.sin(degrees * DEG) + y * Math.cos(degrees * DEG)];
  const items = Array.from({ length: count }, (_, k): StageItem[] => {
    const at = -k * long, upright = 90 * side * k, opens = k ? first + (begins - (at + size * 1.6)) / pace : 0.01 * duration, length = k ? Math.max(0.2, (size * 1.15) / pace) : first * 1.05, last = k === count - 1;
    const flaps = [0, 180, 90, -90].map((turn, j): StageItem => {
      const [x, y] = spin(upright + turn, 0, -middle), begin = opens + (3 - j) * length * 0.1;
      return { id: `room-${k}-${j}`, name: `Wall ${k + 1}.${j + 1}`, ...(ids.length ? { assets: [ids[k % ids.length]] } : { color: tones[k % tones.length] }), position: [x, y, at - j * 0.012], rotation: [0, 0, upright + turn], hinged: true, height: long, aspect: size / long, cover: true, look: "glow", strength: [1, 0.72, 0.86, 0.86][j], shadow: false,
        ...(last ? {} : { keys: [{ time: begin, rotation: [0, 0, upright + turn] }, { time: begin + length * 0.7, rotation: [-90, 0, upright + turn] }] }) };
    });
    const guest = last ? undefined : cast[k % Math.max(1, cast.length)], off = (k % 2 ? 1 : -1) * size * 0.27, [gx, gy] = spin(upright, off, -middle);
    return [...flaps, ...(guest ? [stand(guest, k, [gx, gy, at - long * 0.62], 2, { id: `guest-${k}`, hinged: true, rotation: [0, 0, upright], look: "glow", shadow: false, keys: [{ time: opens + length * 0.35, rotation: [-90, 0, upright], size: 0 }, { time: opens + length * 0.75, rotation: [0, 0, upright], size: 1, ease: "out" }] })] : [])];
  }).flat();
  const steps = Math.max(24, count * 10);
  return {
    ...base, background: given.color ?? "#07080c", mist: 0.35, mistColor: given.color ?? "#07080c", ambient: 0.6, items, lights: [], debris: [{ kind: "dust", amount: 0.4, speed: 0.4, colors: ["#ffffff"] }],
    camera: Array.from({ length: steps + 1 }, (_, i): StageCameraKey => { const time = (i / steps) * duration, z = along(time); return { time, position: [0, middle, z], target: [0, middle, z - 4], fov, roll: turnAt(z), focus: 4, ease: "linear" }; }),
    blur: 0.08, glow: 0.2, shake: 0, vignette: 0.3, grain: 0.2,
  };
};

const carousel: Build = (given, { base, side, back, roll, stand, words }) => {
  const { duration, cast, pictures } = given, ids = pictures.map((asset) => asset.id), count = ids.length ? many(Math.max(9, Math.min(14, ids.length)), given, 3, 30) : 0, fov = 40, far = 7.2 * (0.4 + 0.6 * back);
  const moment = share(given.moment, 0.3) * duration, glide = Math.max(0.25, Math.min(0.7, duration * 0.14)), stay = Math.max(0.35, Math.min(1.2, duration * 0.14)), gap = Math.max(stay + glide * 2 + 0.3, 2.6), near = 1.5, starts: number[] = [];
  // One after the other comes to the camera; the last one stays, as a way into the next shot.
  for (let at = Math.max(glide, moment); at < duration - stay - glide * 2; at += gap) starts.push(at);
  const closing = duration - stay * 0.5;
  starts.push(closing);
  const pace = 0.085 * side, visitor = (n: number) => Math.round(((n * 5 + 1) * Math.max(1, count - 1)) / 7) % Math.max(1, count), drift = (time: number): StageVector => { const t = time / duration; return [actMix(-0.9, 0.9, t) * side, actMix(1.9, 1.45, t), far - t * 0.9]; };
  const focus = (time: number, on: boolean): StageCameraKey => ({ time, position: drift(time), target: [0, 1.45, 0], fov, focus: on && count ? near : far, ease: "smooth" });
  const camera = [focus(0, false), ...starts.flatMap((at) => (at === closing ? [focus(at - glide, false), focus(at, true)] : [focus(at - glide, false), focus(at, true), focus(at + stay, true), focus(at + stay + glide, false)]))].filter((key, i, all) => i === 0 || key.time > all[i - 1].time + 1e-3);
  const hero = cast[0];
  return {
    ...base, background: "#0a0806", mist: 0.18, mistColor: given.color ?? "#6b4a2c", ambient: 0.5, floor: { kind: "mirror", color: "#14100c" },
    items: [
      hero ? stand(hero, 0, [0, 0, 0], 2.5) : { id: "words", name: words, words, position: [0, 0.9, 0], height: Math.min(1.2, 4.5 / words.length), depth: 0.3, look: "glow", strength: 0.9, color: given.letters || "#fff3df", shadow: true },
      ...Array.from({ length: count }, (_, i): StageItem => {
        const upper = i % 3 === 2, picture = pictures[i % pictures.length], visits = starts.flatMap((at, n) => (visitor(n) === i ? [{ start: at, end: at === closing ? duration + 3600 : at + stay, glide }] : []));
        return { id: `photo-${i}`, name: picture.name, assets: [picture.id], cover: true, border: "#f5efe2", aspect: 1.4, position: [0, upper ? 2.35 : 0.65 + roll(50 + i) * 0.25, 0], rotation: [0, 0, (roll(60 + i) - 0.5) * 16], height: upper ? 0.85 : 1.05, look: "glow", strength: 0.92, shadow: true,
          orbit: { around: [0, 0, 0], radius: upper ? 2.7 : 3.2, speed: upper ? -pace * 1.3 : pace, phase: i / count + (roll(70 + i) - 0.5) * 0.02, bob: 0.08, tilt: upper ? -0.3 : 1.15 }, ...(visits.length ? { visits } : {}) };
      }),
    ],
    lights: [{ color: "#ffd9a6", strength: 260, position: [2.5 * side, 6, 5], target: [0, 1, 0], angle: 34, shadow: true }, { color: given.color ?? "#ff9a4a", strength: 90, position: [-4 * side, 3, -3], target: [0, 1.2, 0], angle: 45 }],
    debris: [{ kind: "dust", amount: 0.6, speed: 0.2, colors: ["#ffe6bf"] }], camera, blur: 0.45, glow: 0.3, rays: 0.12, raysFrom: [0, 6, -5], shake: 0.15,
  };
};

const magnets: Build = (given, { base, side, wide, back, words, roll, every }) => {
  const { duration, pictures } = given, [first, ...rest] = words.split(/\s*[/|]\s*/).filter(Boolean), then = rest.join(" "), from = then ? first : "", goal = then || first || words, fit = Math.min(7.4, 3.9 * wide * back), high = Math.min(5, 3 * back);
  const a = stageLetters(from, fit, high, 1.7).slice(0, 40), b = stageLetters(goal, fit, high, 1.7).slice(0, 40), leave = then ? duration * share(given.moment, 0.25) * 0.8 : 0, settle = Math.max(leave + 0.8, duration * 0.72), tone = given.color ?? "#ff3b30";
  const free = a.map((_, i) => i), pairs = b.map((one) => { const same = free.findIndex((i) => a[i].letter === one.letter); return same < 0 ? undefined : free.splice(same, 1)[0]; });
  const away = (n: number): StageVector => { const turn = roll(100 + n) * 6.283; return [Math.cos(turn) * (11 + roll(200 + n) * 3) * back, 1 + Math.sin(turn) * 8 * back, -2 + roll(300 + n) * 6]; };
  const look = (letter: string, i: number): Omit<StageItem, "id" | "position" | "height"> => ({ name: letter, words: letter, letter: true, depth: 0.3, edge: i % 2 ? ["#c9d3df", "#5d6875"] : [tone, "#3a0d0a"], look: "glow", strength: 0.95, color: given.letters || "#ffffff", shadow: false });
  const arrive = (i: number) => settle - 0.35 + (0.35 * i) / Math.max(1, b.length - 1);
  return {
    ...base, background: "#07080b", mist: 0.05, mistColor: "#1b2430", ambient: 0.4,
    items: [
      ...(pictures.length ? [{ id: "backdrop", name: "Backdrop", assets: pictures.map((one) => one.id), every: every * 60, cover: true, aspect: Math.max(1.78, wide), position: [0, 1.7 - 9.5 * back, -9] as StageVector, height: 19 * back, look: "glow" as const, strength: 0.28, shadow: false }] : []),
      ...b.map((one, i): StageItem => { const old = pairs[i] === undefined ? undefined : a[pairs[i]]; return { ...look(one.letter, i), id: `letter-${i}`, position: old ? [old.x, old.y, 0] : away(i), height: one.height, swarm: { to: [one.x, one.y, 0], leave, arrive: arrive(i) },
        ...(old && Math.abs(old.height - one.height) > 0.01 ? { keys: [{ time: leave, size: old.height / one.height }, { time: settle, size: 1 }] } : {}) }; }),
      ...free.map((from_, i): StageItem => ({ ...look(a[from_].letter, i + 1), id: `spare-${i}`, position: [a[from_].x, a[from_].y, 0], height: a[from_].height, swarm: { to: away(i + 50), leave, arrive: settle }, keys: [{ time: settle - 0.3, size: 1 }, { time: settle, size: 0 }] })),
    ],
    lights: [], debris: [{ kind: "sparks", amount: 0.35, speed: 10, colors: ["#ffffff", tone] }, { kind: "dust", amount: 0.4, speed: 0.3, colors: ["#ffffff"] }],
    camera: [{ time: 0, position: [-0.8 * side, 1.5, 8 * back], target: [0, 1.7, 0], fov: 40, roll: -2 * side }, { time: (leave + settle) / 2, position: [1.7 * side, 2.5, 7 * back], target: [0, 1.6, 0], fov: 46, roll: 5 * side }, { time: settle, position: [0.25 * side, 1.7, 7.4 * back], target: [0, 1.7, 0], fov: 40 }, { time: Math.max(settle + 0.05, duration), position: [0, 1.7, 6.9 * back], target: [0, 1.7, 0], fov: 40, ease: "linear" }],
    blur: 0.2, glow: 0.3, shake: 0.35,
  };
};

const flight: Build = (given, { base, side, wide, back, words, roll }) => {
  const { duration } = given, ids = pagesOf(given), said = words.split(/\s+/).slice(0, 12), gap = 13, fov = 58, read = 8.6, slot = duration / said.length;
  const tones = given.color ? [given.color] : ["#ff2a3c", "#19c8ff", "#ffc21f", "#a43bff", "#2fe37a"], fit = 2 * read * Math.tan((fov / 2) * DEG) * wide * 0.92;
  // Each word is read first; then the camera shoots through it, and its letters jump out of the way.
  const through = (k: number) => (k + 1) * slot - slot * 0.12, camera: StageCameraKey[] = [];
  said.forEach((_, k) => {
    const z = -k * gap, tilt = (k % 2 ? 1 : -1) * side, last = k === said.length - 1, from = k * slot;
    camera.push({ time: from + (k ? slot * 0.1 : 0), position: [0.5 * tilt, 1.7, z + read], target: [0, 2, z - 2], fov, roll: 5 * tilt, focus: read, ease: "out" },
      { time: last ? duration : from + slot * 0.62, position: [-0.3 * tilt, 1.95, z + read * (last ? 0.72 : 0.84)], target: [0, 2, z - 4], fov, roll: -3 * tilt, focus: read * 0.8, ease: "linear" });
    if (!last) camera.push({ time: through(k), position: [0, 2, z + 0.4], target: [0, 2, z - 9], fov: 74, roll: 12 * tilt, focus: 7, ease: "in" });
  });
  const items = said.flatMap((word, k): StageItem[] => {
    const letters = stageLetters(word, fit, 5.4 * Math.min(1.5, back), 2), z = -k * gap, last = k === said.length - 1, tone = tones[k % tones.length], own = letters.map((one) => (stageLetterWidth(one.letter) * one.height) / 2), from = Math.min(...letters.map((one, i) => one.x - own[i])), whole = Math.max(...letters.map((one, i) => one.x + own[i])) - from;
    return letters.map((one, i) => {
      const middle = Math.abs(one.x) < one.height * 0.2, to = middle ? 0 : Math.sign(one.x), id = `letter-${k}-${i}`, at: StageVector = [one.x, one.y, z], open: StageVector = [one.x * 1.25 + to * 3.4, one.y + (middle ? (roll(40 + k) < 0.5 ? -7 : 7) : (roll(60 + k * 20 + i) - 0.5) * 1.6), z + 1.2];
      return { id, name: one.letter, words: one.letter, letter: true, ...(ids.length ? { assets: [ids[k % ids.length]], window: [(one.x - own[i] - from) / whole, (one.x + own[i] - from) / whole] as const } : {}), position: at, height: one.height, depth: 1.5, edge: [tone, tone, "#08080c"], look: "glow", strength: 0.96, color: ids.length ? "#ffffff" : given.letters || "#ffffff", shadow: false,
        ...(last ? {} : { keys: [{ time: through(k) - Math.min(0.55, slot * 0.34), position: at, rotation: [0, 0, 0] as StageVector }, { time: through(k), position: open, rotation: [0, -to * 38, to * -9] as StageVector, ease: "in" as const }] }) };
    });
  });
  const deep = -(said.length - 1) * gap;
  return {
    ...base, background: "#020206", mist: 0.14, mistColor: given.color ?? "#1a2350", ambient: 0.5, items, lights: [],
    debris: [{ kind: "lines", amount: 0.35, speed: 26, colors: ["#ffffff", ...tones] }, { kind: "dust", amount: 0.5, speed: 1, colors: ["#ffffff"] }],
    camera, blur: 0.12, glow: 0.35, rays: 0.35, raysFrom: [0, 5, deep - 14], shake: 0.4,
  };
};

const mirror: Build = (given, { base, side, back, wide, words, stand }) => {
  const { cast, duration } = given, fit = Math.min(8.4, 5.2 * wide * back), letters = stageLetters(words, fit, 3.6, 0), rows = [...new Set(letters.map((one) => one.y))].sort((a, b) => b - a), said = words.trim().split(/\s+/);
  // The rows as `stageLetters` split them, each one solid piece of letters standing on the one below.
  let next = 0;
  const lines = rows.map((y) => { let left = letters.filter((one) => one.y === y).length; const line: string[] = []; while (left > 0 && next < said.length) { left -= [...said[next]].length; line.push(said[next++].toUpperCase()); } return line.join(" "); }).filter(Boolean);
  const long = Math.max(...lines.map((line) => line.length)), tall = Math.min(1.75, 3.5 / lines.length, fit / (long * 0.72)), centre = lines.length * tall * 0.52;
  const wheel = given.color ? [given.color, "#ffffff"] : ["#ff1f6b", "#16d5ff", "#ffd400", "#7a2bff", "#24ff7a", "#ff5a12"], turn = Math.floor(stageStart(given.seed) * wheel.length), colors = given.color ? wheel : [...wheel.slice(turn), ...wheel.slice(0, turn)];
  return {
    ...base, background: "#020203", mist: 0.16, ambient: 0.22, floor: { kind: "mirror", color: "#08080a" },
    hits: { colors, ...(given.tempo || !given.beats?.length ? { every: Math.max(0.1, given.tempo || 0.5) } : { times: sceneHits(given) }) },
    items: [
      ...lines.map((line, i): StageItem => ({ id: `row-${i}`, name: line, words: line, position: [0, 0.02 + (lines.length - 1 - i) * tall * 1.02, 0], height: tall, depth: 0.75, look: "lit", color: given.letters || "#ffffff", shadow: true,
        type: { shape: "crown", lines: 1, twist: 0, wave: 0, bevel: 0.03, side: "#d8d8e0", edge: "#ffffff", metal: 0.25, glow: 0.35, sparks: 0 } })),
      ...cast.slice(0, 2).map((asset, i) => stand(asset, i, [(i ? 1 : -1) * side * (fit / 2 + 0.7), 0, 0.9], 2.5, { sway: 3 })),
    ],
    lights: [
      { color: "#ffffff", strength: 230, position: [-5 * side, 6, 7], target: [0, 0.8, 0], angle: 36, shadow: true },
      { color: "#ffffff", strength: 130, position: [6 * side, 3, 4], target: [0, 0.8, 0], angle: 40 },
      { color: "#ffffff", strength: 420, position: [0, 6, -7], target: [0, 0.6, 0], angle: 46 },
    ],
    debris: [{ kind: "dust", amount: 0.35, speed: 0.25, colors: ["#ffffff"] }],
    camera: [
      { time: 0, position: [-3.4 * side, 0.55, 7.2 * back], target: [0, centre, 0], fov: 48, roll: -7 * side },
      { time: duration, position: [3 * side, 1.5, 6.2 * back], target: [0, centre, 0], fov: 48, roll: 6 * side, ease: "linear" },
    ],
    blur: 0.12, glow: 0.5, rays: 0.12, raysFrom: [0, 3, -8], shake: 0.4,
  };
};
const stageStart = (seed: number) => { const x = Math.sin(seed * 12.9898) * 43758.5453; return x - Math.floor(x); };

export const PIECE_SCENES = { "reality-accordion": accordion, "frame-anatomy": anatomy, "gravity-collapse": collapse, "impossible-room": room, "memory-carousel": carousel, "magnetic-alphabet": magnets, "letter-flight": flight, "mirror-stage": mirror } as const satisfies Record<string, Build>;
export type PieceSceneId = keyof typeof PIECE_SCENES;
/** The extra controls each of them has. */
export type SceneExtra = "pieces" | "moment" | "point" | "tempo";
export const SCENE_EXTRAS: Readonly<Record<string, readonly SceneExtra[]>> = {
  "reality-accordion": ["pieces", "moment"], "frame-anatomy": ["pieces", "moment"], "gravity-collapse": ["pieces", "moment", "point"], "impossible-room": ["pieces"], "memory-carousel": ["pieces", "moment"], "magnetic-alphabet": ["moment"], "mirror-stage": ["tempo"],
};
