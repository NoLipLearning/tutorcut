import { ContextMenuItem } from "@openreel/ui";
import { LibraryBig } from "lucide-react";
import { useT } from "@openreel/i18n/react";
import { useUIStore } from "../../../stores/ui-store";

/** Keeps the clicked clip, or the selection it is part of, for every project. */
export function AddToLibraryItem({ clipId, icon, onClose }: { clipId: string; icon?: boolean; onClose?: () => void }) {
  const t = useT();
  const exporting = useUIStore((state) => state.exportState.isExporting);
  return (
    <ContextMenuItem data-testid="add-to-library" disabled={exporting} onSelect={() => { void import("../../../services/my-library").then(({ addToLibrary, libraryChoice }) => addToLibrary(libraryChoice(clipId))); onClose?.(); }}>
      {icon && <LibraryBig size={14} aria-hidden />}{t("Add to Library")}
    </ContextMenuItem>
  );
}
