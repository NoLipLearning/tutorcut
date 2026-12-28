import { DEFAULT_WHISPER_MODEL, isWhisperModelKey, type WhisperModelKey } from "../workers/whisper-models";

/** The speech model and the language spoken, chosen once and used for captions, transcripts and filler words alike. */
export interface SpeechSettings { model: WhisperModelKey; language: string }

const KEY = "tutorcut-speech";

export function getSpeechSettings(): SpeechSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Record<keyof SpeechSettings, unknown>>;
    return { model: isWhisperModelKey(saved.model) ? saved.model : DEFAULT_WHISPER_MODEL, language: typeof saved.language === "string" && /^[a-z]{2}$/.test(saved.language) ? saved.language : "en" };
  } catch {
    return { model: DEFAULT_WHISPER_MODEL, language: "en" };
  }
}

export function saveSpeechSettings(patch: Partial<SpeechSettings>): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...getSpeechSettings(), ...patch })); } catch { /* the choice lasts for this session only */ }
}
