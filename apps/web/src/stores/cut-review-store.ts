import { create } from "zustand";
import type { PauseSettings, SoundLevels } from "@openreel/core/audio/speech-pauses";

/** One proposed cut, in seconds on the timeline. */
export interface ReviewCut {
  id: string;
  start: number;
  end: number;
  /** False: looked at and kept. */
  on: boolean;
  /** The words in it, for filler words. */
  text?: string;
}

export type CutReviewKind = "silences" | "fillers" | "pauses";

export interface CutReview {
  kind: CutReviewKind;
  /** The clip the silences were heard in. */
  clipId?: string;
  cuts: ReviewCut[];
  /** Tracks that keep playing without cuts, such as music. */
  leaveTrackIds: string[];
  /** How the clips lay when the cuts were found; any other layout ends the review. */
  layout: string;
  /** What silences are found with; changing it finds them again. */
  tuning?: { levels: SoundLevels; settings: PauseSettings };
}

interface CutReviewState {
  review: CutReview | null;
  /** A clip that is being listened to, before its cuts are known. */
  listening: { clipId: string; task?: "silences" | "fillers"; share: number; message?: string; stop: () => void } | null;
  /** How the last review ended. */
  ended: "cut" | "closed" | null;
  focusId: string | null;
  /** Playback jumps over the cuts that are on. */
  skip: boolean;
  /** Playback stops here: the end of the cut being listened to. */
  stopAt: number | null;
  open: (review: CutReview) => void;
  close: (ended?: "cut" | "closed") => void;
  listen: (listening: CutReviewState["listening"]) => void;
  setCuts: (cuts: ReviewCut[], settings?: PauseSettings) => void;
  change: (id: string, patch: Partial<Pick<ReviewCut, "start" | "end" | "on">>) => void;
  toggleTrack: (trackId: string) => void;
  focus: (id: string | null) => void;
  setSkip: (skip: boolean) => void;
  setStopAt: (time: number | null) => void;
}

const CLOSED = { review: null, listening: null, focusId: null, stopAt: null };
const MIN = 0.04;

/** Proposed cuts waiting for a yes. Nothing in the project changes until they are cut. */
export const useCutReviewStore = create<CutReviewState>((set, get) => ({
  ...CLOSED,
  ended: null,
  skip: true,
  open: (review) => set({ ...CLOSED, review, skip: true, ended: null }),
  close: (ended = "closed") => {
    get().listening?.stop();
    set({ ...CLOSED, ended });
  },
  listen: (listening) => set(listening ? { review: null, listening, ended: null } : { listening }),
  setCuts: (cuts, settings) => set((state) => (state.review ? { review: { ...state.review, cuts, ...(settings && state.review.tuning ? { tuning: { ...state.review.tuning, settings } } : {}) }, focusId: cuts.some((cut) => cut.id === state.focusId) ? state.focusId : null } : state)),
  change: (id, patch) =>
    set((state) => {
      if (!state.review) return state;
      const cuts = state.review.cuts, index = cuts.findIndex((cut) => cut.id === id);
      if (index < 0) return state;
      const next = { ...cuts[index], ...patch };
      // Cuts never overlap or turn inside out, however far an edge is dragged.
      const low = cuts[index - 1]?.end ?? 0, high = cuts[index + 1]?.start ?? Infinity;
      if (patch.start !== undefined) next.start = Math.min(Math.max(patch.start, low), next.end - MIN);
      if (patch.end !== undefined) next.end = Math.max(Math.min(patch.end, high), next.start + MIN);
      return { review: { ...state.review, cuts: cuts.map((cut, i) => (i === index ? next : cut)) } };
    }),
  toggleTrack: (trackId) =>
    set((state) => {
      if (!state.review) return state;
      const leave = state.review.leaveTrackIds;
      return { review: { ...state.review, leaveTrackIds: leave.includes(trackId) ? leave.filter((id) => id !== trackId) : [...leave, trackId] } };
    }),
  focus: (focusId) => set({ focusId }),
  setSkip: (skip) => set({ skip }),
  setStopAt: (stopAt) => set({ stopAt }),
}));
