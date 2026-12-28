import { describe, expect, it } from "vitest";
import type { Effect } from "../types/timeline";
import { scaleEffectPixels } from "./effect-pixel-scale";
import { canScopeEffect } from "./effect-scope";
import { insideClip, LAB_EFFECT_SPECS, LAB_LOOKS, LAB_MAX_CELLS, labEffectUniforms, labMoments, NO_SHEET, type LabSheet } from "./lab-effects";
import { needsLabSheet, personBox } from "./lab-pictures";
import { cleanMask } from "./person-mask";
import { readSoundPeaks, writeSoundPeaks } from "./lab-sound";
import { clipHasLabMoments, LAB_EFFECT_TYPES, labNeedsPerson, type LabEffectType } from "./lab-types";
import { applyProEffect, isTimeVaryingProEffect, PRO_EFFECT_DEFAULTS, resolveProEffectParams } from "./pro-effects";
import { clipHasTemporalEffects } from "./temporal-effects";

/** A picture with a striped background and a person-sized block, and a sheet with three other moments of it. */
function scene(w: number, h: number) {
  const draw = (at: number, gw: number, gh: number) => {
    const data = new Uint8ClampedArray(gw * gh * 4);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const qx = (x + 0.5) / gw, qy = (y + 0.5) / gh, o = (y * gw + x) * 4, body = Math.abs(qx - at) < 0.12 && qy > 0.25;
      const c = body ? [220, 120, 60] : [40 + 120 * qx, 60 + 100 * qy, Math.floor(qx * 12) % 2 ? 160 : 90];
      data.set([...c, 255], o);
    }
    return data;
  };
  const cells = 4, cols = 2, mw = 32, mh = 32, cw = w, ch = h, mt = 2 * ch, sw = cols * Math.max(cw, mw), sh = mt + 2 * mh, pixels = { data: new Uint8ClampedArray(sw * sh * 4), width: sw, height: sh };
  const at = [0.5, 0.4, 0.6, 0.3];
  for (let i = 0; i < 3; i++) {
    const cell = draw(at[i + 1], cw, ch);
    for (let y = 0; y < ch; y++) pixels.data.set(cell.subarray(y * cw * 4, (y + 1) * cw * 4), ((Math.floor(i / cols) * ch + y) * sw + (i % cols) * cw) * 4);
  }
  for (let i = 0; i < cells; i++) for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    const v = Math.abs((x + 0.5) / mw - at[i]) < 0.12 && (y + 0.5) / mh > 0.25 ? 255 : 0;
    pixels.data.set([v, v, v, 255], ((mt + Math.floor(i / cols) * mh + y) * sw + (i % cols) * mw + x) * 4);
  }
  const sheet: LabSheet = { pixels, uniforms: { ...NO_SHEET, cells, cols, cw, ch, mt, mw, mh, person: 1, al: 0.38, at: 0.25, ar: 0.62, ab: 1, bl: 0.28, bt: 0.25, br: 0.52, bb: 1 } };
  return { picture: draw(at[0], w, h), sheet };
}
const paint = (type: LabEffectType, params: Record<string, unknown>, w = 48, h = 36, sheet?: LabSheet | null) => {
  const made = scene(w, h), data = new Uint8ClampedArray(made.picture);
  const [effect] = scaleEffectPixels([{ type, params: { ...PRO_EFFECT_DEFAULTS[type], time: 1.7, ...params } }], Math.min(w, h) / 1080);
  applyProEffect(type, effect.params, data, w, h, sheet === undefined ? made.sheet : sheet);
  return { before: made.picture, data };
};
const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); return sum / a.length; };

describe.each(LAB_EFFECT_TYPES)("%s", (type) => {
  it("changes nothing at strength 0, and something at 100", () => {
    const off = paint(type, { amount: 0 }), on = paint(type, {});
    expect(off.data).toEqual(off.before);
    expect(apart(on.data, on.before)).toBeGreaterThan(0.9);
  });
  it("draws the same picture every time", () => expect(paint(type, {}).data).toEqual(paint(type, {}).data));
  it("grows from nothing: a little strength is a little change", () => {
    const a = paint(type, { amount: 2 }), b = paint(type, {});
    expect(apart(a.data, a.before)).toBeLessThan(apart(b.data, b.before));
  });
  it("has three different looks made of real settings, each within its range", () => {
    expect(LAB_LOOKS[type]).toHaveLength(3);
    const seen = LAB_LOOKS[type].map((look) => {
      for (const [key, value] of Object.entries(look.params)) {
        const param = LAB_EFFECT_SPECS[type].params.find((entry) => entry.key === key);
        expect(param, key).toBeDefined();
        if (typeof value === "number") { expect(value).toBeGreaterThanOrEqual(param!.min!); expect(value).toBeLessThanOrEqual(param!.max!); }
        else if (typeof value === "string") expect(param!.options!.map((option) => option.value)).toContain(value);
      }
      return paint(type, { ...look.params }).data;
    });
    expect(apart(seen[0], seen[1])).toBeGreaterThan(0.2);
    expect(apart(seen[1], seen[2])).toBeGreaterThan(0.2);
  });
  it("gives finite numbers at the ends of every setting", () => {
    for (const param of LAB_EFFECT_SPECS[type].params) for (const value of param.kind === "number" ? [param.min!, param.max!] : (param.options ?? []).map((option) => option.value)) {
      const params = { ...PRO_EFFECT_DEFAULTS[type], time: 1.7, [param.key]: value };
      for (const [name, number] of Object.entries(labEffectUniforms(type, resolveProEffectParams(type, params), params))) expect(Number.isFinite(number), `${param.key}=${value}: ${name}`).toBe(true);
      paint(type, { [param.key]: value }, 12, 9);
    }
  });
  it("moves with the clip", () => expect(isTimeVaryingProEffect({ type, params: PRO_EFFECT_DEFAULTS[type] })).toBe(true));
});

describe("nobody in the picture", () => {
  const empty = (): LabSheet => { const { sheet } = scene(48, 36); return { ...sheet, uniforms: { ...sheet.uniforms, person: 0 } }; };
  it.each(["lab-liquid-portrait", "lab-shadow-rebellion", "lab-perspective-theft", "lab-time-slits"] as const)("%s leaves the picture as it is", (type) => {
    const { before, data } = paint(type, {}, 48, 36, empty());
    expect(data).toEqual(before);
  });
  it("still works on a chosen spot, or on everything", () => {
    for (const [type, params] of [["lab-liquid-portrait", { what: "spot" }], ["lab-perspective-theft", { what: "oval" }], ["lab-time-slits", { where: "all" }]] as const) {
      const { before, data } = paint(type, params, 48, 36, empty());
      expect(apart(data, before), type).toBeGreaterThan(0.5);
    }
  });
});

describe("what stays still", () => {
  it("Elastic Horizon keeps the person exactly, Liquid Portrait the protected spot", () => {
    const horizon = paint("lab-elastic-horizon", {}), liquid = paint("lab-liquid-portrait", {});
    const at = (x: number, y: number) => (y * 48 + x) * 4;
    for (let y = 16; y < 34; y++) expect([...horizon.data.subarray(at(24, y), at(25, y))]).toEqual([...horizon.before.subarray(at(24, y), at(25, y))]);
    for (let x = 22; x < 27; x++) expect([...liquid.data.subarray(at(x, 13), at(x + 1, 13))]).toEqual([...liquid.before.subarray(at(x, 13), at(x + 1, 13))]);
  });
  it("Wet Fresco and Chemical Bloom start as nothing painted and end finished", () => {
    const start = paint("lab-chemical-bloom", { time: 0 }), done = paint("lab-wet-fresco", { time: 60, keep: 0, wet: 0 });
    expect(start.data).toEqual(start.before);
    expect(apart(done.data, done.before)).toBeLessThan(0.6);
  });
});

describe("other moments", () => {
  it("always stay inside the clip, and depend on nothing but the time", () => {
    for (const type of ["lab-time-cathedral", "lab-time-slits", "lab-shadow-rebellion"]) for (const time of [0, 0.4, 3.9]) for (const which of [{}, { act: "backwards" }, { act: "alone" }, { which: "later", copies: 12, gap: 5 }, { moments: 13, gap: 2 }]) {
      const times = labMoments(type, which, time, 4);
      expect(times.length).toBeGreaterThan(0);
      expect(times.length).toBeLessThan(LAB_MAX_CELLS);
      for (const at of times) { expect(at).toBeGreaterThanOrEqual(0); expect(at).toBeLessThan(4); }
      expect(labMoments(type, which, time, 4)).toEqual(times);
    }
    expect(insideClip(-1, 4)).toBeCloseTo(1);
    expect(insideClip(5, 4)).toBeCloseTo(3, 1);
    expect(insideClip(2, 0)).toBe(0);
  });
  it("send the clip through the export renderer in the preview", () => {
    const effect = { id: "a", type: "lab-time-slits", enabled: true, params: { amount: 100 } };
    expect(clipHasTemporalEffects({ effects: [effect] })).toBe(true);
    expect(clipHasLabMoments({ effects: [{ ...effect, params: { amount: 0 } }] })).toBe(false);
    expect(clipHasLabMoments({ effects: [{ ...effect, params: { amount: 0 } }], keyframes: [{ property: "fx:a:amount" }] })).toBe(true);
    expect(clipHasLabMoments({ effects: [{ ...effect, enabled: false }] })).toBe(false);
  });
});

describe("the person", () => {
  it("is only looked for when the settings need one", () => {
    const effect = (type: string, params: Record<string, unknown> = {}): Effect => ({ id: "e", type, enabled: true, params: { amount: 100, ...params } });
    expect(needsLabSheet(effect("lab-perspective-theft", { what: "person" }))).toBe(true);
    expect(needsLabSheet(effect("lab-perspective-theft", { what: "box" }))).toBe(false);
    expect(needsLabSheet(effect("lab-time-slits", { where: "all" }))).toBe(true);
    expect(needsLabSheet(effect("lab-shadow-rebellion", { amount: 0 }))).toBe(false);
    expect(needsLabSheet(effect("hyper-melt"))).toBe(false);
    expect(labNeedsPerson("lab-time-slits", { where: "all" })).toBe(false);
    expect(canScopeEffect("lab-wet-fresco")).toBe(true);
    expect(canScopeEffect("lab-elastic-horizon")).toBe(false);
  });
  it("loses its holes and specks, and keeps the space beside a raised hand", () => {
    const mask = { width: 60, height: 60, data: new Uint8ClampedArray(14400) }, set = (x0: number, y0: number, x1: number, y1: number, value: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) mask.data[(y * 60 + x) * 4 + 3] = value; };
    const at = (x: number, y: number) => mask.data[(y * 60 + x) * 4 + 3];
    set(10, 10, 50, 55, 255); set(20, 20, 26, 26, 0); set(30, 10, 46, 48, 0); set(2, 2, 6, 6, 255);
    cleanMask(mask);
    expect([at(23, 23), at(38, 35), at(4, 4), at(15, 50), at(55, 30)]).toEqual([255, 0, 0, 255, 0]);
  });
  it("loses a hole that opens to the outside at the side", () => {
    const mask = { width: 100, height: 100, data: new Uint8ClampedArray(40000) }, set = (x0: number, y0: number, x1: number, y1: number, value: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) mask.data[(y * 100 + x) * 4 + 3] = value; };
    set(20, 20, 80, 95, 255); set(40, 50, 60, 65, 0); set(60, 53, 80, 60, 0);
    cleanMask(mask);
    expect([mask.data[(58 * 100 + 50) * 4 + 3], mask.data[(58 * 100 + 90) * 4 + 3], mask.data[(10 * 100 + 50) * 4 + 3]]).toEqual([255, 0, 0]);
  });
  it("is boxed without its specks", () => {
    const mask = { width: 40, height: 40, data: new Uint8ClampedArray(6400) };
    expect(personBox(mask)).toBeNull();
    for (let y = 10; y < 40; y++) for (let x = 15; x < 25; x++) mask.data[(y * 40 + x) * 4 + 3] = 255;
    mask.data[3] = 255;
    expect(personBox(mask)).toEqual({ l: 0.375, t: 0.25, r: 0.625, b: 1 });
  });
});

describe("the sound", () => {
  it("is kept as text and comes back the same", () => {
    const text = writeSoundPeaks([{ time: 2, level: 0.5 }, { time: 0.5, level: 1 }]);
    expect(text).toBe("0.5:1;2:0.5");
    expect(readSoundPeaks(text)).toEqual([{ time: 0.5, level: 1 }, { time: 2, level: 0.5 }]);
    expect(readSoundPeaks("nonsense;:;3")).toEqual([]);
    expect(readSoundPeaks(undefined)).toEqual([]);
  });
  it("makes a ring only once it was heard, and keeps it", () => {
    const rings = (time: number) => {
      const params = { ...PRO_EFFECT_DEFAULTS["lab-sound-fossils"], peaks: "1:1;2:0.6;2.5:0.05", time }, u = labEffectUniforms("lab-sound-fossils", resolveProEffectParams("lab-sound-fossils", params), params);
      return Array.from({ length: 16 }, (_, i) => u[`g${i}`]).filter((size) => size > 0).length;
    };
    expect([rings(0.9), rings(1.1), rings(2.2), rings(9)]).toEqual([0, 1, 2, 2]);
  });
});
