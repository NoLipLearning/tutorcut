import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useProjectRecovery } from "./useProjectRecovery";

const mocks = vi.hoisted(() => ({
  saves: [] as Array<Record<string, unknown>>,
  opens: vi.fn(async (_id: string) => true),
  listeners: new Set<(event: unknown) => void>(),
  dirty: false,
}));

vi.mock("../services/auto-save", () => ({
  autoSaveManager: {
    initialize: vi.fn(async () => {}),
    checkForRecovery: vi.fn(async () => mocks.saves),
    hasUnsavedChanges: () => mocks.dirty,
    on: (_: string, cb: (event: unknown) => void) => mocks.listeners.add(cb),
    off: (_: string, cb: (event: unknown) => void) => mocks.listeners.delete(cb),
  },
}));
vi.mock("../stores/project-store", () => {
  const state = { recoverFromAutoSave: mocks.opens, hasOpenProject: true, getFullProject: () => ({}) };
  return { useProjectStore: Object.assign((select: (s: unknown) => unknown) => select(state), { getState: () => state }) };
});

const save = (id: string, timestamp: number, projectId = "p") => ({ id, projectId, projectName: "My video", timestamp, slot: 0, isRecovery: true });
const start = async () => {
  const hook = renderHook(() => useProjectRecovery());
  await waitFor(() => expect(hook.result.current.isChecking).toBe(false));
  return hook;
};

describe("useProjectRecovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listeners.clear();
    mocks.opens.mockResolvedValue(true);
    mocks.dirty = false;
    mocks.saves = [save("new", 2000), save("old", 1000)];
    localStorage.clear();
    window.location.hash = "";
    delete (window as { openreel?: unknown }).openreel;
  });

  it("offers a save that no orderly close came after, once", async () => {
    const first = await start();
    expect(first.result.current.showDialog).toBe(true);
    act(() => first.result.current.dismiss());
    expect(first.result.current.showDialog).toBe(false);
    first.unmount();
    expect((await start()).result.current.showDialog).toBe(false);
  });

  it("stays quiet after an orderly close and speaks up after a close with unsaved work", async () => {
    const session = await start();
    act(() => session.result.current.dismiss());
    for (const cb of mocks.listeners) cb({ timestamp: 5000 });
    window.dispatchEvent(new Event("pagehide"));
    session.unmount();
    mocks.saves = [save("new", 5000)];
    const next = await start();
    expect(next.result.current.showDialog).toBe(false);
    for (const cb of mocks.listeners) cb({ timestamp: 6000 });
    mocks.dirty = true;
    window.dispatchEvent(new Event("pagehide"));
    next.unmount();
    mocks.saves = [save("new", 6000)];
    expect((await start()).result.current.showDialog).toBe(true);
  });

  it("offers the project again when the editor itself was reloaded", async () => {
    localStorage.setItem("tutorcut-last-orderly-save", "9000");
    window.location.hash = "#/editor";
    expect((await start()).result.current.showDialog).toBe(true);
  });

  it("goes back through the same project's saves when the newest is damaged", async () => {
    mocks.saves = [save("new", 3000), save("other", 2500, "q"), save("old", 1000)];
    mocks.opens.mockImplementation(async (id) => id === "old");
    const { result } = await start();
    await act(async () => { expect(await result.current.recover("new")).toBe(true); });
    expect(mocks.opens.mock.calls.map(([id]) => id)).toEqual(["new", "old"]);
    expect(result.current.showDialog).toBe(false);
  });

  it("brings back a project that only the backup folder still has", async () => {
    mocks.saves = [];
    localStorage.setItem("tutorcut-last-orderly-save", "9000");
    (window as unknown as { openreel: unknown }).openreel = { backups: { list: async () => [{ path: "/docs/a.oreel", projectId: "p", projectName: "My video", timestamp: 7000 }] } };
    const { result } = await start();
    expect(result.current.showDialog).toBe(true);
    expect(result.current.availableSaves.map((s) => s.id)).toEqual(["backup:/docs/a.oreel"]);
  });
});
