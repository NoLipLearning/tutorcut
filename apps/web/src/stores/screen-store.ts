import { create } from "zustand";

/**
 * "simple" is the everyday screen: named tool tabs, few buttons. "full" shows every panel and tool.
 * Both screens edit the same project with the same tools; only what is in view differs.
 */
export type ScreenMode = "simple" | "full";

const STORAGE_KEY = "tutorcut-screen";

function readMode(): ScreenMode {
  // The older browser and desktop tests drive the full screen; the simple screen's tests ask for it by name.
  const standard: ScreenMode = import.meta.env.VITE_OPENREEL_E2E === "1" ? "full" : "simple";
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === "full" || saved === "simple" ? saved : standard;
  } catch {
    return standard;
  }
}

function show(mode: ScreenMode): void {
  if (typeof document !== "undefined") document.documentElement.dataset.screen = mode;
}

export const useScreenStore = create<{ mode: ScreenMode; setMode: (mode: ScreenMode) => void }>((set) => ({
  mode: readMode(),
  setMode: (mode) => {
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Private windows can refuse storage: the choice then lasts until the page closes.
    }
    show(mode);
    set({ mode });
  },
}));

show(useScreenStore.getState().mode);

export const useSimpleScreen = (): boolean => useScreenStore((state) => state.mode === "simple");
