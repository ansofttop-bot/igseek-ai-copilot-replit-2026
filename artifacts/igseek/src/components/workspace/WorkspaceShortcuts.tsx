import { useEffect, useRef, useState } from "react";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Zap, Star, X, type LucideIcon } from "lucide-react";

type Action = { icon: LucideIcon; id: string; label: string; run: () => void };
type Props = { uid: string; t: (key: string) => string; actions: Action[]; open: boolean; setOpen: (open: boolean) => void };

export function WorkspaceShortcuts({ uid, t, actions, open, setOpen }: Props) {
  const key = "igseek:workspace-shortcuts:" + uid;
  const [favorite, setFavorite] = useState(() => { try { return localStorage.getItem(key + ":favorite") || ""; } catch { return ""; } });
  const [guide, setGuide] = useState(() => { try { return localStorage.getItem(key + ":guide") !== "seen"; } catch { return true; } });
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "k" || e.defaultPrevented || e.repeat) return;
      if (!open && document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      setOpen(!open);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("igseek:open-quick-actions", onOpen);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("igseek:open-quick-actions", onOpen); };
  }, [open, setOpen]);
  function pin(id: string) {
    setFavorite(id);
    try { localStorage.setItem(key + ":favorite", id); } catch {}
  }
  function dismiss() {
    setGuide(false);
    try { localStorage.setItem(key + ":guide", "seen"); } catch {}
  }
  const pinned = actions.find((a) => a.id === favorite);
  const run = (action: Action) => { setOpen(false); action.run(); };
  return (
    <div className="ig-ux-shortcuts">
      <button ref={trigger} type="button" className="ig-ux-shortcut" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Zap size={16} aria-hidden="true" /><span>{t("Quick actions")}</span><kbd className="hidden md:inline">Ctrl/⌘ K</kbd>
      </button>
      {pinned && <button type="button" className="ig-ux-shortcut" onClick={() => run(pinned)}><Star fill="currentColor" size={15} aria-hidden="true" /><span>{pinned.label}</span></button>}
      {guide && <div className="ig-ux-guide"><div className="flex items-start gap-2"><strong className="flex-1">{t("Make IGseek yours")}</strong><button type="button" onClick={dismiss} aria-label={t("Dismiss")}><X size={15}/></button></div><p>{t("Find tools with Quick actions and pin a favorite.")}</p><button type="button" className="underline text-start" onClick={() => { dismiss(); setOpen(true); }}>{t("Explore tools")}</button></div>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="seek-quick-dialog max-w-md max-h-[90dvh] overflow-y-auto rounded-xl" onCloseAutoFocus={(event) => { if (trigger.current?.getClientRects().length) { event.preventDefault(); trigger.current.focus(); } }}>
          <DialogTitle>{t("Quick actions")}</DialogTitle>
          <DialogDescription>{t("Find tools with Quick actions and pin a favorite.")}</DialogDescription>
          <Command>
            <CommandInput aria-label={t("Search tools")} placeholder={t("Search tools")} />
            <CommandList>
              <CommandEmpty>{t("No tools found")}</CommandEmpty>
              {actions.map((action) => (
                <CommandItem key={action.id} value={action.id + " " + action.label} onSelect={() => run(action)}>
                  <action.icon size={18} aria-hidden="true" />
                  <span>{action.label}</span>
                  {action.id === favorite && <Star size={15} className="ms-auto" fill="currentColor" aria-hidden="true" />}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
          <label className="grid gap-2 text-sm"><span>{t("Pinned tool")}</span><select className="rounded-lg border border-border bg-background p-2" value={favorite} onChange={(e) => pin(e.target.value)}><option value="">{t("None")}</option>{actions.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
        </DialogContent>
      </Dialog>
    </div>
  );
}
