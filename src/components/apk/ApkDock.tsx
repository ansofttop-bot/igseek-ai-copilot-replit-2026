import { Code2, LayoutGrid, Library, MessageSquare, Workflow } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";

export type ApkDockTab = "chat" | "flow" | "library" | "engine" | "saved";

type DockItem = {
  id: ApkDockTab;
  icon: LucideIcon;
  labelRu: string;
  labelEn: string;
};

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
  activeTab: string;
  onSelectTab: (tab: ApkDockTab) => void;
  onOpenMenu: () => void;
  lang?: string;
}) {
  const isEn = lang === "en";

  return (
    <nav
      className="apk-dock apk-chrome ig-mobile-dock md:hidden"
      aria-label={isEn ? "Primary navigation" : "Основная навигация"}
    >
      <div className="apk-dock-panel ig-mobile-dock__panel flex w-full items-stretch gap-1 p-1.5">
        {DOCK_ITEMS.map(({ id, icon: Icon, labelRu, labelEn }) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={selected ? "page" : undefined}
              className={`ig-mobile-dock__btn relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[18px] py-2 transition-transform active:scale-95 cursor-pointer ${
                selected ? "is-active" : ""
              }`}
            >
              {selected && (
                <motion.span
                  layoutId="igseek-mobile-dock-pill"
                  transition={{ type: "spring", stiffness: 460, damping: 34 }}
                  className="ig-mobile-dock__indicator pointer-events-none absolute inset-0 rounded-[18px]"
                />
              )}
              <Icon
                className="relative z-10 h-[18px] w-[18px] transition-transform duration-200"
                strokeWidth={selected ? 2.2 : 1.75}
              />
              <span className="relative z-10 max-w-full truncate text-[10px] tracking-[-0.01em] leading-tight">
                {isEn ? labelEn : labelRu}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenMenu}
          aria-label={isEn ? "All sections" : "Все разделы"}
          className="ig-mobile-dock__btn relative flex min-w-0 flex-[0.88] flex-col items-center justify-center gap-0.5 rounded-[18px] py-2 transition-transform active:scale-95 cursor-pointer"
        >
          <LayoutGrid className="relative z-10 h-[18px] w-[18px]" strokeWidth={1.75} />
          <span className="relative z-10 max-w-full truncate text-[10px] tracking-[-0.01em] leading-tight">
            {isEn ? "More" : "Ещё"}
          </span>
        </button>
      </div>
    </nav>
  );
}
