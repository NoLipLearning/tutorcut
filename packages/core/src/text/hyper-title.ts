import { DEFAULT_TEXT_STYLE, type TextAnimation, type TextClip } from "./types";

export type HyperWordLook = "type-streak" | "word-swarm" | "blink-card" | "glow-type";

/** The word looks: size, style and movement for a title of any length on a picture of any shape. */
export function hyperTitle(look: HyperWordLook, text: string, { width, height, duration, seed }: { width: number; height: number; duration: number; seed: number }): Pick<TextClip, "text" | "style" | "animation"> {
  // About 14 letters a line, and the longest line fills most of the picture.
  const rows = text.split(/\s+/).reduce<string[]>((out, word) => { const last = out[out.length - 1]; if (last && last.length + word.length < 14) out[out.length - 1] = `${last} ${word}`; else out.push(word); return out; }, []);
  const longest = Math.max(...rows.map((row) => row.length)), glow = look === "glow-type", card = look === "blink-card";
  const fontSize = Math.round(Math.min(height * (glow ? 0.075 : 0.16), (width * 0.86) / (Math.max(4, longest) * (glow || card ? 0.85 : 0.62))));
  const animation: TextAnimation = look === "word-swarm" ? { preset: "word-swarm", params: { copies: 10, stepSeconds: 4 / 30, seed }, unit: "line", stagger: 0, inDuration: 0, outDuration: 0 }
    : card ? { preset: "blink-card", params: { stepSeconds: 2 / 30, seed }, unit: "line", stagger: 0, inDuration: 0, outDuration: 0 }
    : glow ? { preset: "typewriter", params: {}, unit: "character", stagger: 0.03, inDuration: Math.min(duration * 0.6, 0.05 * text.length), outDuration: 0 }
    : { preset: "type-streak", params: { copies: 24, slideDistance: 340, seed }, unit: "word", stagger: Math.min(0.12, (duration * 0.4) / rows.length), inDuration: 0.2, outDuration: 0 };
  return {
    text: (look === "word-swarm" ? text : rows.join("\n")).toUpperCase(), animation,
    style: { ...DEFAULT_TEXT_STYLE, fontSize, fontWeight: card ? 300 : glow ? 500 : 900, strokeWidth: 0, letterSpacing: glow || card ? fontSize * 0.18 : 0, lineHeight: 1.05,
      ...(glow ? { shadowColor: "#7fd4ff", shadowBlur: fontSize * 0.45, shadowOffsetX: 0, shadowOffsetY: 0 } : {}) },
  };
}
