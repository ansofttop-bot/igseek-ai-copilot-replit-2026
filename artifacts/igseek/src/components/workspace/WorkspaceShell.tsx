import {toolTierBadge} from "@/lib/tool-tier-ui";
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { FREEDOM_PROFILE } from "@/lib/model-choice";
import { ActionMenu, navigateActions, type WorkspaceAction as Action } from "./ActionMenu";
import {
  ArrowLeft,
  ChevronDown,
  ArrowUp,
  AudioLines,
  Bookmark,
  Camera,
  Check,
  ChevronRight,
  CircleHelp,
  CodeXml,
  EllipsisVertical,
  FileCode,
  FolderClosed,
  Globe2,
  HardDriveDownload,
  Image as Photo,
  Library,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  NotebookText,
  Paperclip,
  Plus,
  Search,
  Settings,
  Shapes,
  Square,
  Video,
  Bot,
  X,
  type LucideIcon,
} from "lucide-react";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { useT, useLang, localeFor } from "@/lib/i18n";
import { useAutoResizeTextarea } from "@/hooks/useAutoResizeTextarea";
import { shouldSubmitTextareaOnEnter } from "@/lib/chat-composer-motion";
import { OfflineIndicator } from "@/components/PWAInstallButton";
import { ToolRail } from "./ToolRail";
import { useToolPickerExit } from "./useToolPickerExit";
import { SkillDraftChip } from "./SkillDraftChip";
import { Plug } from "lucide-react";
import { bindLiquidGlassRim } from "@/lib/liquid-glass-rim";
import logo from "@/assets/igseek-logo.png";

export { ActionMenu };

// Only render responsive navigation when it is actually reachable. This
// avoids duplicate accessible names from CSS-hidden navigation/shortcuts.
export function useWorkspaceMedia(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const sync = () => setMatches(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [query]);
  return matches;
}

export type Destination =
  | "chat"
  | "more"
  | "library"
  | "projects"
  | "saved"
  | "engine"
  | "wave"
  | "local"
  | "docs"
  | "skills"
  | "video"
  | "assistant"
  | "plugins"
  | "space"
  | "memory"
  | "settings";
type Go = (target: Destination) => void;
// Shared, static IGseek navigation glyph. The animated fox is exclusive to
// the Assistant header, not its tab icon or any other workspace.
export function AssistantBrandIcon() {
  return <span aria-hidden="true" className="ig-assistant-nav-icon" style={{ maskImage: "url(" + logo + ")" }} />;
}

export function Brand() {
  return (
    <span className="seek-brand">
      <i style={{ maskImage: "url(" + logo + ")" }} />
      <span>
        <b>IG</b>seek
      </span>
    </span>
  );
}

export function Header({
  title,
  identity,
  back,
  menu,
  holdMenu,
  hideNavigation = false,
  wave,
  chooseModel,
  freedomSelected = false,
  actions,
  children,
}: {
  title?: string;
  identity?: ReactNode;
  back?: () => void;
  menu?: () => void;
  holdMenu?: () => void;
  hideNavigation?: boolean;
  wave?: () => void;
  chooseModel?: () => void;
  freedomSelected?: boolean;
  actions?: Action[];
  children?: ReactNode;
}) {
  const t = useT();
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <header className="seek-head">
      {hideNavigation ? <span aria-hidden="true" /> : <button
        className="seek-round"
        data-workspace-menu={!back && menu ? "" : undefined}
        aria-label={t(back ? "Back" : "Menu")}
        onPointerDown={(event) => {
          held.current = false;
          cancel();
          if (!holdMenu || event.button !== 0) return;
          timer.current = window.setTimeout(() => {
            held.current = true;
            holdMenu();
            navigator.vibrate?.(35);
          }, 420);
        }}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onPointerLeave={cancel}
        onContextMenu={holdMenu ? (e) => e.preventDefault() : undefined}
        onClick={(event) => {
          if (!held.current || !event.detail) (back || menu)?.();
          held.current = false;
        }}
      >
        {back ? (
          <ArrowLeft />
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M3 8h18M3 16h12" />
          </svg>
        )}
      </button>}
      {identity ?? (title ? (
        <h1>{title}</h1>
      ) : chooseModel ? (
        <button
          className="seek-model-trigger"
          aria-label={`${freedomSelected ? FREEDOM_PROFILE.name : "IGseek"} · ${t("AI Model")}`}
          onClick={chooseModel}
          aria-haspopup="dialog"
        >
          {freedomSelected ? (
            <span className="seek-brand">
              <span className="ig-freedom-logo" aria-hidden="true" />
              {FREEDOM_PROFILE.shortName}
            </span>
          ) : <Brand />}
          <ChevronDown />
        </button>
      ) : (
        <Brand />
      ))}
      <div className="seek-actions">
        {wave && (
          <button className="seek-wave" aria-label="Wave" title="IGseek Wave" onClick={wave}>
            <AudioLines />
          </button>
        )}
        {actions?.length ? <ActionMenu actions={actions} /> : null}
        {children}
      </div>
    </header>
  );
}

export function SearchField({
  value,
  setValue,
  label,
  onClose,
  autoFocus = false,
  voice = false,
}: {
  value: string;
  setValue: (v: string) => void;
  label: string;
  onClose?: () => void;
  autoFocus?: boolean;
  voice?: boolean;
}) {
  const t = useT();
  const audio = useVoiceInput({ value, onChange: setValue, t, locale: localeFor(useLang()) });
  return (
    <div className="seek-search">
      <Search />
      <input
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label={label}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.defaultPrevented && !e.nativeEvent.isComposing && (value || onClose)) {
            e.preventDefault();
            e.stopPropagation();
            if (value) setValue("");
            else onClose?.();
          }
        }}
        placeholder={label}
      />
      {(value || onClose) && !audio.isRecording && !audio.isTranscribing ? (
        <button
          type="button"
          aria-label={t(value ? "Clear" : "Close")}
          onClick={() => (value ? setValue("") : onClose?.())}
        >
          <X />
        </button>
      ) : voice ? (
        <button
          aria-label={t(audio.isRecording ? "Stop recording" : "Voice input")}
          onClick={() => audio.toggle()}
          disabled={audio.isTranscribing}
        >
          {audio.isTranscribing ? (
            <Loader2 className="animate-spin" />
          ) : audio.isRecording ? (
            <MicOff />
          ) : (
            <Mic />
          )}
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}

type ToolTile = [Destination, string, LucideIcon];
const toolSections: { title: string; tiles: ToolTile[] }[] = [
  { title: "Your workspace", tiles: [
    ["library", "Library", Library], ["projects", "Projects", FolderClosed],
    ["saved", "Saved", Bookmark], ["memory", "Memory", NotebookText],
  ] },
  { title: "Create & explore", tiles: [
    ["assistant", "Assistant", Bot], ["engine", "Engine", CodeXml], ["wave", "Wave", AudioLines],
    ["video", "Video Studio", Video], ["space", "Space", Globe2], ["plugins", "Plugins", Plug], ["skills", "Skills", Shapes],
  ] },
  { title: "Setup & help", tiles: [
    ["local", "Local", HardDriveDownload], ["docs", "Docs", FileCode], ["settings", "Settings", Settings],
  ] },
];
export function More({ go, menu, extra }: { go: Go; menu: () => void; extra?: ReactNode }) {
  const t = useT();
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const sections = toolSections.map(section => ({
    ...section, tiles: section.tiles.filter(([id, label]) => (id + " " + t(label)).toLowerCase().includes(query)),
  })).filter(section => section.tiles.length);
  return (
    <>
      <Header title={t("More")} menu={menu}>
        <button aria-label={t("Settings")} onClick={() => go("settings")}>
          <Settings />
        </button>
      </Header>
      <div className="seek-scroll">
        <div className="seek-directory">
          {sections.map(({title, tiles}) => <section key={title}>
            <h2>{t(title)}</h2>
            <div className="seek-grid">
              {tiles.map(([id, label, Icon]) => <button key={id} type="button" data-destination={id} onClick={() => go(id)}>
                <span className="seek-tile-icon">{id === "assistant" ? <AssistantBrandIcon /> : <Icon aria-hidden="true" />}</span>
                <span>{t(label)}</span>
                <ChevronRight aria-hidden="true" />
              </button>)}
            </div>
          </section>)}
          {!sections.length && <p role="status" className="seek-muted">{t("No tools found")}</p>}
        </div>
        {!q && extra}
      </div>
      <SearchField voice value={q} setValue={setQ} label={t("Search")} />
    </>
  );
}

export { Welcome } from "./Welcome";

type ComposerProps = {
  /** Opt-in action slot for the Assistant page; other workspaces keep their original composer. */
  assistant?: { attachment: ReactNode; displayName?: string };
  value: string;
  change: (text: string) => void;
  field: RefObject<HTMLTextAreaElement | null>;
  send: () => void;
  mic: () => void;
  recording?: boolean;
  transcribing?: boolean;
  busy?: boolean;
  stop?: () => void;
  disabled?: boolean;
  model: string;
  choose: () => void;
  plugins: Action[];
  extraPlugins?: Action[];
  admit?: (feature:string)=>boolean;
  shortcuts?: Action[];
  compactShortcuts?: boolean;
  /** Without an attachment handler the plus button opens the available tools directly. */
  attach?: (source: "camera" | "photo" | "files") => void;
  expand?: () => void;
  tray?: ReactNode;
  research?: boolean;
  researchAllowed?:boolean;
};
export function Composer({
  assistant,
  value,
  change,
  field,
  send,
  mic,
  recording,
  transcribing,
  busy,
  stop,
  disabled,
  model,
  choose,
  plugins,
  extraPlugins,
  admit,
  shortcuts,
  compactShortcuts,
  attach,
  expand,
  tray,
  research,
  researchAllowed=true,
}: ComposerProps) {
  const t = useT();
  const [menu, setMenu] = useState<"attach" | "plugins" | null>(null);
  const [fromAttachments, setFromAttachments] = useState(false);
  const [focus, setFocus] = useState(false);
  const root = useRef<HTMLFormElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const openedFromMore = useRef(false);
  const restoreMoreFocus = useRef(false);
  const picker = useRef<HTMLDivElement>(null);
  const pickerId = useId();
  const {visibleMenu, clearExit} = useToolPickerExit(menu, root);
  const composing = useRef(false);
  const assistantMode = Boolean(assistant);
  useEffect(() => {
    const chat = root.current?.closest<HTMLElement>('.seek-shell[data-page="chat"]');
    return chat && !assistantMode ? bindLiquidGlassRim(chat) : undefined;
  }, [assistantMode]);
  const assistantName = assistant?.displayName;
  const inputPlaceholder = busy ? t("Add") : assistantName
    ? t("Ask IGseek").replace("IGseek", () => assistantName) : t("Ask IGseek");
  const focusPickerOnOpen = useRef(false);
  const focusChoice = () => picker.current?.querySelector<HTMLButtonElement>(".seek-option button:enabled")?.focus({ preventScroll: true });
  useEffect(() => {
    if (menu && focusPickerOnOpen.current) {
      focusPickerOnOpen.current = false;
      if (menu === "attach" && fromAttachments) {
        const disclosure = picker.current?.querySelector<HTMLButtonElement>("[data-disclosure]");
        disclosure?.focus({ preventScroll: true });
        disclosure?.scrollIntoView({ block: "nearest", inline: "nearest" });
        setFromAttachments(false);
      } else focusChoice();
    }
  }, [menu, fromAttachments]);
  useEffect(() => {
    if (!menu) setFromAttachments(false);
    if (!menu && restoreMoreFocus.current) {
      restoreMoreFocus.current = false;
      (moreTrigger.current || trigger.current)?.focus({ preventScroll: true });
    }
  }, [menu]);
  const [deep, setDeep] = useState(() => {
    try {
      return research && researchAllowed && localStorage.getItem("igseek:deep_research_enabled") === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!research) return;
    const update = (e: Event) => setDeep((e as CustomEvent<boolean>).detail);
    window.addEventListener("igseek:research-change", update);
    return () => window.removeEventListener("igseek:research-change", update);
  }, [research]);
  const typed = value.startsWith("@");
  const [showExtras, setShowExtras] = useState(false);
  useEffect(() => {
    if (menu !== "plugins") setShowExtras(false);
  }, [menu]);
  const allPlugins = extraPlugins ? [...plugins, ...extraPlugins] : plugins;
  // Keep enabled modes in reach so they can be switched off with one tap.
  const visiblePlugins = !extraPlugins || showExtras || typed ? allPlugins
    : [...plugins, ...extraPlugins.filter(item => item.selected)];
  const expanded = !!(
    value ||
    tray ||
    focus ||
    deep ||
    menu === "plugins" ||
    allPlugins.some((p) => p.selected)
  );
  const sync = useAutoResizeTextarea(field, value, {
    maxHeightPx: 164,
    minCapPx: 70,
    maxViewportFraction: 0.32,
    deps: [expanded],
  });
  useEffect(() => {
    if (!menu) return;
    const dismiss = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) { openedFromMore.current = false; setMenu(null); }
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (root.current?.contains(document.activeElement)) {
          e.preventDefault();
          if (document.activeElement !== field.current) {
            if (openedFromMore.current) restoreMoreFocus.current = true;
            else if (menu === "plugins" && typed && !fromAttachments) field.current?.focus({ preventScroll: true });
            else trigger.current?.focus({ preventScroll: true });
          }
        }
        openedFromMore.current = false;
        setMenu(null);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [menu, field, typed, fromAttachments]);
  const openPlugins = () => {
    setFromAttachments(true);
    focusPickerOnOpen.current = true;
    setMenu("plugins");
  };
  const run = (action: () => void) => {
    openedFromMore.current = false;
    if (picker.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
    setMenu(null);
    if (menu === "plugins" && typed) change(value.slice(1));
    action();
  };
  const options: Action[] = attach ? [
    { icon: Camera, label: t("Camera"), run: () => attach("camera") },
    { icon: Photo, label: t("Photo"), run: () => attach("photo") },
    { icon: Paperclip, label: t("Files"), run: () => attach("files") },
    { icon: Shapes, label: t("Plugins"), run: openPlugins },
  ] : [];
  const submit = () => {
    if (!composing.current && !busy && !disabled && (value.trim() || tray)) {
      setMenu(null);
      send();
    }
  };
  const narrow = useWorkspaceMedia("(max-width: 600px)");
  const allChips = [...(shortcuts ?? []), ...plugins.filter((item) => item.chip)];
  const compact = !!compactShortcuts && narrow;
  const visibleChips = compact ? allChips.slice(0, 3) : allChips;
  const activeTools = [deep && researchAllowed && t("Deep Research"), ...allPlugins.filter((item) => item.selected).map((item) => item.label)]
    .filter(Boolean).join(" · ");
  const chips = shortcuts && !busy && !value && !tray && !focus && !menu && (
    <ToolRail compact={compact} label={t("Tools")}>
      {visibleChips.map(
        ({ icon: Icon, label, chip, run, selected, disabled, feature }) => (
          <button
            type="button"
            key={label}
            onClick={() => {if(!feature || !admit || admit(feature))run();}}
            aria-pressed={selected}
            disabled={disabled}
            title={label}
          >
            {selected ? <Check aria-hidden="true" /> : <Icon aria-hidden="true" />}
            <span>{typeof chip === "string" ? chip : label}</span>
            {toolTierBadge(feature) && <small className="ig-minimum-plan">{toolTierBadge(feature)}</small>}
          </button>
        ),
      )}
      {compact && allChips.length > visibleChips.length && (
        <button ref={moreTrigger} type="button" className="ig-chat-more-tools" aria-label={t("More") + " · " + t("Tools")}
          title={t("More") + " · " + t("Tools")} onClick={() => {
            openedFromMore.current = true;
            focusPickerOnOpen.current = true;
            setMenu("plugins");
          }}>
          <EllipsisVertical aria-hidden="true" />
        </button>
      )}
    </ToolRail>
  );
  return (
    <>
      <OfflineIndicator inline />
      {chips}
      <form
        ref={root}
        onPointerDown={(e) => {
          if (document.activeElement === field.current && (e.target as Element).closest("button"))
            e.preventDefault();
        }}
        className="seek-compose"
        data-assistant-composer={assistant ? "" : undefined}
        data-expanded={!!assistant || expanded}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {visibleMenu && (
          <div
            ref={picker}
            id={menu ? pickerId : undefined}
            inert={!menu}
            aria-hidden={!menu || undefined}
            data-exiting={!menu || undefined}
            onAnimationEnd={event => { if (event.target === event.currentTarget && !menu) clearExit(); }}
            onBlur={event => {
              if (event.relatedTarget instanceof Node && !root.current?.contains(event.relatedTarget)) setMenu(null);
            }}
            onKeyDown={menu ? navigateActions : undefined}
            className={"seek-picker seek-" + visibleMenu}
            role="group"
            aria-label={t(visibleMenu === "attach" ? "Attachments" : assistant ? "Tools" : "Plugins")}
          >
            {visibleMenu === "attach" && <header className="seek-picker-title ig-tools-attach-title"><h2>{t("Attachments")}</h2></header>}
            {visibleMenu === "plugins" && (
              <header className="seek-picker-title">
                {fromAttachments && <button type="button" aria-label={t("Back")} onClick={() => {
                  focusPickerOnOpen.current = true;
                  setMenu("attach");
                }}><ArrowLeft aria-hidden="true" /></button>}
                <h2>{t(assistant ? "Tools" : "Plugins")}</h2>
              </header>
            )}
            <div className="seek-picker-items" key={visibleMenu}>
              {(visibleMenu === "attach" ? options : visiblePlugins).map(
                ({ icon: Icon, label, run: action, selected, disabled, divider, feature }, i) => (
                  <div className="seek-option" key={label}>
                    {menu === "plugins" && i === 1 && research && (
                      <div
                        data-research-menu
                        onClick={() => {
                          run(() => {});
                        }}
                      />
                    )}
                    {(divider || action === openPlugins) && <hr className="seek-menu-divider" />}
                    <button
                      type="button"
                      data-disclosure={action === openPlugins || undefined}
                      disabled={disabled}
                      aria-pressed={selected}
                      onClick={() => {
                        if (feature && admit && !admit(feature)) { setMenu(null);return; }
                        run(action);
                      }}
                    >
                      <Icon aria-hidden="true" />
                      <span>{label}</span>
                      {toolTierBadge(feature) && <small className="ig-minimum-plan">{toolTierBadge(feature)}</small>}
                      {action === openPlugins && <ChevronRight aria-hidden="true" />}
                      {selected && <Check aria-hidden="true" />}
                    </button>
                  </div>
                ),
              )}
              {visibleMenu === "plugins" && visiblePlugins.length < allPlugins.length && (
                <div className="seek-option">
                  <button type="button" data-more-plugins="" onClick={() => {
                    setShowExtras(true);
                    requestAnimationFrame(() => {
                      const first = picker.current?.querySelectorAll<HTMLButtonElement>(".seek-option > button")[plugins.length];
                      first?.focus({ preventScroll: true });
                      first?.scrollIntoView({ block: "nearest" });
                    });
                  }}>
                    <EllipsisVertical aria-hidden="true" />
                    <span>{t("More")}</span>
                    <ChevronDown aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
        {tray}
        <SkillDraftChip draft={value} onChange={change} t={t} />
        <textarea
          ref={field}
          rows={1}
          enterKeyHint="enter"
          aria-label={t("Message text")}
          placeholder={inputPlaceholder}
          value={value}
          onInput={sync}
          onFocus={() => {
            setFocus(true);
            if (menu === "attach") setMenu(null);
          }}
          onBlur={() => { composing.current = false; setFocus(false); }}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; }}
          onChange={(e) => {
            const s = e.target.value;
            change(s);
            setFromAttachments(false);
            setMenu(s === "@" ? "plugins" : null);
          }}
          onKeyDown={(e) => {
            if (menu && e.key === "ArrowDown" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              focusChoice();
              return;
            }
            if (shouldSubmitTextareaOnEnter(e.nativeEvent, e.currentTarget, composing.current)) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button
          type="button"
          ref={trigger}
          className="seek-plus"
          aria-label={t(attach ? "Attachments" : "Tools")}
          aria-expanded={!!menu}
          aria-controls={menu ? pickerId : undefined}
          onClick={event => {
            openedFromMore.current = false;
            focusPickerOnOpen.current = !menu && (assistantMode || event.detail === 0);
            setMenu(menu ? null : attach ? "attach" : "plugins");
          }}
        >
          <Plus />
        </button>
        {assistant?.attachment}
        {(assistant || expanded) && (
          <button type="button" className="seek-model" onClick={choose} aria-haspopup="dialog"
            title={[t("AI Model"), model, activeTools].filter(Boolean).join(" · ")}>
            <strong>{model}</strong>
            <ChevronDown size={14} />
            <span>{activeTools}</span>
          </button>
        )}
        {expand && value.length > 100 && (
          <button type="button" className="seek-expand" onClick={expand} aria-label={t("Full text")}>
            <Maximize2 size={18} />
          </button>
        )}
        <button
          type="button"
          className="seek-mic"
          aria-label={t(assistant && transcribing ? "Transcribing…" : recording ? "Stop recording" : "Voice input")}
          onClick={mic}
          disabled={transcribing}
          aria-pressed={!!recording}
        >
          {transcribing ? <Loader2 className="animate-spin" /> : recording ? <MicOff /> : <Mic />}
        </button>
        {assistant && <span className="ig-compose-voice-status" role="status">{recording ? t("Listening to you...") : transcribing ? t("Transcribing…") : ""}</span>}
        {busy ? (
          <button type="button" className="seek-send" aria-label={t("Stop")} onClick={stop}>
            <Square size={14} fill="currentColor" />
          </button>
        ) : value.trim() || tray ? (
          <button type="submit" className="seek-send" disabled={disabled} aria-label={t("Send")}>
            <ArrowUp size={21} />
          </button>
        ) : null}
      </form>
    </>
  );
}

export type Setting = {
  label: string;
  icon: LucideIcon;
  detail?: string;
  hint?: string;
  keywords?: string;
  run: () => void;
  accent?: boolean;
};
export function SettingsView({
  open,
  section = "settings",
  title,
  suspended = false,
  groups,
  close,
  info,
}: {
  open: boolean;
  section?: string;
  title?: string;
  suspended?: boolean;
  groups: Setting[][];
  close: () => void;
  info: () => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  useEffect(() => { if (!open) setQuery(""); }, [open]);
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={open && !suspended} onOpenChange={(next) => { if (!next) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="seek-shade seek-settings-shade" />
        <Dialog.Content
          className="seek-settings"
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (document.activeElement !== document.body || document.querySelector('[role="dialog"][data-state="open"]')) return;
            // A drawer's Settings button disappears; return to its surviving Menu button.
            const previous = opener.current;
            const target = previous?.isConnected && previous !== document.body && !previous.closest('[data-state="closed"]')
              ? previous : document.querySelector<HTMLElement>('.seek-shell [data-workspace-menu]');
            target?.focus({ preventScroll: true });
          }}
        >
          <Dialog.Title className="sr-only">{title ?? t("Settings")}</Dialog.Title>
          <Header title={title ?? t("Settings")} back={close}>
            <button aria-label={t("Help")} onClick={info}><CircleHelp /></button>
          </Header>
          <SettingsRows key={section} groups={groups} search={section === "settings" ? [query, setQuery] : undefined} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SettingsRows({ groups, search }: { groups: Setting[][]; search?: [string, (value: string) => void] }) {
  const t = useT();
  const localSearch = useState("");
  const [q, setQ] = search ?? localSearch;
  const filtered = groups
    .map((group) =>
      group.filter((item) =>
        [item.label, item.hint, item.detail, item.keywords].join(" ").toLowerCase().includes(q.trim().toLowerCase()),
      ),
    )
    .filter((g) => g.length);
  return (
    <>
      <div className="seek-scroll">
        {filtered.map((group) => (
          <section key={group[0].label}>
            {group.map(({ icon: Icon, label, detail, hint, run, accent }) => (
              <button key={label} data-accent={accent} onClick={run}>
                <Icon />
                <span>
                  {label}
                  {hint && <small>{hint}</small>}
                </span>
                {detail && <em>{detail}</em>}
                <ChevronRight />
              </button>
            ))}
          </section>
        ))}
        {!filtered.length && <p className="seek-muted">{t("No results")}</p>}
      </div>
      <SearchField value={q} setValue={setQ} label={t("Search settings")} />
    </>
  );
}
