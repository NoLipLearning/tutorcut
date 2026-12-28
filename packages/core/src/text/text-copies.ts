import type { TextClip } from "./types";

/**
 * The "Hyperjumper Style" word looks. They draw the same words many times (a streak that snaps sharp, a swarm) or put
 * the words on a flashing card. Everything is a pure function of the clip and the time, so the preview, the export and
 * a second export agree.
 */
export interface TextCopy {
  /** Offset in canvas widths and heights, from the words' own place. */
  readonly dx: number;
  readonly dy: number;
  readonly scaleX: number;
  readonly scaleY: number;
  /** Degrees. */
  readonly rotation: number;
  readonly opacity: number;
}
export interface TextCopyLayer {
  /** Which words this layer draws; the others keep their room. Null: all of them. */
  readonly words: ReadonlySet<number> | null;
  readonly copies: readonly TextCopy[];
  readonly smear?: boolean;
}
export interface TextCopyPlan {
  /** Fills the whole picture behind the words. */
  readonly background?: string;
  readonly layers: readonly TextCopyLayer[];
}

const STILL: TextCopy = { dx: 0, dy: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 };
export const TEXT_COPY_PRESETS = ["type-streak", "word-swarm", "blink-card"] as const;
export const DEFAULT_CARD_COLORS = ["#e11d2e", "#1447e6", "#f5c400", "#ff3d9a"];

function random(a: number, b: number, c: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1440662683)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Null when the clip has none of these looks, or when the words have arrived and simply stand there. */
export function planTextCopies(clip: Pick<TextClip, "animation" | "text">, time: number): TextCopyPlan | null {
  const animation = clip.animation;
  if (!animation) return null;
  const { params } = animation;
  const seed = params.seed ?? 1, step = Math.max(1 / 60, params.stepSeconds ?? 0.1), beat = Math.floor(Math.max(0, time) / step + 1e-4);
  const count = Math.max(1, Math.min(60, Math.round(params.copies ?? (animation.preset === "type-streak" ? 24 : 12))));

  if (animation.preset === "type-streak") {
    const words = clip.text.match(/\S+/g)?.length ?? 0, length = Math.max(1 / 60, animation.inDuration), gap = animation.unit === "line" ? 0 : animation.stagger ?? 0.15;
    if (time >= length + Math.max(0, words - 1) * gap) return null;
    const standing = new Set<number>(), layers: TextCopyLayer[] = [];
    for (let word = 0; word < words; word++) {
      const local = (time - word * gap) / length;
      if (local < 0) continue;
      if (local >= 1) { standing.add(word); continue; }
      const left = (1 - local) ** 2.2, reach = ((params.slideDistance ?? 340) / 1920) * left, side = random(seed, word, 1) < 0.5 ? -1 : 1;
      layers.push({ words: new Set([word]), smear: true, copies: Array.from({ length: count }, (_, i) => {
        const back = (i / count) ** 1.3;
        return {
          dx: side * reach * (back * 2 - 0.35), dy: (random(seed, i, 2) - 0.5) * 0.05 * left, scaleX: 1 + left * (0.35 + back * 1.1), scaleY: 1 + left * 0.12 * random(seed, i, 3),
          rotation: 0, opacity: i === 0 ? 0.35 + 0.65 * local : ((3 * (1 - back) + 0.4) / count) * (0.5 + left),
        };
      }) });
    }
    return { layers: [...(standing.size ? [{ words: standing, copies: [STILL] }] : []), ...layers] };
  }

  if (animation.preset === "word-swarm") {
    return { layers: [{ words: null, copies: Array.from({ length: count }, (_, i) => {
      // Around the middle, not over it: that is where the speaker is.
      const turn = ((i + random(seed, beat, i * 5)) / count) * Math.PI * 2, far = 0.26 + 0.24 * random(seed, beat, i * 5 + 1);
      const scale = 0.25 + 0.85 * random(seed, beat, i * 5 + 2) ** 2;
      return { dx: Math.cos(turn) * far, dy: Math.sin(turn) * far, scaleX: scale, scaleY: scale, rotation: (random(seed, beat, i * 5 + 3) - 0.5) * 50, opacity: 1 };
    }) }] };
  }

  if (animation.preset === "blink-card") {
    // Three steps of one color, one step of black.
    const colors = params.colors?.length ? params.colors : DEFAULT_CARD_COLORS;
    return beat % 4 === 3 ? { background: "#000000", layers: [] } : { background: colors[Math.floor(beat / 4 + seed - 1) % colors.length], layers: [{ words: null, copies: [STILL] }] };
  }
  return null;
}

/** One entry per character of `text`: 1 where the character belongs to one of `words`. */
export function wordVisibility(text: string, words: ReadonlySet<number>): number[] {
  let word = -1, inside = false;
  return Array.from({ length: text.length }, (_, i) => {
    const space = /\s/.test(text[i]);
    if (!space && !inside) word++;
    inside = !space;
    return !space && words.has(word) ? 1 : 0;
  });
}
