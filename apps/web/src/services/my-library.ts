import { useSyncExternalStore } from "react";
import { v4 as uuidv4 } from "uuid";
import type { MediaItem, Project } from "@openreel/core/types/project";
import { placeLibraryAsset, takeLibraryAsset, type LibraryPlacement } from "@openreel/core/editing/library-asset";
import { translateNow } from "@openreel/i18n/translate";
import { useEditorWorkspaceStore } from "../stores/editor-workspace-store";
import { toast } from "../stores/notification-store";
import { useProjectStore } from "../stores/project-store";
import { useThemeKitStore } from "../stores/theme-kit-store";
import { useTimelineStore } from "../stores/timeline-store";
import { useUIStore } from "../stores/ui-store";
import { getLinkedTimelineSelection } from "../utils/linked-timeline-selection";
import type { LibraryItem } from "./library-file";

/**
 * "My library": intros, titles and other groups of clips that are there in every project, as in Camtasia. Each is
 * kept as a small project with its own media and fonts, so it doesn't need the project it came from.
 */
const DB_NAME = "tutorcut-my-library", LIST = "items", DATA = "packages", EMPTY: readonly LibraryItem[] = [];

function run<T>(mode: IDBTransactionMode, work: (list: IDBObjectStore, data: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onerror = () => reject(open.error);
    open.onupgradeneeded = () => { open.result.createObjectStore(LIST, { keyPath: "id" }); open.result.createObjectStore(DATA); };
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction([LIST, DATA], mode), request = work(tx.objectStore(LIST), tx.objectStore(DATA));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error ?? new Error(translateNow("There is not enough free space."))); };
    };
  });
}

let items = EMPTY, loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: readonly LibraryItem[]): void {
  items = [...next].sort((a, b) => b.createdAt - a.createdAt || a.name.localeCompare(b.name));
  listeners.forEach((listener) => listener());
}

const load = (): Promise<void> => (loading ??= run<LibraryItem[]>("readonly", (list) => list.getAll()).then(publish, () => { loading = null; }));

export function useMyLibrary(): readonly LibraryItem[] {
  return useSyncExternalStore((listener) => { listeners.add(listener); void load(); return () => listeners.delete(listener); }, () => items, () => EMPTY);
}

async function keep(item: LibraryItem, data: Blob): Promise<void> {
  await load();
  await run("readwrite", (list, packages) => { packages.put(data, item.id); return list.put(item); });
  publish([...items.filter((one) => one.id !== item.id), item]);
}

/** The words of its first title, or else the name of its first clip. */
function nameOf(asset: Project): string {
  const words = asset.textClips?.map((clip) => clip.text.replace(/\s+/g, " ").trim()).find(Boolean);
  const mediaId = asset.timeline.tracks.flatMap((track) => track.clips)[0]?.mediaId, media = asset.mediaLibrary.items.find((item) => item.id === mediaId);
  return (words ?? media?.name.replace(/\.[^.]+$/, "") ?? asset.sequences?.find((one) => mediaId?.endsWith(one.id))?.name ?? translateNow("Untitled")).slice(0, 60);
}

/** The middle of it, small. Sound has none, and a picture that can't be made never keeps something out of the library. */
async function pictureOf(asset: Project): Promise<Blob | null> {
  try {
    const engine = (await import("@openreel/core")).getExportEngine();
    await engine.initialize();
    const { width, height } = asset.settings, scale = 320 / Math.max(width, height);
    const seen = asset.timeline.tracks.some((track) => track.type !== "audio" && track.clips.length > 0) || [asset.textClips, asset.shapeClips, asset.svgClips, asset.stickerClips].some((clips) => clips?.length);
    if (!seen) return null;
    return (await engine.exportFrame(asset, asset.timeline.duration / 2, { format: "jpg", quality: 80, width: Math.round(width * scale), height: Math.round(height * scale) })).blob ?? null;
  } catch {
    return null;
  }
}

/** The clicked clip, or everything that is selected when it is one of those, with the sound that belongs to it. */
export function libraryChoice(clipId?: string): string[] {
  const selected = useUIStore.getState().selectedItems.filter((item) => item.type === "clip" || item.type.endsWith("-clip")).map((item) => item.id);
  return getLinkedTimelineSelection(useProjectStore.getState().getFullProject(), clipId && !selected.includes(clipId) ? [clipId] : selected, useEditorWorkspaceStore.getState().linkedSelection);
}

export async function addToLibrary(ids: readonly string[]): Promise<LibraryItem | null> {
  const title = translateNow("Add to library");
  try {
    const asset = takeLibraryAsset(useProjectStore.getState().getFullProject(), ids, "");
    if (!asset) { toast.warning(title, translateNow("Select the clips you want to keep first.")); return null; }
    const name = nameOf(asset);
    const [{ createProjectPackage }, { loadMediaBlob }, { createCustomFontReader }] = await Promise.all([import("./project-package"), import("./media-storage"), import("../components/editor/inspector/font-options")]);
    const fonts = await createCustomFontReader();
    const [data, picture] = await Promise.all([
      createProjectPackage({ ...asset, name }, { resolveMedia: (item) => loadMediaBlob(item.id), resolveFont: fonts.read, isUserFont: fonts.isUserFont }),
      pictureOf(asset),
    ]);
    const item: LibraryItem = { id: uuidv4(), name, duration: asset.timeline.duration, createdAt: Date.now(), picture, bytes: data.size };
    await keep(item, data);
    toast.success(translateNow("Added to your library"), translateNow("{name} is under Library, Mine, in every project.", { name }));
    return item;
  } catch (error) {
    toast.error(title, error instanceof Error ? error.message : translateNow("It could not be kept."));
    return null;
  }
}

/** The project's own copy of the media, or a new one. Adding the same intro twice doesn't bring its video in twice. */
async function mediaFor(wanted: readonly MediaItem[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const item of wanted) {
    const size = item.blob?.size, here = useProjectStore.getState().project.mediaLibrary.items;
    const same = here.find((one) => !one.isPlaceholder && one.type === item.type && one.name === item.name && (one.id === item.id || (size !== undefined && (one.blob?.size ?? one.metadata.fileSize) === size)));
    if (same) { found.set(item.id, same.id); continue; }
    if (!item.blob) throw new Error(translateNow("{name} is missing from it.", { name: item.name }));
    const before = new Set(here.map((one) => one.id));
    const result = await useProjectStore.getState().importMedia(new File([item.blob], item.name, { type: item.blob.type }), undefined, item.metadata.stockSource || item.metadata.soundLibraryId ? { stockSource: item.metadata.stockSource, soundLibraryId: item.metadata.soundLibraryId } : undefined);
    const added = useProjectStore.getState().project.mediaLibrary.items.find((one) => !before.has(one.id));
    if (!result.success || !added) throw new Error(result.error?.message ?? translateNow("{name} could not be added.", { name: item.name }));
    found.set(item.id, added.id);
  }
  return found;
}

let placing = false;

/** Puts it on the timeline, in front of what is there. One undo step. */
export async function placeFromLibrary(id: string, time = useTimelineStore.getState().playheadPosition): Promise<boolean> {
  const item = items.find((one) => one.id === id), projectId = useProjectStore.getState().project.id;
  if (placing) return false;
  placing = true;
  try {
    const data = await run<Blob | undefined>("readonly", (_list, packages) => packages.get(id));
    if (!data) throw new Error(translateNow("It is no longer in your library."));
    const [{ readProjectPackageContents }, { registerPackagedFonts }, fonts, { commitSequenceEdit }] = await Promise.all([
      import("./project-package"), import("./font-embedding"), import("../components/editor/inspector/font-options"), import("./sequence-commands"),
    ]);
    const { project: asset, fonts: packed } = await readProjectPackageContents(data);
    // A font of the same name that is already here stays: other projects use it.
    await registerPackagedFonts(packed, {
      compare: async (family, bytes) => ((await fonts.compareRegisteredFont(family, bytes)) === "absent" ? "absent" : "same"),
      register: (family, bytes, options) => fonts.registerEmbeddedFont(family, bytes, { readOnly: options.readOnly }),
    });
    const media = await mediaFor(asset.mediaLibrary.items);
    if (useProjectStore.getState().project.id !== projectId) return false;
    let placed: LibraryPlacement | undefined;
    const result = await commitSequenceEdit("Add from library", (project) => {
      placed = placeLibraryAsset(project, asset, Math.max(0, time), media, uuidv4);
      return { ok: true, project: placed.project };
    });
    if (!result.ok) throw new Error(result.message);
    if (placed) useUIStore.getState().selectMultiple(placed.items.map((one) => ({ type: one.kind, id: one.id, trackId: one.trackId })));
    return true;
  } catch (error) {
    toast.error(item?.name ?? translateNow("Library"), error instanceof Error ? error.message : translateNow("It could not be added."));
    return false;
  } finally {
    placing = false;
  }
}

export async function renameLibraryItem(id: string, name: string): Promise<void> {
  const item = items.find((one) => one.id === id), next = name.trim().slice(0, 120);
  if (!item || !next || next === item.name) return;
  await run("readwrite", (list) => list.put({ ...item, name: next }));
  publish(items.map((one) => (one.id === id ? { ...item, name: next } : one)));
}

/** Videos that use it keep their clips. */
export async function removeLibraryItem(id: string): Promise<void> {
  await run("readwrite", (list, packages) => { packages.delete(id); return list.delete(id); });
  publish(items.filter((one) => one.id !== id));
}

/** One item, or the whole library with the themes, as a file for another computer. */
export async function saveLibraryFile(id?: string): Promise<void> {
  const { writeLibraryFile } = await import("./library-file"), { exportFilename } = await import("./export-runner");
  const chosen = id ? items.filter((one) => one.id === id) : items;
  const packed = await Promise.all(chosen.map(async (item) => ({ item, data: await run<Blob>("readonly", (_list, packages) => packages.get(item.id)) })));
  const url = URL.createObjectURL(writeLibraryFile({ items: packed, themes: id ? [] : useThemeKitStore.getState().themes })), link = document.createElement("a");
  link.href = url;
  link.download = exportFilename(id ? chosen[0]?.name : translateNow("My library"), "tutorcut-library");
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Adds what is in the file. The same item again takes the place of the one that is here. */
export async function openLibraryFile(file: Blob): Promise<void> {
  const title = translateNow("Library");
  try {
    const { readLibraryFile } = await import("./library-file"), contents = await readLibraryFile(file);
    if (!contents) { toast.error(title, translateNow("This is not a TutorCut library, or part of it is missing.")); return; }
    for (const { item, data } of contents.items) await keep(item, data);
    const themes = useThemeKitStore.getState();
    contents.themes.forEach(themes.put);
    if (!themes.currentId && contents.themes[0]) themes.choose(contents.themes[0].id);
    toast.success(title, translateNow("{count} added to your library.", { count: contents.items.length + contents.themes.length }));
  } catch (error) {
    toast.error(title, error instanceof Error ? error.message : translateNow("The file could not be opened."));
  }
}
