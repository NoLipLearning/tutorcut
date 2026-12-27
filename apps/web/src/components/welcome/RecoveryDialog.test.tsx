import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RecoveryDialog } from "./RecoveryDialog";
import type { AutoSaveMetadata } from "../../services/auto-save";

afterEach(cleanup);

const save = (id: string, projectName = "Lesson 4"): AutoSaveMetadata => ({ id, projectId: "p", projectName, timestamp: Date.now(), slot: 0, isRecovery: true });
const main = () => screen.getByRole("button", { name: "Open my project" });

describe("RecoveryDialog", () => {
  it("opens the newest save with one button", () => {
    const recover = vi.fn();
    render(<RecoveryDialog saves={[save("new"), save("old")]} onRecover={recover} onDismiss={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "We saved your work" })).toHaveTextContent("Lesson 4");
    expect(screen.queryByRole("button", { name: "Open Lesson 4" })).toBeNull();
    fireEvent.click(main());
    expect(recover).toHaveBeenCalledWith("new");
  });

  it("keeps every older copy within reach", () => {
    const recover = vi.fn();
    const older = Array.from({ length: 60 }, (_, i) => save(`old-${i}`, `Older ${i}`));
    render(<RecoveryDialog saves={[save("new"), ...older]} onRecover={recover} onDismiss={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose an older copy" }));
    fireEvent.click(screen.getByRole("button", { name: "Open Older 59" }));
    expect(recover).toHaveBeenCalledWith("old-59");
  });

  it("cannot be closed or pressed twice while a project is opening", async () => {
    let finish!: (opened: boolean) => void;
    const recover = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    const dismiss = vi.fn();
    render(<RecoveryDialog saves={[save("new")]} onRecover={recover} onDismiss={dismiss} />);
    fireEvent.click(main());
    expect(screen.getByRole("button", { name: "Opening…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Close dialog" })).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(dismiss).not.toHaveBeenCalled();
    await act(async () => finish(false));
    expect(screen.getByRole("alert")).toHaveTextContent("could not be opened");
    fireEvent.click(main());
    expect(recover).toHaveBeenCalledTimes(2);
  });

  it("shows the older copies when the newest one fails", async () => {
    render(<RecoveryDialog saves={[save("new"), save("old", "Before")]} onRecover={vi.fn().mockRejectedValue(new Error("damaged"))} onDismiss={vi.fn()} />);
    fireEvent.click(main());
    expect(await screen.findByRole("button", { name: "Open Before" })).toBeEnabled();
    expect(main()).toBeEnabled();
  });
});
