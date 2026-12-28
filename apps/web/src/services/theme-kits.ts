import { applyTheme } from "@openreel/core/editing/apply-theme";
import { translateNow } from "@openreel/i18n/translate";
import { toast } from "../stores/notification-store";
import { useProjectStore } from "../stores/project-store";
import type { ThemeKit } from "../stores/theme-kit-store";
import { useUIStore } from "../stores/ui-store";
import { ensureFontFamily } from "./project-fonts";
import { commitSequenceEdit } from "./sequence-commands";

/** Gives the whole video, or what is selected, the theme's colors and title font. One undo step. */
export async function putThemeOn(theme: ThemeKit, where: "video" | "selected"): Promise<void> {
  const ids = where === "selected" ? new Set(useUIStore.getState().selectedItems.map((item) => item.id)) : undefined, projectId = useProjectStore.getState().project.id;
  const samples = new Map<string | number, Set<string>>(), { textClips = [], timeline } = useProjectStore.getState().project;
  for (const { id, trackId, style, text } of textClips) {
    if ((ids && !ids.has(id)) || timeline.tracks.find((track) => track.id === trackId)?.locked) continue;
    const seen = samples.get(style.fontWeight) ?? new Set<string>();
    for (const character of text) seen.add(character);
    samples.set(style.fontWeight, seen);
  }
  try {
    await Promise.all([...samples].map(([weight, seen]) => ensureFontFamily(theme.font, weight, [...seen].join(""))));
  } catch {
    toast.error(translateNow("Font unavailable"), translateNow("{name} could not be loaded. Choose another title font.", { name: theme.font }));
    return;
  }
  if (useProjectStore.getState().project.id !== projectId) return;
  // Judged on the project as it is now, not as it was before the font arrived.
  let changed = 0;
  const result = await commitSequenceEdit("Use theme", (project) => {
    const styled = applyTheme(project, theme, ids);
    changed = styled.changed;
    return changed ? { ok: true, project: styled.project } : { ok: false, message: translateNow(ids ? "Select titles, shapes or graphics first." : "There are no titles, shapes or graphics yet.") };
  });
  if (result.ok) toast.success(theme.name, translateNow("{count} titles, shapes and graphics now use this theme.", { count: changed }));
  else toast.warning(theme.name, result.message);
}
