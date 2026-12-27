import type { ReactNode } from "react";
import { AudioLines, Blend, Captions, Clapperboard, Ellipsis, LibraryBig, MessageSquareText, Move3d, Sparkles } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@openreel/ui";
import { useT } from "@openreel/i18n/react";
import { useUIStore } from "../../stores/ui-store";
import { useScreenStore } from "../../stores/screen-store";
import { useEditorWorkspaceStore, type AssetSection } from "../../stores/editor-workspace-store";

type SimpleTab = "media" | "library" | "callouts" | "transitions" | "animations" | "effects" | "audio" | "captions";

const TABS: readonly (readonly [SimpleTab, string, typeof Clapperboard])[] = [
  ["media", "Media", Clapperboard],
  ["library", "Library", LibraryBig],
  ["callouts", "Callouts", MessageSquareText],
  ["transitions", "Transitions", Blend],
  ["animations", "Animations", Move3d],
  ["effects", "Effects", Sparkles],
  ["audio", "Audio", AudioLines],
  ["captions", "Captions", Captions],
];

const MORE: readonly (readonly [AssetSection, string])[] = [
  ["recipes", "Recipes"],
  ["templates", "Project templates"],
  ["markers", "Markers"],
  ["comments", "Comments"],
  ["versions", "Versions"],
  ["browser", "Media Browser"],
  ["metadata", "Metadata"],
  ["ai", "AI Generate"],
  ["settings", "Project settings"],
];

/** Which named tab a section belongs to; null when it is one of the "More" panels. */
export function simpleTabFor(section: AssetSection, textSource: string): SimpleTab | null {
  if (section === "text") return textSource === "text" || textSource === "saved" ? "callouts" : "captions";
  if (section === "graphics") return "callouts";
  return TABS.some(([tab]) => tab === section) ? (section as SimpleTab) : null;
}

/** The heading over the open panel, in the same words as its tab. */
export function simplePanelTitle(section: AssetSection, textSource: string): string {
  const tab = simpleTabFor(section, textSource);
  return (tab ? TABS.find(([value]) => value === tab) : MORE.find(([value]) => value === section))?.[1] ?? "";
}

export function openSimpleTab(tab: SimpleTab): void {
  const workspace = useEditorWorkspaceStore.getState();
  if (tab === "callouts" || tab === "captions") {
    workspace.setTextSource(tab === "captions" ? "captions" : "text");
    workspace.setSection("text");
  } else {
    workspace.setSection(tab);
  }
  useUIStore.getState().setPanelVisible("agentChat", false);
}

export function SimpleRail() {
  const t = useT();
  const section = useEditorWorkspaceStore((s) => s.section);
  const textSource = useEditorWorkspaceStore((s) => s.textSource);
  const chatVisible = useUIStore((s) => s.panels.agentChat?.visible ?? false);
  const current = chatVisible ? null : simpleTabFor(section, textSource);
  const look = (active: boolean) => `simple-rail-tab ${active ? "is-active" : ""}`;
  const face = (label: string, icon: ReactNode) => <>{icon}<span>{t(label)}</span></>;
  return (
    <nav data-tour="toolbar" aria-label={t("Editor tools")} className="simple-rail">
      <div className="simple-rail-scroll">
        {TABS.map(([tab, label, Icon]) => (
          <Button key={tab} variant="ghost" className={look(current === tab)} aria-pressed={current === tab} onClick={() => openSimpleTab(tab)}>
            {face(label, <Icon aria-hidden />)}
          </Button>
        ))}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className={look(current === null)}>{face("More", <Ellipsis aria-hidden />)}</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="end" className="w-56">
          <DropdownMenuItem onSelect={() => useUIStore.getState().setPanelVisible("agentChat", true)}>{t("AI Editor chat")}</DropdownMenuItem>
          {MORE.map(([value, label]) => (
            <DropdownMenuItem key={value} onSelect={() => {
              useEditorWorkspaceStore.getState().setSection(value);
              useUIStore.getState().setPanelVisible("agentChat", false);
            }}>{t(label)}</DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => useScreenStore.getState().setMode("full")}>{t("Show every panel")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}

/** The three kinds of callout share one tab; this row switches between them. */
export function CalloutKinds() {
  const t = useT();
  const section = useEditorWorkspaceStore((s) => s.section);
  const source = useEditorWorkspaceStore((s) => s.graphicsSource);
  const active = section === "text" ? "text" : source;
  const pick = (kind: string) => {
    const workspace = useEditorWorkspaceStore.getState();
    if (kind === "text") {
      workspace.setTextSource("text");
      workspace.setSection("text");
    } else {
      workspace.setGraphicsSource(kind);
      workspace.setSection("graphics");
    }
  };
  return (
    <div className="simple-kinds" role="group" aria-label={t("Callouts")}>
      {[["text", "Text"], ["shapes", "Shapes"], ["stickers", "Stickers"], ["overlays", "Overlays"], ["templates", "Animated"]].map(([kind, label]) => (
        <Button key={kind} variant="ghost" aria-pressed={active === kind} onClick={() => pick(kind)}>{t(label)}</Button>
      ))}
    </div>
  );
}
