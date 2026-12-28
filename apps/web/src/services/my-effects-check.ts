import { MotionShaderRenderer } from "@openreel/core/motion/motion-shader-renderer";
import { defaultMotionShaderParams, type MotionShaderDef } from "@openreel/core/motion/shaders/index";

const WIDTH = 160, HEIGHT = 90;

function testPicture(): OffscreenCanvas {
  const canvas = new OffscreenCanvas(WIDTH, HEIGHT), ctx = canvas.getContext("2d")!, sky = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  sky.addColorStop(0, "#1c2f5e"); sky.addColorStop(0.5, "#c9793f"); sky.addColorStop(1, "#f2e6c8");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = "#101010"; ctx.fillRect(56, 28, 30, 62);
  ctx.fillStyle = "#e8b48c"; ctx.beginPath(); ctx.arc(71, 24, 15, 0, 7); ctx.fill();
  return canvas;
}

const pixels = (source: OffscreenCanvas | HTMLCanvasElement): Uint8ClampedArray => {
  const ctx = new OffscreenCanvas(WIDTH, HEIGHT).getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);
  return ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
};

/** Compiles the effect and draws it once on a small picture. Returns what is wrong, or null. */
export function checkImportedEffect(def: MotionShaderDef): string | null {
  if (!MotionShaderRenderer.isSupported()) return "This computer cannot run effects like this one (no WebGL2).";
  const renderer = new MotionShaderRenderer();
  try {
    const compiled = renderer.validateFragmentSource(def.glsl);
    if (!compiled.ok) return `The code does not compile: ${compiled.error.split("\0").join("").trim()}`;
    const picture = testPicture(), drawn = renderer.render(def, { width: WIDTH, height: HEIGHT, time: 1.3, params: defaultMotionShaderParams(def), inputCanvas: picture, strict: true });
    if (!drawn) return "The effect could not be drawn.";
    const before = pixels(picture), after = pixels(drawn);
    return before.every((value, i) => Math.abs(value - after[i]) < 3) ? "The effect does not change the picture with its starting settings." : null;
  } finally {
    renderer.dispose();
  }
}
