import { create } from "zustand";
import { persist } from "zustand/middleware";

/** A set of colors and a title font that belong together. Kept on this computer and offered in every project. */
export interface ThemeKit { readonly id: string; readonly name: string; readonly colors: readonly string[]; readonly font: string }

export const THEME_SLOTS = 4;
export const DEFAULT_THEME_COLORS = ["#34D399", "#111318", "#FFFFFF", "#8A8F98"] as const;
const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

/** Null when it is not a theme, for example out of a file someone changed. */
export function readTheme(value: unknown): ThemeKit | null {
  const { id, name, colors, font } = (value ?? {}) as Record<string, unknown>;
  if (typeof id !== "string" || !id || typeof name !== "string" || typeof font !== "string" || !font) return null;
  return Array.isArray(colors) && colors.length === THEME_SLOTS && colors.every(isColor) ? { id, name: name.slice(0, 80), colors: [...colors], font: font.slice(0, 120) } : null;
}

/** The one brand kit that was kept before there were several themes. */
function oldBrandKit(): ThemeKit[] {
  try {
    const colors: unknown = JSON.parse(localStorage.getItem("openreel-brand-colors") ?? "null"), name = localStorage.getItem("openreel-brand-name"), font = localStorage.getItem("openreel-brand-font");
    if (colors === null && name === null && font === null) return [];
    const kit = readTheme({ id: "brand", name: name || "My theme", colors: colors ?? [...DEFAULT_THEME_COLORS], font: font || "Inter" });
    return kit ? [kit] : [];
  } catch {
    return [];
  }
}

export const useThemeKitStore = create<{
  themes: ThemeKit[];
  currentId: string | null;
  choose: (id: string | null) => void;
  put: (theme: ThemeKit) => void;
  remove: (id: string) => void;
}>()(persist((set) => {
  const themes = oldBrandKit();
  return {
    themes, currentId: themes[0]?.id ?? null,
    choose: (currentId) => set({ currentId }),
    put: (theme) => set((state) => ({ themes: state.themes.some((one) => one.id === theme.id) ? state.themes.map((one) => (one.id === theme.id ? theme : one)) : [...state.themes, theme] })),
    remove: (id) => set((state) => {
      const themes = state.themes.filter((one) => one.id !== id);
      return { themes, currentId: state.currentId === id ? themes[0]?.id ?? null : state.currentId };
    }),
  };
}, {
  name: "tutorcut-themes", version: 1, partialize: ({ themes, currentId }) => ({ themes, currentId }),
  merge: (saved, fresh) => {
    const { themes, currentId } = (saved ?? {}) as { themes?: unknown; currentId?: unknown };
    if (!Array.isArray(themes)) return fresh;
    const good = themes.map(readTheme).filter((theme): theme is ThemeKit => theme !== null);
    return { ...fresh, themes: good, currentId: good.some((theme) => theme.id === currentId) ? (currentId as string) : good[0]?.id ?? null };
  },
}));

export const currentTheme = (): ThemeKit | undefined => { const { themes, currentId } = useThemeKitStore.getState(); return themes.find((theme) => theme.id === currentId); };

/** What plain text starts with when a theme is chosen. The ready-made titles keep their own look. */
export function themedText(): { fontFamily?: string; color?: string } {
  const theme = currentTheme();
  return theme ? { fontFamily: theme.font, color: theme.colors[2] } : {};
}
