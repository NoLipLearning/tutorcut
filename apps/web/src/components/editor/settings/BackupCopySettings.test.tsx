import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BackupCopySettings } from "./BackupCopySettings";

afterEach(() => {
  cleanup();
  delete (window as { openreel?: unknown }).openreel;
});

it("shows the folder, changes it, and can be turned off", async () => {
  const pickFolder = vi.fn(async () => ({ enabled: true, folder: "/Volumes/USB" }));
  const setEnabled = vi.fn(async (enabled: boolean) => ({ enabled, folder: "/Volumes/USB" }));
  (window as unknown as { openreel: unknown }).openreel = { backups: { get: async () => ({ enabled: true, folder: "/docs/TutorCut Backups" }), pickFolder, setEnabled } };
  render(<BackupCopySettings />);
  expect(await screen.findByText("/docs/TutorCut Backups")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Change folder" }));
  expect(await screen.findByText("/Volumes/USB")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("switch", { name: "Keep a second copy" }));
  await vi.waitFor(() => expect(screen.queryByText("/Volumes/USB")).toBeNull());
  expect(setEnabled).toHaveBeenCalledWith(false);
});

it("is absent in the browser", () => {
  expect(render(<BackupCopySettings />).container).toBeEmptyDOMElement();
});
