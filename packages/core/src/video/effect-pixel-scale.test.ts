import "./pro-effects";
import { describe, expect, it } from "vitest";
import { framePixelScale, pixelParamsOf, scaleEffectPixels } from "./effect-pixel-scale";

const effect = (type: string, params: Record<string, unknown>) => ({ id: "e", type, enabled: true, params });

describe("effect pixel scale", () => {
  it("measures a frame against the project frame it is fitted into", () => {
    expect(framePixelScale(1920, 1080, 1920, 1080)).toBe(1);
    expect(framePixelScale(640, 360, 1920, 1080)).toBeCloseTo(1 / 3);
    expect(framePixelScale(3840, 2160, 1920, 1080)).toBe(2);
    // Upright footage in a wide project is limited by its height.
    expect(framePixelScale(540, 960, 1920, 1080)).toBeCloseTo(960 / 1080);
    expect(framePixelScale(0, 0, 1920, 1080)).toBe(1);
  });

  it("leaves footage that matches the project untouched", () => {
    const effects = [effect("blur", { radius: 12 })];
    expect(scaleEffectPixels(effects, framePixelScale(1920, 1079, 1920, 1080))).toBe(effects);
  });

  it("scales only settings given in pixels", () => {
    const [shadow, brightness, mosaic] = scaleEffectPixels(
      [
        effect("shadow", { offsetX: 6, offsetY: -9, blur: 12, opacity: 0.5 }),
        effect("brightness", { value: 30 }),
        effect("mosaic", { size: 12 }),
      ],
      1 / 3,
    );
    expect(shadow.params).toEqual({ offsetX: 2, offsetY: -3, blur: 4, opacity: 0.5 });
    expect(brightness.params).toEqual({ value: 30 });
    expect(mosaic.params).toEqual({ size: 4 });
  });

  it("knows the pixel settings of the pro effects from their specs", () => {
    expect(pixelParamsOf("vhs-glitch")).toEqual(["rgbSplit", "jitter"]);
    expect(pixelParamsOf("gaussian-blur")).toEqual(["blurX", "blurY"]);
    expect(pixelParamsOf("not-an-effect")).toEqual([]);
  });

  it("also converts the pixel settings an effect leaves at their usual value", () => {
    const [outline] = scaleEffectPixels([{ type: "hyper-outline", params: { width: 10 } }], 0.5);
    expect(outline.params).toMatchObject({ width: 5, glow: 27.5, lineLength: 32.5, travel: 190 });
  });
});
