import "../test/install-local-storage-mock";
import { Blob as NodeBlob } from "node:buffer";
import { describe, expect, it, vi } from "vitest";
import { readLibraryFile, writeLibraryFile, type LibraryItem } from "./library-file";

// jsdom's own can't be read back.
vi.stubGlobal("Blob", NodeBlob);
const item = (id: string, picture: Blob | null): LibraryItem => ({ id, name: `Name ${id}`, duration: 3, createdAt: 5, picture, bytes: 0 });
const theme = { id: "t", name: "Mine", colors: ["#111111", "#222222", "#333333", "#444444"], font: "Inter" };
const file = () => writeLibraryFile({ items: [{ item: item("a", new Blob(["pic"], { type: "image/png" })), data: new Blob(["package a"]) }, { item: item("b", null), data: new Blob(["b"]) }], themes: [theme] });
const text = (blob: Blob) => blob.text();

describe("library file", () => {
  it("brings back every item, its picture and the themes", async () => {
    const read = (await readLibraryFile(file()))!;
    expect(read.themes).toEqual([theme]);
    expect(read.items.map(({ item: one }) => [one.id, one.name, one.duration, one.bytes])).toEqual([["a", "Name a", 3, 9], ["b", "Name b", 3, 1]]);
    expect(await text(read.items[0].data)).toBe("package a");
    expect(await text(read.items[0].item.picture!)).toBe("pic");
    expect(read.items[1].item.picture).toBeNull();
  });

  it("refuses a file that is cut short or something else", async () => {
    const whole = file();
    expect(await readLibraryFile(whole.slice(0, whole.size - 1))).toBeNull();
    expect(await readLibraryFile(whole.slice(0, 40))).toBeNull();
    expect(await readLibraryFile(new Blob(["just some text that is long enough"]))).toBeNull();
    expect(await readLibraryFile(new Blob([]))).toBeNull();
  });

  it("leaves out a theme that was changed into something unreadable", async () => {
    const read = await readLibraryFile(writeLibraryFile({ items: [], themes: [{ ...theme, colors: ["red"] }, theme] }));
    expect(read).toEqual({ items: [], themes: [theme] });
  });
});
