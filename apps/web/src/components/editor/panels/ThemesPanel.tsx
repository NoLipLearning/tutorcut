import { useState } from "react";
import { Button, ColorPicker, Input, Label } from "@openreel/ui";
import { Plus, Trash2 } from "lucide-react";
import { v4 as uuidv4 } from "uuid";
import { useT } from "@openreel/i18n/react";
import { putThemeOn } from "../../../services/theme-kits";
import { DEFAULT_THEME_COLORS, useThemeKitStore, type ThemeKit } from "../../../stores/theme-kit-store";
import { useUIStore } from "../../../stores/ui-store";
import { FontPicker } from "../inspector/FontPicker";

const ROLES = ["Main", "Box", "Text", "Second"] as const;

/** Colors and a title font that go together. New titles and callouts start in the chosen one, and it can be put on what is already there. */
export function ThemesPanel() {
  const t = useT();
  const { themes, currentId, choose, put, remove } = useThemeKitStore();
  const selected = useUIStore((state) => state.selectedItems.length > 0);
  const [busy, setBusy] = useState(false);
  const theme = themes.find((one) => one.id === currentId);
  const add = () => {
    const made: ThemeKit = { id: uuidv4(), name: t("Theme {number}", { number: themes.length + 1 }), colors: theme?.colors ?? [...DEFAULT_THEME_COLORS], font: theme?.font ?? "Inter" };
    put(made);
    choose(made.id);
  };
  const use = async (where: "video" | "selected") => {
    if (!theme || busy) return;
    setBusy(true);
    try { await putThemeOn(theme, where); } finally { setBusy(false); }
  };
  return (
    <div className="my-themes">
      {themes.length === 0 && <p>{t("A theme is a set of colors and a title font. New titles and callouts start with it, in every project, and one click puts it on a whole video.")}</p>}
      {themes.length > 0 && (
        <div role="radiogroup" aria-label={t("Themes")} className="my-theme-list">
          {themes.map((one) => (
            <Button key={one.id} variant="ghost" role="radio" aria-checked={one.id === currentId} className="my-theme" onClick={() => choose(one.id)}>
              <span aria-hidden="true">{one.colors.map((color, i) => <i key={i} style={{ background: color }} />)}</span>
              <b style={{ fontFamily: one.font }}>{one.name || t("Untitled")}</b>
            </Button>
          ))}
        </div>
      )}
      <Button variant="secondary" size="sm" className="gap-1.5" onClick={add}><Plus size={13} aria-hidden />{t("New theme")}</Button>
      {theme && (
        <section className="my-theme-editor" aria-label={theme.name}>
          <div>
            <Label htmlFor="theme-name">{t("Name")}</Label>
            <Input id="theme-name" value={theme.name} maxLength={80} onChange={(event) => put({ ...theme, name: event.target.value })} />
          </div>
          <div className="my-theme-colors">
            {ROLES.map((role, i) => (
              <div key={role}>
                <ColorPicker showValue={false} label={t(role)} value={theme.colors[i]} onChange={(color) => put({ ...theme, colors: theme.colors.map((old, j) => (j === i ? color : old)) })} />
                <small>{t(role)}</small>
              </div>
            ))}
          </div>
          <div>
            <Label htmlFor="theme-font">{t("Title font")}</Label>
            <FontPicker id="theme-font" ariaLabel={t("Title font")} triggerClassName="h-[30px]" value={theme.font} onChange={(font) => put({ ...theme, font })} />
          </div>
          <Button size="sm" disabled={busy} onClick={() => void use("video")}>{t("Use on the whole video")}</Button>
          <Button variant="secondary" size="sm" disabled={busy || !selected} onClick={() => void use("selected")}>{t("Use on selected clips")}</Button>
          <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => remove(theme.id)}><Trash2 size={13} aria-hidden />{t("Delete theme")}</Button>
        </section>
      )}
    </div>
  );
}
