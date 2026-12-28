import { describe, expect, it } from "vitest";
import { wordsToPhrases } from "./speech-phrases";

const word = (text: string, start: number | null, end: number | null) => ({ text, timestamp: [start, end] as [number | null, number | null] });

describe("wordsToPhrases", () => {
  it("ends a phrase with the sentence, at a pause and before it gets too long, and keeps every word's own time", () => {
    const phrases = wordsToPhrases([word(" Hello", 0.2, 0.5), word(" there.", 0.5, 0.9), word(" Um,", 1, 1.3), word(" now", 2.4, 2.6), word(" this", 2.6, 2.8)], 10);
    expect(phrases.map((one) => [one.text, ...one.timestamp])).toEqual([["Hello there.", 0.2, 0.9], ["Um,", 1, 1.3], ["now this", 2.4, 2.8]]);
    expect(phrases[0].words).toEqual([{ text: "Hello", start: 0.2, end: 0.5 }, { text: "there.", start: 0.5, end: 0.9 }]);
    const long = wordsToPhrases(Array.from({ length: 30 }, (_, i) => word(` w${i}`, i * 0.5, i * 0.5 + 0.4)), 20);
    expect(long.every((one) => one.timestamp[1]! - one.timestamp[0]! <= 6)).toBe(true);
    expect(long.flatMap((one) => one.words!)).toHaveLength(30);
  });
  it("never goes back in time or past the end, and survives missing times", () => {
    const [phrase] = wordsToPhrases([word("a", 1, 1.4), word("b", 0.5, 0.6), word("c", null, null), word("d", 1.9, 99)], 2);
    let at = 0;
    for (const one of phrase.words!) { expect(one.start).toBeGreaterThanOrEqual(at); expect(one.end).toBeLessThanOrEqual(2); at = one.start; }
  });
  it("puts lone punctuation on the word before it and joins languages without spaces", () => {
    expect(wordsToPhrases([word("Yes", 0, 0.3), word("!", 0.3, 0.3)], 5)[0]).toMatchObject({ text: "Yes!", words: [{ text: "Yes!" }] });
    expect(wordsToPhrases([word("今日", 0, 0.3), word("は", 0.3, 0.5)], 5)[0].text).toBe("今日は");
  });
});
