import { create } from "zustand";
import { useUIStore } from "./ui-store";

/** Which clip the "Track something" panel is open for. It takes the place of that clip's properties. */
export const useTrackPanelStore = create<{ clipId: string | null; open: (clipId: string) => void; close: () => void }>((set) => ({
  clipId: null,
  open: (clipId) => {
    useUIStore.getState().select({ type: "clip", id: clipId });
    set({ clipId });
  },
  close: () => set({ clipId: null }),
}));
