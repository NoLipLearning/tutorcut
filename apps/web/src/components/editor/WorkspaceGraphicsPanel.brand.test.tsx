import "../../test/install-local-storage-mock";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraphicsEngine, TitleEngine, type TextClip } from "@openreel/core";
import { ensureFontFamily } from "../../services/project-fonts";
import { useEngineStore } from "../../stores/engine-store";
import { useProjectStore } from "../../stores/project-store";
import { useThemeKitStore } from "../../stores/theme-kit-store";
import { useUIStore } from "../../stores/ui-store";
import { WorkspaceGraphicsPanel } from "./WorkspaceGraphicsPanel";

vi.mock("../../services/project-fonts", () => ({ ensureFontFamily: vi.fn().mockResolvedValue(undefined) }));
const state = () => useProjectStore.getState();
let titles: TextClip[];
beforeEach(async () => {
  useThemeKitStore.setState({ themes: [{ id: "test", name: "Test theme", colors: ["#34D399", "#111318", "#EEEEEE", "#8A8F98"], font: "Inter" }], currentId: "test" });
  useUIStore.getState().clearSelection();
  vi.mocked(ensureFontFamily).mockReset().mockResolvedValue(undefined);
  useEngineStore.setState({ titleEngine: new TitleEngine(), graphicsEngine: new GraphicsEngine() });
  state().createNewProject("Theme on a video");
  const tracks = state().project.timeline.tracks;
  titles = [
    state().createTextClip(tracks[0].id, 0, "First", 4, { color: "#123456", fontWeight: 800, letterSpacing: 4 })!,
    state().createTextClip(tracks[1].id, 4, "Second", 4, { color: "#abcdef", fontWeight: 400, strokeWidth: 3 })!,
    state().createTextClip(tracks[2].id, 8, "Locked", 4, { color: "#654321" })!,
  ].map(clip => structuredClone(clip));
  await state().lockTrack(tracks[2].id, true);
  state().actionHistory.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function open() {
  const view = render(<WorkspaceGraphicsPanel backgrounds={[]} onImportBackground={vi.fn()} generatingBackground={null} />);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Themes" }), { button: 0 });
  fireEvent.click(screen.getByRole("tab", { name: "Themes" }));
  await screen.findByRole("button", { name: "New theme" });
  return view;
}
function apply() { fireEvent.click(screen.getByRole("button", { name: "Use on the whole video" })); }
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

describe("themes tab without a theme", () => {
  it("says what a theme is, and makes the first one", async () => {
    useThemeKitStore.setState({ themes: [], currentId: null });
    await open();
    expect(screen.queryByRole("button", { name: "Use on the whole video" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New theme" }));
    expect(useThemeKitStore.getState().themes).toHaveLength(1);
    expect(screen.getByRole("radio", { name: "Theme 1" })).toBeChecked();
  });
});

describe("a theme on a video", () => {
  it("offers the complete font catalog, applies font/color to unlocked titles together, and preserves all other settings with exact Undo/Redo", async () => {
    await open();
    const font = screen.getByRole("combobox", { name: "Title font" });
    fireEvent.keyDown(font, { key: "ArrowDown" });
    const options = await screen.findAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-setsize", "59");
    expect(options.length).toBeLessThan(59);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search fonts" }), { target: { value: "fraun" } });
    fireEvent.click(screen.getByRole("option", { name: "Fraunces" }));
    expect(useThemeKitStore.getState().themes[0].font).toBe("Fraunces");
    apply();
    await waitFor(() => expect(state().getTextClip(titles[0].id)?.style.fontFamily).toBe("Fraunces"));
    for (const clip of titles.slice(0, 2)) {
      expect(state().getTextClip(clip.id)).toEqual({ ...clip, style: { ...clip.style, fontFamily: "Fraunces", color: "#EEEEEE" } });
    }
    expect(state().getTextClip(titles[2].id)).toEqual(titles[2]);
    expect(ensureFontFamily).toHaveBeenCalledTimes(2);
    const applied = structuredClone(state().project.textClips);
    await act(async () => { expect((await state().undo()).success).toBe(true); });
    expect(state().project.textClips).toEqual(titles);
    expect(state().canUndo()).toBe(false);
    await act(async () => { expect((await state().redo()).success).toBe(true); });
    expect(state().project.textClips).toEqual(applied);
  });

  it("puts it on the project as it is when the font arrives, not on the one from before", async () => {
    const pending = deferred();
    vi.mocked(ensureFontFamily).mockReturnValue(pending.promise);
    await open(); apply();
    act(() => state().loadProject(structuredClone(state().project)));
    act(() => { state().updateTextContent(titles[0].id, "Changed meanwhile"); });
    await act(async () => { pending.resolve(); });
    await waitFor(() => expect(state().getTextClip(titles[0].id)?.style.color).toBe("#EEEEEE"));
    expect(state().getTextClip(titles[0].id)?.text).toBe("Changed meanwhile");
  });

  it("keeps a newly locked title unchanged when loading finishes", async () => {
    const pending = deferred();
    vi.mocked(ensureFontFamily).mockReturnValue(pending.promise);
    await open(); apply();
    await act(async () => { await state().lockTrack(titles[0].trackId, true); });
    await act(async () => { pending.resolve(); });
    await waitFor(() => expect(state().getTextClip(titles[1].id)?.style.color).toBe("#EEEEEE"));
    expect(state().getTextClip(titles[0].id)).toEqual(titles[0]);
    expect(state().getTextClip(titles[2].id)).toEqual(titles[2]);
  });

});
