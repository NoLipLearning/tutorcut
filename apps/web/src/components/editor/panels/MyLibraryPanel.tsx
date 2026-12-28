import { useEffect, useRef, useState } from "react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Input } from "@openreel/ui";
import { AudioLines, Download, Ellipsis, FolderOpen, Plus } from "lucide-react";
import { useT } from "@openreel/i18n/react";
import type { LibraryItem } from "../../../services/library-file";
import { addToLibrary, libraryChoice, openLibraryFile, placeFromLibrary, removeLibraryItem, renameLibraryItem, saveLibraryFile, useMyLibrary } from "../../../services/my-library";
import { toast } from "../../../stores/notification-store";
import { useTimelineStore } from "../../../stores/timeline-store";
import { useUIStore } from "../../../stores/ui-store";

const clock = (seconds: number): string => `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;

function Tile({ item, naming, setNaming, locked }: { item: LibraryItem; naming: boolean; setNaming: (id: string | null) => void; locked: boolean }) {
  const t = useT();
  const [picture, setPicture] = useState<string | null>(null), [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!item.picture) { setPicture(null); return; }
    const url = URL.createObjectURL(item.picture);
    setPicture(url);
    return () => URL.revokeObjectURL(url);
  }, [item.picture]);
  const rename = (name: string) => { setNaming(null); void renameLibraryItem(item.id, name).catch(() => toast.error(t("Library"), t("The name could not be kept."))); };
  const remove = () => void removeLibraryItem(item.id).then(() => toast.success(t("{name} removed", { name: item.name }), t("Videos that already use it keep it.")), () => { setAsking(false); toast.error(t("Library"), t("It could not be removed.")); });
  return (
    <div className="my-library-tile" data-library-item={item.id}>
      <Button variant="ghost" disabled={locked} draggable={!locked} title={t("Click to add it at the playhead, or drag it onto the timeline.")} aria-label={t("Add {name}", { name: item.name })}
        onDragStart={(event) => { event.dataTransfer.setData("application/json", JSON.stringify({ libraryId: item.id })); event.dataTransfer.effectAllowed = "copy"; }}
        onClick={() => void placeFromLibrary(item.id)}>
        {picture ? <img src={picture} alt="" draggable={false} /> : <AudioLines aria-hidden />}
        <time>{clock(item.duration)}</time>
      </Button>
      {asking ? <div className="my-library-ask" role="group" aria-label={t("Delete {name} from your library?", { name: item.name })}>
        <Button variant="destructive" size="sm" autoFocus onClick={remove}>{t("Delete")}</Button>
        <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>{t("Keep")}</Button>
      </div> : <div>
        {naming
          ? <Input autoFocus defaultValue={item.name} maxLength={120} aria-label={t("Name")} onFocus={(event) => event.target.select()} onBlur={(event) => rename(event.target.value)}
              onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { event.currentTarget.value = item.name; event.currentTarget.blur(); } }} />
          : <small title={item.name} onDoubleClick={() => setNaming(item.id)}>{item.name}</small>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={t("More for {name}", { name: item.name })}><Ellipsis size={13} aria-hidden /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
            <DropdownMenuItem onSelect={() => setTimeout(() => setNaming(item.id))}>{t("Rename")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void saveLibraryFile(item.id)}>{t("Save to a file")}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setAsking(true)}>{t("Delete")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>}
    </div>
  );
}

/** Your own intros, titles and other pieces, ready in every project. */
export function MyLibraryPanel() {
  const t = useT();
  const items = useMyLibrary();
  const [naming, setNaming] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const chosen = useUIStore((state) => state.selectedItems.some((item) => item.type === "clip" || item.type.endsWith("-clip")));
  const exporting = useUIStore((state) => state.exportState.isExporting), playing = useTimelineStore((state) => Boolean(state.playbackLockedReason));
  const file = useRef<HTMLInputElement>(null);
  const keep = async () => {
    setBusy(true);
    try { setNaming((await addToLibrary(libraryChoice()))?.id ?? null); } finally { setBusy(false); }
  };
  return (
    <div className="my-library">
      <Button variant="secondary" size="sm" className="gap-1.5" disabled={!chosen || busy || exporting} onClick={() => void keep()}><Plus size={13} aria-hidden />{busy ? t("Adding…") : t("Add selected clips")}</Button>
      {items.length === 0
        ? <p>{t("Keep your intro, a title or a sound here and use it in every project. Select the clips on the timeline, then press the button above.")}</p>
        : <div className="my-library-grid">{items.map((item) => <Tile key={item.id} item={item} naming={naming === item.id} setNaming={setNaming} locked={exporting || playing} />)}</div>}
      <div className="my-library-files">
        <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => file.current?.click()}><FolderOpen size={13} aria-hidden />{t("Open a library file")}</Button>
        {items.length > 0 && <Button variant="ghost" size="sm" className="gap-1.5" title={t("Everything here and your themes in one file, for another computer.")} onClick={() => void saveLibraryFile()}><Download size={13} aria-hidden />{t("Save all to a file")}</Button>}
        <input ref={file} type="file" hidden accept=".tutorcut-library" onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ""; if (picked) void openLibraryFile(picked); }} />
      </div>
    </div>
  );
}
