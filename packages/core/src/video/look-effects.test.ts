import { describe, expect, it } from "vitest";
import { applyProEffect, isProEffectNeutral, PRO_EFFECT_DEFAULTS, PRO_EFFECT_SPECS, PRO_EFFECTS_WRITING_ALPHA } from "./pro-effects";
import { LOOK_EFFECT_TYPES, LOOK_MOVES, LOOK_PRESETS } from "./look-effects";

const W = 160, H = 90;
type Paint = (x: number, y: number) => readonly number[];
const picture = (paint: Paint) => { const data = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) { const c = paint(i % W, Math.floor(i / W)); data.set([c[0], c[1], c[2], c[3] ?? 255], i * 4); } return data; };
const run = (type: string, params: Record<string, unknown>, data: Uint8ClampedArray) => { const out = data.slice(); applyProEffect(type, { ...PRO_EFFECT_DEFAULTS[type as "look-flash"], ...params }, out, W, H); return out; };
const at = (data: Uint8ClampedArray, x: number, y: number) => Array.from(data.slice((y * W + x) * 4, (y * W + x) * 4 + 4));
const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
const gray: Paint = () => [90, 90, 90];
const lamp: Paint = (x, y) => (Math.hypot(x - 80, y - 45) < 5 ? [255, 255, 255] : [20, 20, 20]);
const stripes: Paint = (x, y) => [(x * 7) % 256, (y * 11) % 256, 120];

describe("the second effects pack", () => {
  it("does nothing at strength 0", () => {
    for (const type of LOOK_EFFECT_TYPES) expect(isProEffectNeutral(type, { ...Object.fromEntries(PRO_EFFECT_SPECS[type].params.map((p) => [p.key, p.default])), amount: 0 }), type).toBe(true);
  });
  it("only sets settings its effect has, inside their range", () => {
    for (const { id, type, params } of LOOK_PRESETS) for (const [key, value] of Object.entries(params)) {
      const spec = PRO_EFFECT_SPECS[type].params.find((p) => p.key === key);
      expect(spec, `${id} ${key}`).toBeTruthy();
      if (spec && typeof value === "number" && "min" in spec) { expect(value, `${id} ${key}`).toBeGreaterThanOrEqual(spec.min as number); expect(value, `${id} ${key}`).toBeLessThanOrEqual(spec.max as number); }
      if (spec && typeof value === "string" && "options" in spec) expect((spec.options ?? []).map((o) => o.value), `${id} ${key}`).toContain(value);
    }
    expect(new Set(LOOK_PRESETS.map((p) => p.id)).size).toBe(LOOK_PRESETS.length);
  });
  it("changes with time and shows the same picture for the same moment", () => {
    for (const type of ["look-flash", "look-specks", "look-leak", "look-shake", "look-film", "look-tv", "look-view", "look-water", "look-photo", "look-weather"]) {
      const one = run(type, { time: 0.1 }, picture(stripes));
      expect(run(type, { time: 0.1 }, picture(stripes)), type).toEqual(one);
      expect(apart(run(type, { time: 0.6 }, picture(stripes)), one), type).toBeGreaterThan(0.05);
    }
  });
});

describe("light", () => {
  it("a flash is brightest at its start, fades, and comes again", () => {
    const value = (time: number, every = 0) => at(run("look-flash", { amount: 100, time, every }, picture(gray)), 5, 5)[0];
    expect(value(0)).toBeGreaterThan(240);
    expect(value(0.3)).toBeLessThan(value(0.05));
    expect(value(3)).toBeLessThanOrEqual(91);
    expect(value(2, 1)).toBeGreaterThan(240);
  });
  it("stars and glow reach out from a lamp and leave a dark picture alone", () => {
    for (const [type, params, x] of [["look-glints", { angle: 0, twinkle: 0, long: 60 }, 100], ["look-glow", { size: 60 }, 88]] as const) {
      expect(at(run(type, params, picture(lamp)), x, 45)[0], type).toBeGreaterThan(30);
      expect(apart(run(type, params, picture(() => [20, 20, 20])), picture(() => [20, 20, 20])), type).toBe(0);
    }
  });
  it("specks only add light", () => {
    const out = run("look-specks", { size: 20, many: 100, amount: 100 }, picture(gray));
    expect(Math.min(...out)).toBeGreaterThanOrEqual(90);
    expect(Math.max(...out.filter((_, i) => i % 4 < 3))).toBeGreaterThan(120);
  });
});

describe("camera, film and water", () => {
  it("a shake calms down, and goes on for ever with length 0", () => {
    const moved = (time: number, long: number) => apart(run("look-shake", { time, long }, picture(stripes)), picture(stripes));
    expect(moved(0.05, 0.6)).toBeGreaterThan(10);
    expect(moved(5, 0.6)).toBeLessThan(1);
    expect(moved(5, 0)).toBeGreaterThan(10);
  });
  it("jolts hold still between two jumps", () => {
    const at = (time: number) => run("look-shake", { time, long: 0, steps: true, rate: 10, blur: 0 }, picture(stripes));
    expect(apart(at(0.31), at(0.38))).toBe(0);
    expect(apart(at(0.31), at(0.41))).toBeGreaterThan(5);
  });
  it("a flight goes through the picture and comes round without a jump", () => {
    const at = (time: number) => run("look-tunnel", { time, speed: 1, dark: 0, blur: 0 }, picture(stripes));
    expect(apart(at(0.2), at(0.5))).toBeGreaterThan(5);
    expect(apart(at(1.999), at(2.001))).toBeLessThan(3);
    // Only the picture's own colors: a flat picture stays as it is.
    const flat = picture(() => [180, 60, 20]);
    expect(apart(run("look-tunnel", { time: 0.3, dark: 0 }, flat), flat)).toBeLessThan(1);
  });
  it("lightning reaches from one point to the other, takes a new shape and shows on nothing", () => {
    const go = (time: number, over = {}) => run("look-lightning", { time, fromX: 10, fromY: 50, toX: 90, toY: 50, branches: 0, light: 0, glow: 0, ...over }, picture(() => [0, 0, 0, 0]));
    const out = go(0.01);
    for (const share of [0.12, 0.5, 0.88]) {
      const x = Math.round(W * share); let best = 0;
      for (let y = 0; y < H; y++) best = Math.max(best, out[(y * W + x) * 4 + 3]);
      expect(best, `${share}`).toBeGreaterThan(80);
    }
    expect(apart(out, go(0.05))).toBe(0);
    expect(apart(out, go(0.1))).toBeGreaterThan(0.5);
    expect(apart(go(0.01, { bolts: 3, branches: 6 }), picture(() => [0, 0, 0, 0]))).toBeGreaterThan(apart(out, picture(() => [0, 0, 0, 0])));
  });
  it("moves the see-through parts of a cut-out along, with clean edges", () => {
    const cut = picture((x) => (x > 50 && x < 110 ? [200, 40, 40, 255] : [0, 0, 0, 0]));
    for (const type of LOOK_MOVES) {
      expect(PRO_EFFECTS_WRITING_ALPHA).toContain(type);
      const out = run(type, { time: 0.05, ...(type === "look-water" ? { kind: "heat", bend: 200 } : type === "look-kaleido" ? { kind: "tiles" } : type === "look-tunnel" ? { dark: 0 } : type === "look-limb" ? { jointX: 35, restX: 60, handX: 60, handY: 5 } : {}) }, cut);
      let changed = 0;
      for (let i = 0; i < W * H; i++) {
        if (out[i * 4 + 3] !== cut[i * 4 + 3]) changed++;
        // No dark rim: what is half see-through keeps its color.
        if (out[i * 4 + 3] > 40) expect(out[i * 4], type).toBeGreaterThan(185);
      }
      expect(changed, type).toBeGreaterThan(20);
    }
  });
  it("mirror tiles meet as mirror images", () => {
    const out = run("look-kaleido", { kind: "tiles", many: 4, speed: 0, amount: 100 }, picture((x) => [x, 0, 0]));
    for (const d of [5, 15, 30]) expect(Math.abs(at(out, 40 - d, 45)[0] - at(out, 40 + d, 45)[0])).toBeLessThanOrEqual(3);
    expect(at(out, 10, 45)[0]).toBeGreaterThan(50);
  });
  it("a silent film and night vision have the colors they should", () => {
    const film = at(run("look-film", { tone: "gray", grain: 0, halo: 0 }, picture(() => [200, 60, 60])), 80, 45);
    expect(film[0]).toBe(film[1]); expect(film[1]).toBe(film[2]);
    const night = at(run("look-view", { kind: "night", noise: 0, lines: 0 }, picture(() => [200, 60, 60])), 80, 45);
    expect(night[1]).toBeGreaterThan(night[0] * 1.3); expect(night[1]).toBeGreaterThan(night[2] * 1.3);
  });
});

describe("bendy limb", () => {
  // A brown arm from (80,45) to (136,45) with a white hand, on nothing.
  const arm = picture((x, y) => (Math.hypot(x - 136, y - 45) < 5 ? [255, 255, 255, 255] : x >= 70 && x <= 136 && Math.abs(y - 45) < 4 ? [150, 90, 50, 255] : [0, 0, 0, 0]));
  const rest = { jointX: 50, jointY: 50, restX: 85, restY: 50, wide: 16 };
  const hand = (data: Uint8ClampedArray) => { let x = 0, y = 0, many = 0; for (let i = 0; i < W * H; i++) if (data[i * 4] > 230 && data[i * 4 + 3] > 200) { x += i % W; y += Math.floor(i / W); many++; } return [x / many, y / many, many]; };
  it("leaves the picture alone while the hand is where it was", () => { expect(apart(run("look-limb", { ...rest, handX: 85, handY: 50 }, arm), arm)).toBe(0); });
  it.each([["near", 70, 20], ["behind the shoulder", 30, 40], ["far beyond its length", 98, 6], ["on the shoulder", 52, 50]])("puts the hand %s, still as big, in one piece", (_name, handX, handY) => {
    for (const side of ["left", "right"]) {
      const out = run("look-limb", { ...rest, handX, handY, side }, arm), [x, y, many] = hand(out);
      if (handY > 10) { expect(Math.hypot(x - handX * 1.6, y - handY * 0.9), side).toBeLessThan(3); expect(many).toBeGreaterThan(_name === "on the shoulder" ? 30 : 45); }
      // The old place is empty, and there is an arm of about the same size elsewhere.
      if (_name !== "far beyond its length") expect(at(out, 136, 45)[3]).toBe(0);
      expect(at(out, 74, 45)[3]).toBeGreaterThan(200);
      const solid = (data: Uint8ClampedArray) => { let sum = 0; for (let i = 3; i < data.length; i += 4) sum += data[i] / 255; return sum; };
      if (handY > 10 && _name !== "on the shoulder") expect(solid(out) / solid(arm)).toBeGreaterThan(0.8);
    }
  });
  it("does not punch a hole in what it moves over", () => {
    const body = picture((x, y) => (Math.hypot(x - 136, y - 45) < 5 ? [255, 255, 255, 255] : x < 80 || (x <= 136 && Math.abs(y - 45) < 4) ? [150, 90, 50, 255] : [0, 0, 0, 0]));
    const out = run("look-limb", { ...rest, handX: 25, handY: 40 }, body);
    for (let y = 0; y < H; y++) for (let x = 0; x < 78; x++) expect(at(out, x, y)[3], `${x},${y}`).toBeGreaterThan(250);
  });
});

describe("repair", () => {
  const rough = (x: number, y: number) => ((Math.sin(x * 127.1 + y * 311.7) * 43758.5453) % 1) * 24;
  it("takes noise out of flat parts and keeps an edge", () => {
    const noisy = picture((x, y) => { const v = (x < 80 ? 60 : 180) + rough(x, y); return [v, v, v]; }), out = run("look-clean", { amount: 100, near: 45, sharp: 0 }, noisy);
    const spread = (data: Uint8ClampedArray) => { const all: number[] = []; for (let y = 20; y < 70; y++) for (let x = 20; x < 60; x++) all.push(at(data, x, y)[0]); const mean = all.reduce((a, b) => a + b, 0) / all.length; return Math.sqrt(all.reduce((a, b) => a + (b - mean) ** 2, 0) / all.length); };
    expect(spread(out)).toBeLessThan(spread(noisy) * 0.45);
    expect(at(out, 82, 45)[0] - at(out, 77, 45)[0]).toBeGreaterThan(95);
  });
  it("softens light and dark skin, and nothing blue or gray", () => {
    const change = (r: number, g: number, b: number) => { const data = picture((x, y) => { const k = 1 + rough(x, y) / 240; return [r * k, g * k, b * k]; }); return apart(run("look-skin", { amount: 100, texture: 0 }, data), data); };
    expect(change(224, 172, 140)).toBeGreaterThan(1);
    expect(change(141, 95, 68)).toBeGreaterThan(0.6);
    expect(change(80, 55, 40)).toBeGreaterThan(0.3);
    expect(change(60, 90, 200)).toBe(0);
    expect(change(128, 128, 128)).toBe(0);
  });
});

describe("photo and weather", () => {
  it("the photo lands with a flash, has its border, and stays", () => {
    const frame = (time: number, params = {}) => run("look-photo", { time, turn: 0, ...params }, picture(stripes));
    expect(at(frame(0), 80, 45)[0]).toBeGreaterThan(200);
    expect(apart(frame(3), frame(4))).toBeLessThan(0.01);
    // 72 % of the width: the picture ends at 22, its border is there.
    expect(at(frame(4), 21, 45).slice(0, 3)).toEqual([250, 248, 242]);
    expect(at(frame(4, { dark: 100 }), 4, 45)[0]).toBeLessThan(5);
  });
  it("fire burns from below, rain and snow take their color, more is more", () => {
    const seen = (params: Record<string, unknown>) => run("look-weather", { time: 2, ...params }, picture(() => [0, 0, 0]));
    const rows = (data: Uint8ClampedArray, from: number, to: number) => { let sum = 0; for (let y = from; y < to; y++) for (let x = 0; x < W; x++) sum += data[(y * W + x) * 4]; return sum / (W * (to - from)); };
    const fire = seen({ kind: "fire" });
    expect(rows(fire, 80, 90)).toBeGreaterThan(rows(fire, 0, 20) + 60);
    for (const kind of ["embers", "smoke", "fog", "snow", "rain"]) expect(rows(seen({ kind, many: 95 }), 0, 90), kind).toBeGreaterThan(rows(seen({ kind, many: 10 }), 0, 90));
    const snow = seen({ kind: "snow", many: 100, tintR: 0, tintG: 255, tintB: 0 });
    expect(Math.max(...snow.filter((_, i) => i % 4 === 1))).toBeGreaterThan(150);
    expect(Math.max(...snow.filter((_, i) => i % 4 === 0))).toBe(0);
  });
});
