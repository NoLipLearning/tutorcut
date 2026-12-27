import { useState, useEffect, useCallback } from "react";
import { autoSaveManager, type AutoSaveMetadata } from "../services/auto-save";
import { backupCopies, backupsBeyond } from "../services/backup-copies";
import { markSavesSeen, shouldOfferRecovery, trackOrderlyClose } from "../services/recovery-seen";
import { translateNow } from "@openreel/i18n/translate";
import { toast } from "../stores/notification-store";
import { useProjectStore } from "../stores/project-store";

interface RecoveryState {
  isChecking: boolean;
  availableSaves: AutoSaveMetadata[];
  showDialog: boolean;
}

const NOTHING: RecoveryState = { isChecking: false, availableSaves: [], showDialog: false };

export function useProjectRecovery() {
  const [state, setState] = useState<RecoveryState>({ ...NOTHING, isChecking: true });
  const recoverFromAutoSave = useProjectStore((s) => s.recoverFromAutoSave);

  useEffect(() => {
    const check = async () => {
      try {
        await autoSaveManager.initialize();
        const own = await autoSaveManager.checkForRecovery();
        const saves = [...own, ...(await backupsBeyond(own))].sort((a, b) => b.timestamp - a.timestamp);
        // Nothing of its own but copies in the folder: the app's storage was lost, or this is a new computer.
        const storageLost = own.length === 0;
        setState(saves.length ? { isChecking: false, availableSaves: saves, showDialog: storageLost || shouldOfferRecovery(saves[0].timestamp) } : NOTHING);
      } catch (error) {
        console.warn("[Recovery] Failed to check for saves:", error);
        setState(NOTHING);
      }
    };
    void check();
  }, []);

  useEffect(() => {
    const stopBackups = backupCopies.start(autoSaveManager);
    const stopWarning = backupCopies.onProblem((problem) => {
      if (problem) toast.warning(translateNow("The second copy could not be written"), translateNow("Your project itself is saved. Check the backup folder in Settings."));
    });
    const stopTracking = trackOrderlyClose(autoSaveManager, () => {
      const store = useProjectStore.getState();
      return !store.hasOpenProject || !autoSaveManager.hasUnsavedChanges(store.getFullProject());
    });
    return () => {
      stopBackups();
      stopWarning();
      stopTracking();
    };
  }, []);

  /** Open a save. If it turns out to be damaged, go back through the other saves of the same project, newest first. */
  const recover = useCallback(
    async (saveId: string) => {
      const chosen = state.availableSaves.find((save) => save.id === saveId);
      const older = state.availableSaves.filter((save) => chosen && save.id !== saveId && save.projectId === chosen.projectId && save.timestamp <= chosen.timestamp);
      for (const id of [saveId, ...older.map((save) => save.id)]) {
        if (await recoverFromAutoSave(id)) {
          setState((prev) => ({ ...prev, showDialog: false }));
          return true;
        }
      }
      return false;
    },
    [recoverFromAutoSave, state.availableSaves],
  );

  // Closing the offer is an answer. The saves stay, and the project stays in the recent list.
  const dismiss = useCallback(() => {
    if (state.availableSaves[0]) markSavesSeen(state.availableSaves[0].timestamp);
    setState((prev) => ({ ...prev, showDialog: false }));
  }, [state.availableSaves]);

  return { ...state, recover, dismiss };
}
