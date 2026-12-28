import type { HyperLook, HyperMoment } from "./hyper-auto-edit";

const unit = (n: number) => Math.max(0, Math.min(1, n));

/** Bake ordinary parameters once per piece. No extra random draws, frame history or analysis at playback. */
export function adaptHyperLook(look: HyperLook, moment: HyperMoment): HyperLook {
  const m = moment.profile;
  if (!m) return look;
  const p = { ...look.params };
  const busy = unit(m.detail / 0.18), fast = unit(m.motion / 0.1);
  const color = unit(m.chroma / 0.32);
  const protect = moment.person && !p.onlyOn ? 1 : 0;
  const scale = (key: string, factor: number) => {
    if (typeof p[key] === "number") p[key] = Math.round(p[key] * factor);
  };
  switch (look.type) {
    case "hyper-burn":
    case "hyper-one-color": {
      // Fit the middle of the tonal range, retaining some of the original lighting.
      const burn = look.type === "hyper-burn", pivot = burn ? 0.42 : 0.45;
      // A night sky keeps its black: below 20 the darkest parts would turn milky.
      p.middle = Math.round(100 * Math.max(0.2, pivot + 0.78 * (moment.brightness - pivot)));
      // Limit gain on already contrasty footage. Leave some of the original color and drawing.
      const gain = (burn ? 0.38 : 0.31) / Math.max(0.09, m.contrast);
      p.contrast = Math.round(Math.min(Number(p.contrast), Math.max(0, gain - 1) * (burn ? 20 : 50)));
      scale("amount", 1 - 0.16 * color - 0.12 * protect - 0.08 * busy);
      scale("glow", 1 - 0.65 * unit((moment.brightness + m.contrast - 0.5) / 0.45));
      break;
    }
    case "hyper-holy-glow":
      p.level = Math.round(100 * Math.min(0.92, Math.max(0.12, moment.brightness + 0.85 * m.contrast)));
      scale("rays", 1 - 0.45 * busy);
      break;
    case "hyper-pull": {
      const head = moment.person;
      if (!head?.clean || p.onlyOn === "background") return look;
      // A mask gives an approximate head, not landmarks. Keep the pull short on fast moves.
      p.centerX = Math.round(head.x * 200) / 2;
      p.centerY = Math.round(head.y * 200) / 2;
      p.focusSize = Math.round(Math.min(48, Math.max(18, 65 * Math.sqrt(head.area))));
      p.long = Math.round((55 + 0.3 * Number(p.long)) * (1 - 0.3 * fast));
      p.bulge = Math.round(90 - 20 * fast);
      break;
    }
    case "hyper-melt":
      scale("warp", 1 - 0.45 * fast - 0.2 * busy);
      scale("amount", 1 - 0.12 * color - 0.12 * protect);
      break;
    case "hyper-tv":
    case "hyper-drift":
      scale("split", 1 - 0.6 * fast - 0.25 * busy);
      scale("shift", 1 - 0.6 * fast - 0.25 * busy);
      break;
    default: return look;
  }
  return { type: look.type, params: p };
}
