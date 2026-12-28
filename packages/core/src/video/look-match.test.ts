import { describe, expect, it } from "vitest";
import { applyProEffect, PRO_EFFECT_DEFAULTS } from "./pro-effects";
import { lookCurve, lookFromText, lookToText, MATCH_LOOKS, readLook, type LookPicture } from "./look-match";

/** A soft slope from dark to light, tinted, with a little grain. */
const picture = (low: number, high: number, tint: readonly number[] = [1, 1, 1], grain = 2): LookPicture => {
  const width = 160, height = 90, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const v = low + ((high - low) * x) / (width - 1) + (((x * 7 + y * 13) % 5) - 2) * grain;
    data.set([v * tint[0], v * tint[1], v * tint[2], 255], (y * width + x) * 4);
  }
  return { data, width, height };
};
const middle = ({ data }: LookPicture) => { let sum = 0; for (let i = 0; i < data.length; i += 4) sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; return sum / (data.length / 4); };
const matched = (clip: LookPicture, params: Record<string, unknown>, measured = true) => {
  const data = new Uint8ClampedArray(clip.data);
  applyProEffect("look-match", { ...PRO_EFFECT_DEFAULTS["look-match"], ...(measured ? { clipLook: lookToText(readLook([clip])!) } : {}), ...params }, data, clip.width, clip.height);
  return { ...clip, data };
};

describe("Match a Look", () => {
  it("keeps a look's numbers through saving", () => {
    for (const { look } of Object.values(MATCH_LOOKS)) {
      const back = lookFromText(lookToText(look))!;
      back.tone.forEach((v, i) => expect(v).toBeCloseTo(look.tone[i], 2));
      expect(back.ramp[5][1]).toBeCloseTo(look.ramp[5][1], 2);
    }
    for (const bad of [undefined, 7, "", "zz", "00"]) expect(lookFromText(bad)).toBeNull();
  });

  it("brings a dark and a pale clip to about the same light", () => {
    const dark = middle(matched(picture(8, 70), { look: "memory" })), pale = middle(matched(picture(150, 250), { look: "memory" }));
    expect(Math.abs(dark - pale)).toBeLessThan(30);
    expect(dark).toBeGreaterThan(80);
  });

  it("never stretches a noisy clip as far as a clean one", () => {
    const steepest = (curve: number[]) => Math.max(...curve.slice(1).map((v, i) => (v - curve[i]) / (((i + 1) ** 2 - i ** 2) / 256)));
    const goal = MATCH_LOOKS.furnace.look, clean = readLook([picture(20, 80, [1, 1, 1], 0)])!, noisy = readLook([picture(20, 80, [1, 1, 1], 9)])!;
    expect(steepest(lookCurve(noisy, goal, 1))).toBeLessThan(steepest(lookCurve(clean, goal, 1)) * 0.8);
  });

  it("learns the colors of a picture and gives them to a gray clip", () => {
    const lookNumbers = lookToText(readLook([picture(10, 240, [1, 0.4, 0.2])])!), out = matched(picture(10, 240), { look: "own", lookNumbers });
    let red = 0, blue = 0;
    for (let i = 0; i < out.data.length; i += 4) { red += out.data[i]; blue += out.data[i + 2]; }
    expect(red).toBeGreaterThan(blue * 1.4);
  });

  it("works before the clip was measured, and on black and white pages", () => {
    for (const clip of [picture(0, 0, [1, 1, 1], 0), picture(255, 255, [1, 1, 1], 0)]) for (const measured of [true, false]) expect([...matched(clip, {}, measured).data.slice(0, 4)].every(Number.isFinite)).toBe(true);
    expect(readLook([{ data: new Uint8ClampedArray(64), width: 4, height: 4 }])).toBeNull();
  });
});
