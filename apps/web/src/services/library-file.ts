import { readTheme, type ThemeKit } from "../stores/theme-kit-store";

/** What is known about something in the library without opening it. */
export interface LibraryItem {
  readonly id: string;
  readonly name: string;
  readonly duration: number;
  readonly createdAt: number;
  /** A small picture, or null for sound. */
  readonly picture: Blob | null;
  /** Of the whole package: clips, media and fonts. */
  readonly bytes: number;
}

export interface LibraryFileContents { readonly items: readonly { readonly item: LibraryItem; readonly data: Blob }[]; readonly themes: readonly ThemeKit[] }

/** One file with everything in it, for the other computer: a line that names the format, the length of the list, the list, then the packages. */
const HEADER = "TUTORCUT-LIBRARY-1\n", LIST_LIMIT = 32 * 1024 * 1024;

export function writeLibraryFile({ items, themes }: LibraryFileContents): Blob {
  const list = new TextEncoder().encode(JSON.stringify({
    items: items.map(({ item: { picture, ...rest }, data }) => ({ ...rest, picture: picture ? { bytes: picture.size, type: picture.type } : null, bytes: data.size })),
    themes,
  }));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, list.byteLength);
  return new Blob([HEADER, length, list, ...items.flatMap(({ item, data }) => (item.picture ? [item.picture, data] : [data]))], { type: "application/octet-stream" });
}

/** Null when it isn't a library, or when part of it is missing. */
export async function readLibraryFile(file: Blob): Promise<LibraryFileContents | null> {
  const start = HEADER.length + 4;
  if (file.size < start || (await file.slice(0, HEADER.length).text()) !== HEADER) return null;
  const length = new DataView(await file.slice(HEADER.length, start).arrayBuffer()).getUint32(0);
  if (length > LIST_LIMIT || start + length > file.size) return null;
  let list: { items?: unknown; themes?: unknown };
  try { list = JSON.parse(await file.slice(start, start + length).text()) as typeof list; } catch { return null; }
  if (!list || !Array.isArray(list.items)) return null;
  const items: { item: LibraryItem; data: Blob }[] = [];
  let at = start + length;
  const take = (size: unknown, type: string): Blob | null => {
    if (typeof size !== "number" || !Number.isInteger(size) || size < 0 || at + size > file.size) return null;
    at += size;
    return file.slice(at - size, at, type);
  };
  for (const raw of list.items as Record<string, unknown>[]) {
    const { id, name, duration, createdAt, bytes } = raw ?? {}, picture = raw?.picture as { bytes?: unknown; type?: unknown } | null | undefined;
    if (typeof id !== "string" || !id || typeof name !== "string" || typeof duration !== "number" || !Number.isFinite(duration)) return null;
    const small = picture ? take(picture.bytes, typeof picture.type === "string" && /^image\/(jpeg|png|webp)$/.test(picture.type) ? picture.type : "image/jpeg") : null;
    const data = take(bytes, "application/octet-stream");
    if (!data || (picture && !small)) return null;
    items.push({ item: { id, name: name.slice(0, 120), duration, createdAt: typeof createdAt === "number" ? createdAt : 0, picture: small, bytes: data.size }, data });
  }
  return { items, themes: (Array.isArray(list.themes) ? list.themes : []).map(readTheme).filter((theme): theme is ThemeKit => theme !== null) };
}
