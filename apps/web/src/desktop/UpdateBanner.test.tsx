import "../test/install-local-storage-mock";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const backup = vi.hoisted(() => vi.fn());
vi.mock("../services/backup-copies", () => ({ backupBeforeUpdate: backup }));
vi.mock("../services/auto-save", () => ({ autoSaveManager: { hasUnsavedChanges: () => false } }));
vi.mock("../stores/project-store", () => ({ useProjectStore: { getState: () => ({ hasOpenProject: false }) } }));
import { UpdateBanner } from "./UpdateBanner";

let tell: (status: unknown) => void;
const download = vi.fn(async () => {}), install = vi.fn(async () => {});
beforeEach(() => {
  backup.mockReset(); download.mockClear(); install.mockClear();
  (window as unknown as { openreel: unknown }).openreel = { updater: { onStatus: (cb: typeof tell) => { tell = cb; return () => {}; }, download, install } };
  render(<UpdateBanner />);
});
afterEach(() => { cleanup(); delete (window as { openreel?: unknown }).openreel; });

it.each([["available", "Download", download], ["downloaded", "Restart & Install", install]] as const)("%s: backs up every project first", async (state, name, next) => {
  let done!: (count: number) => void;
  backup.mockReturnValue(new Promise((resolve) => { done = resolve; }));
  await waitFor(() => { tell({ state, version: "2.1.0" }); expect(screen.getByRole("button", { name })).toBeTruthy(); });
  fireEvent.click(screen.getByRole("button", { name }));
  await screen.findByText("Backing up your projects first…");
  expect(next).not.toHaveBeenCalled();
  done(3);
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  expect(backup).toHaveBeenCalledWith("2.1.0", expect.anything());
});

it("does not update when the backup fails, and can be tried again", async () => {
  backup.mockRejectedValueOnce(new Error("disk full")).mockResolvedValueOnce(1);
  await waitFor(() => { tell({ state: "available", version: "2.1.0" }); expect(screen.getByRole("button", { name: "Download" })).toBeTruthy(); });
  fireEvent.click(screen.getByRole("button", { name: "Download" }));
  await screen.findByText(/disk full/);
  expect(download).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Download" }));
  await waitFor(() => expect(download).toHaveBeenCalledOnce());
});
