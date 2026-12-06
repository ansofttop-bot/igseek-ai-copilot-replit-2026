import { Code2, LayoutGrid, Library, MessageSquare, Workflow } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type ApkDockTab = "chat" | "flow" | "library" | "engine" | "saved";

type DockItem = {
  id: ApkDockTab;
  icon: LucideIcon;
  labelRu: string;
  labelEn: string;
};

/**
 * Mirrors IGseekFloatingDock from the native Android app:
 * four primary tabs (Chat / Flow / Library / Engine) plus a "More" button that
 * opens the drawer. Rendering the same control in the WebView is what makes the
 * hand-off between the native screens and the web build invisible.
 */
const DOCK_ITEMS: DockItem[] = [
  { id: "chat", icon: MessageSquare, labelRu: "Чат", labelEn: "Chat" },
  { id: "flow", icon: Workflow, labelRu: "Flow", labelEn: "Flow" },
  { id: "library", icon: Library, labelRu: "Библиотека", labelEn: "Library" },
  { id: "engine", icon: Code2, labelRu: "Engine", labelEn: "Engine" },
];

export function ApkDock({
  activeTab,
  onSelectTab,
  onOpenMenu,
  lang = "ru",
}: {
  /** Current route id; tabs outside the dock (saved / wave / docs) simply highlight nothing. */
  activeTab: string;
  onSelectTab: (tab: ApkDockTab) => void;
  onOpenMenu: () => void;
  lang?: string;
}) {
  const isEn = lang === "en";
  const items = DOCK_ITEMS;

  return (
    <nav
      className="apk-dock apk-chrome md:hidden"
      aria-label={isEn ? "Primary navigation" : "Основная навигация"}
    >
      <div className="apk-dock-panel flex w-full items-stretch gap-0.5 px-1.5 py-1.5">
        {items.map(({ id, icon: Icon, labelRu, labelEn }) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={selected ? "page" : undefined}
              className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[18px] py-1.5 transition-colors cursor-pointer ${
                selected
                  ? "bg-[var(--brand-soft)] text-[var(--brand)]"
                  : "text-muted-foreground active:bg-[var(--brand-soft)]"
              }`}
            >
              <Icon className="h-[19px] w-[19px]" strokeWidth={selected ? 2.1 : 1.8} />
              <span
                className={`max-w-full truncate text-[10.5px] leading-tight ${
                  selected ? "font-semibold text-foreground" : "font-normal"
                }`}
              >
                {isEn ? labelEn : labelRu}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenMenu}
          aria-label={isEn ? "All sections" : "Все разделы"}
          className="flex min-w-0 flex-[0.85] flex-col items-center justify-center gap-0.5 rounded-[18px] py-1.5 text-muted-foreground transition-colors active:bg-[var(--brand-soft)] cursor-pointer"
        >
          <LayoutGrid className="h-[19px] w-[19px]" strokeWidth={1.8} />
          <span className="max-w-full truncate text-[10.5px] font-normal leading-tight">
            {isEn ? "More" : "Ещё"}
          </span>
        </button>
      </div>
    </nav>
  );
}
