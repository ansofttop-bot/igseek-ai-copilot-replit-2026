import { Moon, Sun } from "lucide-react";
import { motion } from "motion/react";
import { useTheme } from "@/lib/theme";

/**
 * Minimal dual-theme switcher (Dark Obsidian-Red / Light Monochrome).
 * Shown subtly on desktop corner; hidden on mobile to keep the mobile canvas & dock uncluttered.
 */
export function AccentColorPicker() {
  const [theme, setTheme] = useTheme();
  const isDark = theme === "dark";

  return (
    <div
      className="ig-theme-picker fixed bottom-4 right-4 z-30 hidden md:flex items-center rounded-full border border-border/80 bg-background/85 p-1 shadow-[0_8px_28px_-12px_rgba(0,0,0,0.45)] backdrop-blur-xl"
      role="group"
      aria-label="Theme switcher"
    >
      <button
        type="button"
        onClick={() => setTheme("light")}
        title="Светлая тема (Бело-чёрная)"
        aria-label="Светлая тема"
        aria-pressed={!isDark}
        className={`relative flex h-7 w-7 items-center justify-center rounded-full transition-colors cursor-pointer ${
          !isDark ? "text-white" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        {!isDark && (
          <motion.span
            layoutId="igseek-root-theme-pill"
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="absolute inset-0 rounded-full bg-[#09090b] shadow-sm"
          />
        )}
        <Sun className="relative z-10 h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={() => setTheme("dark")}
        title="Тёмная тема (Красно-чёрная)"
        aria-label="Тёмная тема"
        aria-pressed={isDark}
        className={`relative flex h-7 w-7 items-center justify-center rounded-full transition-colors cursor-pointer ${
          isDark ? "text-white" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        {isDark && (
          <motion.span
            layoutId="igseek-root-theme-pill"
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="absolute inset-0 rounded-full bg-[#e52430] shadow-[0_0_14px_rgba(229,36,48,0.55)]"
          />
        )}
        <Moon className="relative z-10 h-3.5 w-3.5" />
      </button>
    </div>
  );
}
