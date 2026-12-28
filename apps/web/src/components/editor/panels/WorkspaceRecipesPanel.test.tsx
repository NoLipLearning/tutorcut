import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceRecipesPanel } from "./WorkspaceRecipesPanel";
import { useProjectStore } from "../../../stores/project-store";
import { useCutReviewStore } from "../../../stores/cut-review-store";
import { useUIStore } from "../../../stores/ui-store";
import { AssetsPanel } from "../AssetsPanel";
import { useEditorWorkspaceStore } from "../../../stores/editor-workspace-store";

const review = vi.hoisted(() => ({ startSilenceReview: vi.fn(), countPauses: vi.fn() }));
vi.mock("../../../services/cut-review", () => review);
beforeEach(() => {
  vi.clearAllMocks();
  useCutReviewStore.setState({ review: null, listening: null, ended: null });
  useProjectStore.getState().createNewProject("Recipe progress QA");
  const project = useProjectStore.getState().project;
  const track = project.timeline.tracks.find(
    (candidate) => candidate.role === "dialogue",
  )!;
  const clip = {
    id: "voice",
    trackId: track.id,
    mediaId: "audio",
    startTime: 0,
    duration: 4,
    inPoint: 0,
    outPoint: 4,
    volume: 1,
    effects: [],
    audioEffects: [],
    keyframes: [],
    transform: {
      position: { x: 0, y: 0 },
      scale: { x: 1, y: 1 },
      rotation: 0,
      anchor: { x: 0.5, y: 0.5 },
      opacity: 1,
    },
  };
  useProjectStore.setState({
    project: {
      ...project,
      mediaLibrary: {
        items: [
          {
            id: "audio",
            name: "Dialogue.wav",
            type: "audio",
            fileHandle: null,
            blob: new Blob(),
            thumbnailUrl: null,
            waveformData: null,
            metadata: {
              duration: 4,
              width: 0,
              height: 0,
              frameRate: 0,
              sampleRate: 48000,
              channels: 1,
              codec: "pcm",
              fileSize: 0,
            },
          },
        ],
      },
      timeline: {
        ...project.timeline,
        tracks: project.timeline.tracks.map((candidate) =>
          candidate.id === track.id
            ? { ...candidate, clips: [clip] }
            : candidate,
        ),
      },
    },
  });
  useUIStore
    .getState()
    .select({ type: "clip", id: clip.id, trackId: track.id });
});
afterEach(() => {
  cleanup();
  useEditorWorkspaceStore.getState().setSection("media");
});
describe("recipe progress cards", () => {
  it("shows how many silences the recipe would cut in the target clip", async () => {
    review.countPauses.mockResolvedValue(3);
    render(<WorkspaceRecipesPanel />);
    expect(await screen.findByTestId("silence-preview")).toHaveTextContent("3 silences found");
    expect(review.countPauses).toHaveBeenCalledWith("voice");
  });

  it("shows nothing when the clip cannot be scanned", async () => {
    review.countPauses.mockResolvedValue(null);
    render(<WorkspaceRecipesPanel />);
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    expect(screen.queryByTestId("silence-preview")).not.toBeInTheDocument();
  });

  const listening = (share: number) => act(() => useCutReviewStore.getState().listen({ clipId: "voice", share, stop: () => undefined }));

  it("clears a previous project's activity after switching projects", async () => {
    useEditorWorkspaceStore.getState().setSection("recipes");
    render(<AssetsPanel />);
    const card = (await screen.findByRole("heading", { name: "Remove silences" })).closest("article")!;
    fireEvent.click(within(card).getByRole("button", { name: "Run" }));
    listening(0.2);
    expect(screen.getByRole("progressbar", { name: "Remove silences progress" })).toBeInTheDocument();
    act(() => useProjectStore.setState((state) => ({ project: { ...state.project, id: "another-project", name: "Another project" } })));
    expect(screen.queryByRole("progressbar", { name: "Remove silences progress" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Run" })).toHaveLength(4);
  });

  it("shows how far the listening is on the card, leaves the cutting to the review, and says when it is done", () => {
    render(<WorkspaceRecipesPanel />);
    const card = screen.getByRole("heading", { name: "Remove silences" }).closest("article")!;
    fireEvent.click(within(card).getByRole("button", { name: "Run" }));
    const viewport = card.closest<HTMLDivElement>("[data-radix-scroll-area-viewport]")!;
    viewport.scrollTop = 240;
    fireEvent.click(screen.getByRole("button", { name: "Find silences" }));
    expect(review.startSilenceReview).toHaveBeenCalledWith("voice");
    listening(0.43);
    expect(viewport.scrollTop).toBe(0);
    expect(screen.getByRole("status")).toHaveTextContent("Step 2 of 4");
    expect(screen.getByRole("progressbar", { name: "Remove silences progress" })).toHaveAttribute("aria-valuenow", "43");
    act(() => useCutReviewStore.getState().open({ kind: "silences", clipId: "voice", cuts: [{ id: "a", start: 1, end: 2, on: true }], leaveTrackIds: [], layout: "" }));
    expect(within(card).getByText("The cuts are red on the timeline. Hear them, then cut.")).toBeInTheDocument();
    act(() => useCutReviewStore.getState().close("cut"));
    expect(within(card).getByRole("button", { name: "Done" })).toBeInTheDocument();
  });
});
