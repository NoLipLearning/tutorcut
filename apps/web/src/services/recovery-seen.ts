/**
 * When to say "We saved your work". Only when there is something the user has not had the chance to keep: a save newer
 * than the last orderly close. A crash never gets to write that mark, so its save is always newer.
 */
import type { AutoSaveManager } from "./auto-save";

const KEY = "tutorcut-last-orderly-save";

const read = (): number => {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
};

export function markSavesSeen(timestamp: number): void {
  try {
    if (timestamp > read()) localStorage.setItem(KEY, String(timestamp));
  } catch {
    // Without storage the offer simply comes up again.
  }
}

/** True after a crash, a kill or a power cut, and when the editor itself was reloaded and is now empty. */
export function shouldOfferRecovery(newestSave: number, address: { hash: string; search: string } = window.location): boolean {
  return newestSave > read() || address.hash.startsWith("#/editor") || new URLSearchParams(address.search).get("recovery") === "1";
}

/** Remember an orderly close: the window goes away and everything is already saved. */
export function trackOrderlyClose(manager: AutoSaveManager, everythingSaved: () => boolean): () => void {
  let newest = 0;
  const saved = (event?: unknown): void => {
    newest = Math.max(newest, (event as { timestamp?: number } | undefined)?.timestamp ?? 0);
  };
  const close = (): void => {
    if (newest && everythingSaved()) markSavesSeen(newest);
  };
  manager.on("saved", saved);
  window.addEventListener("pagehide", close);
  return () => {
    manager.off("saved", saved);
    window.removeEventListener("pagehide", close);
  };
}
