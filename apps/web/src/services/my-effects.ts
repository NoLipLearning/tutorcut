import { useSyncExternalStore } from "react";
import { v4 as uuidv4 } from "uuid";
import type { Keyframe } from "@openreel/core";
import { defaultMotionShaderParams, getMotionShaderDef, IMPORTED_PROGRESS, isImportedReveal, readImportedEffects, setLibraryMotionShaders, writeEffectFile, type MotionShaderDef } from "@openreel/core/motion/shaders/index";
import { effectInstanceKeyframeProperty } from "@openreel/core/video/effect-instance-keyframes";
import { useProjectStore } from "../stores/project-store";

/**
 * "My effects": effects made elsewhere, in every project on this computer. They live in IndexedDB like the other
 * per-user libraries. A project that uses one carries a copy, so it plays and exports the same without this library.
 */
const DB_NAME = "tutorcut-my-effects", STORE = "effects", EMPTY: readonly MotionShaderDef[] = [];

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onerror = () => reject(open.error);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "id" });
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction(STORE, mode), request = work(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

let effects = EMPTY, loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: readonly MotionShaderDef[]): void {
  effects = [...next].sort((a, b) => a.name.localeCompare(b.name));
  setLibraryMotionShaders(effects);
  listeners.forEach((listener) => listener());
}

const load = (): Promise<void> => (loading ??= run<MotionShaderDef[]>("readonly", (store) => store.getAll()).then(publish, () => undefined));

export function useMyEffects(): readonly MotionShaderDef[] {
  return useSyncExternalStore((listener) => { listeners.add(listener); void load(); return () => listeners.delete(listener); }, () => effects, () => EMPTY);
}

export interface EffectImport {
  readonly added: readonly string[];
  readonly failed: readonly { readonly name: string; readonly problems: readonly string[] }[];
}

/** Reads, checks and keeps every effect in the text. One with a name that is already there takes its place. */
export async function importMyEffects(text: string): Promise<EffectImport> {
  await load();
  const { checkImportedEffect } = await import("./my-effects-check"), added: string[] = [], failed: { name: string; problems: readonly string[] }[] = [];
  for (const read of readImportedEffects(text)) {
    if (!read.ok) { failed.push(read); continue; }
    const { def } = read, problem = checkImportedEffect(def);
    if (problem) { failed.push({ name: def.name, problems: [problem] }); continue; }
    const old = effects.filter((one) => one.id !== def.id && one.name.toLowerCase() === def.name.toLowerCase());
    await run("readwrite", (store) => { for (const one of old) store.delete(one.id); return store.put(def); });
    publish([...effects.filter((one) => one.id !== def.id && !old.includes(one)), def]);
    added.push(def.name);
  }
  return { added, failed };
}

/** Videos that use the effect keep their copy. */
export async function removeMyEffect(id: string): Promise<void> {
  await run("readwrite", (store) => store.delete(id));
  publish(effects.filter((one) => one.id !== id));
}

export const myEffectsFile = (): string => writeEffectFile(effects);

/** Only an effect that is not known yet waits for the library. */
const find = async (id: string): Promise<MotionShaderDef | undefined> => getMotionShaderDef(id) ?? (await load(), getMotionShaderDef(id));

/** Puts a copy of one of the person's own effects into the project, where every effect that uses it finds it. */
async function carry(def: MotionShaderDef): Promise<boolean> {
  if (def.origin !== "generated" || useProjectStore.getState().project.generatedShaders?.some((one) => one.id === def.id)) return true;
  return (await useProjectStore.getState().executeAction({ type: "project/registerGeneratedShader", id: uuidv4(), timestamp: Date.now(), params: { def } })).success;
}

/** The settings a shader effect starts with, for an adjustment layer. `add` runs in the same undo step as the copy into the project. */
export async function withShaderEffect(given: Readonly<Record<string, unknown>>, add: (params: Record<string, unknown>) => boolean): Promise<boolean> {
  const def = await find(String(given.shaderId));
  if (!def || def.category !== "effect") return false;
  const history = useProjectStore.getState().actionExecutor.getHistory();
  history.beginGroup("Add effect");
  try {
    return (await carry(def)) && add({ ...defaultMotionShaderParams(def), ...given, ...(isImportedReveal(def) ? { [IMPORTED_PROGRESS]: 100 } : {}) });
  } finally {
    history.endGroup();
  }
}

/** Puts a shader effect on a clip. A person's own effect goes into the project with it, in one undo step. */
export async function addShaderEffect(clipId: string, given: Readonly<Record<string, unknown>>): Promise<boolean> {
  const def = await find(String(given.shaderId));
  if (!def || def.category !== "effect") return false;
  const reveal = isImportedReveal(def), params: Record<string, unknown> = { ...defaultMotionShaderParams(def), ...given, ...(reveal ? { [IMPORTED_PROGRESS]: 100 } : {}) };
  if (def.origin !== "generated") return !!(await useProjectStore.getState().addVideoEffect(clipId, "shader", params));
  const history = useProjectStore.getState().actionExecutor.getHistory();
  history.beginGroup("Add effect");
  try {
    if (!(await carry(def))) return false;
    const effect = await useProjectStore.getState().addVideoEffect(clipId, "shader", params);
    if (!effect) return false;
    const clip = useProjectStore.getState().project.timeline.tracks.flatMap((track) => track.clips).find((one) => one.id === clipId);
    if (reveal && clip) {
      // The picture comes in at the start of the clip; the two keyframes can be moved like any others.
      const at = (time: number, value: number): Keyframe => ({ id: uuidv4(), time, property: effectInstanceKeyframeProperty(effect.id, IMPORTED_PROGRESS), value, easing: "linear" });
      await useProjectStore.getState().setClipEffectState(clipId, clip.effects, [...clip.keyframes, at(0, 0), at(Math.min(1, clip.duration), 100)]);
    }
    return true;
  } finally {
    history.endGroup();
  }
}
