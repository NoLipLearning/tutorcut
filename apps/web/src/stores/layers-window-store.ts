import { create } from "zustand";

/** Which clip is open in the layers window, if any. */
export const useLayersWindowStore = create<{ clipId: string | null; open: (clipId: string) => void; close: () => void }>((set) => ({
  clipId: null,
  open: (clipId) => set({ clipId }),
  close: () => set({ clipId: null }),
}));
