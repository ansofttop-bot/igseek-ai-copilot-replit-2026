import { useEffect, useRef, useState } from "react";
import { Check, Moon, Palette, Sun, X } from "lucide-react";
import {
  ACCENT_PRESETS,
  applyAccent,
  applyCustomAccentHex,
  getStoredAccent,
  getStoredCustomAccentHex,
  useTheme,
  type AccentId,
} from "@/lib/theme";

/**
 * Free, universal color & theme switcher mounted at the app root.
 * Positioned in the top-right below the header so it never overlaps the composer or sidebar.
 */
export function AccentColorPicker() {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useTheme();
  const [accent, setAccentState] = useState<AccentId>(() => getStoredAccent());
  const [customHex, setCustomHex] = useState<string>(() => getStoredCustomAccentHex());
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onAccentChange = (e: Event) => {
      const detail = (e as CustomEvent<AccentId>).detail;
      setAccentState(detail || getStoredAccent());
      setCustomHex(getStoredCustomAccentHex());
    };
    window.addEventListener("igseek:accent-change", onAccentChange);
    return () => window.removeEventListener("igseek:accent-change", onAccentChange);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutsideClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutsideClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleSelectPreset = (id: Exclude<AccentId, "custom">) => {
    setAccentState(id);
    applyAccent(id, theme);
  };

  const handleCustomHexChange = (hex: string) => {
    setCustomHex(hex);
    setAccentState("custom");
    applyCustomAccentHex(hex, theme);
  };

  return (
    <div ref={panelRef} className="fixed top-[62px] right-3 z-30 flex flex-col items-end gap-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Цвета и тема"
        aria-label="Цвета и тема"
        className="flex h-9 w-9 items-center justify-center rounded-full border border-border/80 bg-background/90 text-foreground shadow-md backdrop-blur-md transition-all hover:scale-105 hover:border-[var(--brand)] cursor-pointer"
      >
        <Palette className="h-4 w-4 text-[var(--brand)]" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Color & Theme Picker"
          className="w-64 rounded-2xl border border-border/80 bg-background/95 p-3.5 shadow-xl backdrop-blur-xl animate-in fade-in slide-in-from-top-2 duration-150"
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground">Цвета и тема</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
              className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-xl bg-muted/60 p-1">
            <button
              type="button"
              onClick={() => setTheme("light")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium transition-all cursor-pointer ${
                theme === "light"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Светлая
            </button>
            <button
              type="button"
              onClick={() => setTheme("dark")}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium transition-all cursor-pointer ${
                theme === "dark"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Тёмная
            </button>
          </div>

          <div className="grid grid-cols-5 gap-2 mb-3">
            {ACCENT_PRESETS.map((preset) => {
              const active = accent === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.name}
                  aria-label={preset.name}
                  onClick={() => handleSelectPreset(preset.id)}
                  style={{ background: preset.swatch }}
                  className={`relative flex h-8 w-8 items-center justify-center rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                    active ? "ring-2 ring-offset-2 ring-foreground/80 ring-offset-background scale-105" : "border-white/20"
                  }`}
                >
                  {active && <Check className="h-3.5 w-3.5 text-white drop-shadow" />}
                </button>
              );
            })}
          </div>

          <label className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/40 px-2.5 py-2 text-[11px] text-foreground cursor-pointer hover:bg-muted/70 transition-colors">
            <span className="font-medium">Свой цвет (HEX)</span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase text-muted-foreground">{customHex}</span>
              <input
                type="color"
                value={customHex}
                onChange={(e) => handleCustomHexChange(e.target.value)}
                aria-label="Custom accent color"
                className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
              />
            </div>
          </label>
        </div>
      )}
    </div>
  );
}
