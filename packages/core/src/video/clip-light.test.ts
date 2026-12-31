import { describe, expect, it } from "vitest";
import { fitFor, isLightLed, liftFor, LIGHT_LED, lightFromText, lightToText, measureLight, type ClipLight } from "./clip-light";
import { HYPER_EFFECT_SPECS, HYPER_PRESETS, resolveQuickChanges, type HyperEffectType } from "./hyper-effects";
import { LOOK_PRESETS } from "./look-effects";
import { applyExposure, applyProEffect, PRO_EFFECT_DEFAULTS } from "./pro-effects";
import { standoutMask } from "./standout-mask";

const W = 64, H = 36;
/** Somebody dark in front of a lit wall, with the light squeezed between `from` and `to`. */
const picture = (from: number, to: number) => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, body = Math.hypot((x - 38) / 9, (y - 26) / 16) < 1, v = body ? 0.12 + 0.1 * Math.sin(x) * Math.sin(y) : 0.5 + 0.45 * (x / W);
    for (let k = 0; k < 3; k++) data[o + k] = 255 * (from + (to - from) * Math.min(1, Math.max(0, v * [1, 0.95, 0.9][k])));
    data[o + 3] = 255;
  }
  return data;
};
const CLIPS = { night: picture(0, 0.1), dark: picture(0.02, 0.28), foggy: picture(0.42, 0.6), washed: picture(0.72, 1) };
const look = (data: Uint8ClampedArray) => {
  let sum = 0, squares = 0;
  for (let i = 0; i < data.length; i += 4) { const v = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; sum += v; squares += v * v; }
  const count = data.length / 4;
  return { light: sum / count, spread: Math.sqrt(Math.max(0, squares / count - (sum / count) ** 2)) };
};
const draw = (type: string, params: object, data: Uint8ClampedArray) => {
  const out = new Uint8ClampedArray(data), usual = PRO_EFFECT_DEFAULTS[type as never] as object;
  applyProEffect(type, { ...usual, ...params, ...("time" in usual ? { time: 0.73 } : {}) }, out, W, H);
  return out;
};

const shows = (data: Uint8ClampedArray) => { const { light, spread } = look(data); return light > 7 && light < 249 && spread > 6; };

describe("effects fitted to the clip's light", () => {
  it("leaves clips with a usual spread of light alone, and black and white cards too", () => {
    expect(fitFor(measureLight([picture(0, 1)])!)).toBeNull();
    for (const v of [0, 1]) expect(fitFor({ low: v, mid: v, high: v })).toBeNull();
    for (const data of Object.values(CLIPS)) expect(fitFor(measureLight([data])!)).not.toBeNull();
  });
  it("keeps what was measured as text, and refuses nonsense", () => {
    expect(lightFromText(lightToText({ low: 0.1, mid: 0.25, high: 0.5 }))).toEqual({ low: 0.1, mid: 0.25, high: 0.5 });
    for (const text of [undefined, 3, "", "1 2 3", "0.5 0.2 0.9", "0 0.5 1 1", "a b c"]) expect(lightFromText(text)).toBeNull();
    expect(measureLight([new Uint8ClampedArray(16)])).toBeNull();
  });

  const cases = [...LIGHT_LED.map((type) => ({ id: type, type, params: {} })), ...HYPER_PRESETS, ...LOOK_PRESETS]
    // Some swallow the picture on purpose, such as a projector that fails.
    .filter(({ id, type, params }) => isLightLed(type) && id !== "hyper-shutter-failure" && shows(draw(type, params, picture(0, 1))));
  for (const [name, data] of Object.entries(CLIPS)) it(`shows something in every effect led by light, on a ${name} clip`, () => {
    const clipLight = lightToText(measureLight([data])!), lost: string[] = [];
    expect(cases.length).toBeGreaterThan(38);
    for (const { id, type, params } of cases) {
      if (!shows(draw(type, { ...params, clipLight }, data))) lost.push(id);
    }
    expect(lost).toEqual([]);
  });

  it("can be switched off, fades with the effect's strength and leaves a dark clip dark under added light", () => {
    const data = CLIPS.dark, clipLight = lightToText(measureLight([data])!), burn = (params: object) => draw("hyper-burn", params, data);
    expect(burn({ clipLight, fit: false })).toEqual(burn({}));
    expect(burn({ clipLight })).not.toEqual(burn({}));
    const faint = burn({ clipLight, amount: 2 });
    expect(Math.max(...faint.map((v, i) => Math.abs(v - data[i])))).toBeLessThan(9);
    const glow = draw("look-glow", { clipLight }, data);
    expect(glow[2 * 4]).toBeLessThan(140);
  });
  it("offers the setting on exactly those effects, and Quick Changes passes the light on", () => {
    for (const [type, spec] of Object.entries(HYPER_EFFECT_SPECS)) expect(spec.params.some(({ key }) => key === "fit"), type).toBe(isLightLed(type as HyperEffectType));
    expect(resolveQuickChanges({ type: "hyper-quick", params: { time: 0.05, clipLight: "0.00 0.10 0.20" } }).params.clipLight).toBe("0.00 0.10 0.20");
  });
  it("lifts whole clips so that they can be seen", () => {
    for (const [name, data] of Object.entries(CLIPS)) {
      const lift = liftFor(measureLight([data])!)!, out = new Uint8ClampedArray(data);
      applyExposure(out, lift.exposure, lift.offset, lift.gamma);
      const { light, spread } = look(out);
      expect(light, name).toBeGreaterThan(60); expect(light, name).toBeLessThan(200); expect(spread, name).toBeGreaterThan(20);
    }
    expect(liftFor({ low: 0, mid: 0.4, high: 1 } satisfies ClipLight)).toBeNull();
  });
});

describe("what stands out where nobody is", () => {
  const cup = (draw: (x: number, y: number) => number) => { const data = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) { const v = draw(i % W, Math.floor(i / W)); data.set([v, v, v, 255], i * 4); } return data; };
  it("finds one thing near the middle, holes and all", () => {
    const mask = standoutMask(cup((x, y) => { const d = Math.hypot(x - 30, y - 18); return d < 9 && d > 3 ? 220 : 40; }), W, H)!;
    expect([mask[(18 * W + 30) * 4 + 3], mask[(18 * W + 37) * 4 + 3], mask[3], mask[(34 * W + 60) * 4 + 3]]).toEqual([255, 255, 0, 0]);
  });
  it("says so when nothing does", () => {
    expect(standoutMask(cup(() => 90), W, H)).toBeNull();
    expect(standoutMask(cup((x, y) => (x === 30 && y === 18 ? 255 : 40)), W, H)).toBeNull();
  });
});
