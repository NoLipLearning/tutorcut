/** The names of the "Effects Lab" effects and what they need to be drawn. Small on purpose: the timeline helpers load it. */
export const LAB_EFFECT_TYPES = [
  "lab-time-cathedral", "lab-liquid-portrait", "lab-shadow-rebellion", "lab-perspective-theft", "lab-time-slits",
  "lab-wet-fresco", "lab-chemical-bloom", "lab-elastic-horizon", "lab-sound-fossils",
] as const;
export type LabEffectType = (typeof LAB_EFFECT_TYPES)[number];
const SET: ReadonlySet<string> = new Set(LAB_EFFECT_TYPES);
export const isLabEffectType = (type: string): type is LabEffectType => SET.has(type);

/** Does the effect look at other moments of the clip? */
export const labNeedsMoments = (type: string): boolean => type === "lab-time-cathedral" || type === "lab-time-slits" || type === "lab-shadow-rebellion";

/** Does the effect have to know where the person is, with these settings? */
export function labNeedsPerson(type: string, params: Readonly<Record<string, unknown>>): boolean {
  switch (type) {
    case "lab-time-cathedral": case "lab-shadow-rebellion": case "lab-sound-fossils": return true;
    case "lab-time-slits": return params.where !== "all";
    case "lab-liquid-portrait": return params.what !== "spot";
    case "lab-perspective-theft": case "lab-elastic-horizon": return params.what === "person" || params.what === undefined;
    default: return false;
  }
}

/** Effects that already keep the person apart themselves have no "Apply to". */
export const labHandlesPerson = (type: string): boolean => SET.has(type) && !["lab-wet-fresco", "lab-chemical-bloom", "lab-sound-fossils"].includes(type);

const isOn = (effect: { readonly type: string; readonly enabled?: boolean; readonly params?: Readonly<Record<string, unknown>> }): boolean =>
  effect.enabled !== false && typeof effect.params?.amount === "number" && effect.params.amount > 0;

/** The first switched-on effect that shows other moments of the clip, or -1. */
export const findLabMomentEffect = (effects: readonly { readonly type: string; readonly enabled?: boolean; readonly params?: Readonly<Record<string, unknown>> }[]): number =>
  effects.findIndex((effect) => labNeedsMoments(effect.type) && isOn(effect));

/** Does this clip show other moments of itself, or can a key switch that on? */
export function clipHasLabMoments(clip: {
  readonly effects?: readonly { readonly id?: string; readonly type: string; readonly enabled?: boolean; readonly params?: Readonly<Record<string, unknown>> }[];
  readonly keyframes?: readonly { readonly property: string }[];
}): boolean {
  const effects = clip.effects?.filter((effect) => effect.enabled !== false && labNeedsMoments(effect.type)) ?? [];
  return effects.length > 0 && (findLabMomentEffect(effects) >= 0 || (clip.keyframes?.some((key) =>
    effects.some((effect) => key.property === `effect.${effect.type}.amount` || key.property === `fx:${effect.id}:amount`)) ?? false));
}

/* Which effects looked for a person in the last drawn frame and found nobody, for the note in their settings. */
const missing = new Set<string>(), listeners = new Set<() => void>();
export const labPersonMissing = (effectId: string): boolean => missing.has(effectId);
export function watchLabPerson(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function reportLabPerson(effectId: string, found: boolean): void {
  if (missing.has(effectId) === !found) return;
  if (found) missing.delete(effectId); else missing.add(effectId);
  listeners.forEach((listener) => listener());
}
