/** Words with their own times, as the speech model gives them, gathered into phrases for captions. */
export interface SpeechWord {
  text: string;
  /** Seconds in the sound that was sent. */
  start: number;
  end: number;
}

export interface SpeechPhrase {
  text: string;
  timestamp: [number | null, number | null];
  /** Missing when only the time of the whole phrase is known. */
  words?: SpeechWord[];
}

type RawChunk = { text: string; timestamp: [number | null, number | null] };

const ENDS_SENTENCE = /[.!?…。！？]["')\]”’]*$/, NO_SPACES = /[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f]/;
const LONGEST = 6, PAUSE = 0.7, SHORTEST = 0.02;

/** A phrase ends with its sentence, at a pause, or before it gets too long to read. */
export function wordsToPhrases(chunks: readonly RawChunk[], duration: number): SpeechPhrase[] {
  const words: SpeechWord[] = [];
  for (const chunk of chunks) {
    const text = chunk.text.trim(), last = words.at(-1);
    if (!text) continue;
    const start = Math.min(duration, Math.max(last?.start ?? 0, chunk.timestamp[0] ?? last?.end ?? 0));
    const end = Math.min(duration, Math.max(start + SHORTEST, chunk.timestamp[1] ?? start + 0.3));
    // Punctuation on its own belongs to the word before it.
    if (last && !/[\p{L}\p{N}]/u.test(text)) last.text += text;
    else words.push({ text, start, end });
  }
  const phrases: SpeechPhrase[] = [];
  let open: SpeechWord[] = [];
  words.forEach((word, i) => {
    open.push(word);
    const next = words[i + 1];
    if (next && !ENDS_SENTENCE.test(word.text) && next.start - word.end < PAUSE && next.end - open[0].start < LONGEST) return;
    phrases.push({ text: open.map((one) => one.text).join(NO_SPACES.test(open[0].text) ? "" : " "), timestamp: [open[0].start, word.end], words: open });
    open = [];
  });
  return phrases;
}

/**
 * The speech model leaves "um" and "uh" out unless the text it thinks came before has them too.
 * One line per language, because the text also tells it which language to write.
 */
const HESITATIONS: Record<string, string> = {
  en: " Um, so, uh, I was, um, thinking. Uh, yeah. Umm, you know, uh, like, um, okay.",
  fr: " Euh, donc, euh, je pensais, hum. Euh, oui. Ben, euh, voilà, euh, d'accord.",
  de: " Ähm, also, äh, ich habe, ähm, überlegt. Äh, ja. Ähm, genau, äh, okay.",
  es: " Eh, bueno, em, estaba, eh, pensando. Este, sí. Em, pues, eh, vale.",
  it: " Ehm, allora, eh, stavo, ehm, pensando. Eh, sì. Ehm, cioè, eh, va bene.",
  pt: " Hum, então, é, eu estava, hum, pensando. É, sim. Hum, tipo, é, tudo bem.",
  tr: " Iıı, şey, eee, ben, ııı, düşünüyordum. Eee, evet. Şey, ııı, tamam.",
  pl: " Yyy, więc, eee, ja, yyy, myślałem. Eee, tak. Yyy, no, eee, dobrze.",
  ru: " Эм, ну, э-э, я, эм, думал. Э-э, да. Эм, ну, э-э, хорошо.",
};
export const hesitationPrompt = (language: string | undefined): string | undefined => HESITATIONS[language ?? "en"];
