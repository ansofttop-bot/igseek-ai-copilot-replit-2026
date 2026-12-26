import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowLeft,
  ArrowUpRight,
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
import { OfflineIndicator } from "@/components/PWAInstallButton";
import { SkillDraftChip } from "./SkillDraftChip";
import { Plug } from "lucide-react";
import logo from "@/assets/igseek-logo.png";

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
type Action = {
  label: string;
  icon: LucideIcon;
  run: () => void;
  selected?: boolean;
  chip?: true | string;
  disabled?: boolean;
  spacePublish?: "chat";
};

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
          aria-label={t("AI Model")}
          onClick={chooseModel}
          aria-haspopup="dialog"
        >
          <Brand />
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

export function ActionMenu({ actions, label }: { actions: Action[]; label?: string }) {
  const t = useT();
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={label ?? t("More")}>
        <EllipsisVertical />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="seek-menu" align="end" sideOffset={8} collisionPadding={14}>
          {actions.map(({ label, icon: Icon, run, selected, disabled, spacePublish }) => (
            <Popover.Close key={label} data-space-publish={spacePublish} disabled={disabled} onClick={run}>
              <Icon />
              {label}
              {selected && <Check />}
            </Popover.Close>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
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
                <ArrowUpRight aria-hidden="true" />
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
  shortcuts?: Action[];
  compactShortcuts?: boolean;
  /** Without an attachment handler the plus button opens the available tools directly. */
  attach?: (source: "camera" | "photo" | "files") => void;
  expand?: () => void;
  tray?: ReactNode;
  research?: boolean;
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
  shortcuts,
  compactShortcuts,
  attach,
  expand,
  tray,
  research,
}: ComposerProps) {
  const t = useT();
  const [menu, setMenu] = useState<"attach" | "plugins" | null>(null);
  const [focus, setFocus] = useState(false);
  const root = useRef<HTMLFormElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const openedFromMore = useRef(false);
  const restoreMoreFocus = useRef(false);
  const picker = useRef<HTMLDivElement>(null);
  const pickerId = useId();
  const composing = useRef(false);
  const assistantMode = Boolean(assistant);
  const assistantName = assistant?.displayName;
  const inputPlaceholder = busy ? t("Add") : assistantName
    ? t("Ask IGseek").replace("IGseek", () => assistantName) : t("Ask IGseek");
  const focusPickerOnOpen = useRef(false);
  const focusChoice = () => picker.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  useEffect(() => {
    if (menu && focusPickerOnOpen.current) {
      focusPickerOnOpen.current = false;
      focusChoice();
    }
  }, [menu]);
  useEffect(() => {
    if (!menu && restoreMoreFocus.current) {
      restoreMoreFocus.current = false;
      (moreTrigger.current || trigger.current)?.focus({ preventScroll: true });
    }
  }, [menu]);
  const [deep, setDeep] = useState(() => {
    try {
      return research && localStorage.getItem("igseek:deep_research_enabled") === "1";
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
  const expanded = !!(
    value ||
    tray ||
    focus ||
    deep ||
    menu === "plugins" ||
    plugins.some((p) => p.selected)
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
  }, [menu, field]);
  const openPlugins = () => {
    openedFromMore.current = false;
    field.current?.focus();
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
  const chips = shortcuts && !busy && !value && !tray && !focus && !menu && (
    <div
      className="seek-chips"
      data-compact={compact || undefined}
      role="group"
      aria-label={t("Tools")}
      onWheel={({ currentTarget, deltaX, deltaY, ctrlKey }) => {
        if (!deltaX && !ctrlKey)
          currentTarget.scrollLeft += deltaY * (currentTarget.matches(":dir(rtl)") ? -1 : 1);
      }}
    >
      {visibleChips.map(
        ({ icon: Icon, label, chip, run, selected, disabled }) => (
          <button
            type="button"
            key={label}
            onClick={run}
            aria-pressed={selected}
            disabled={disabled}
            title={label}
          >
            <Icon aria-hidden="true" />
            <span>{typeof chip === "string" ? chip : label}</span>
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
    </div>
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
        {menu && (
          <div
            ref={picker}
            id={pickerId}
            onBlur={assistant ? event => {
              if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== trigger.current) setMenu(null);
            } : undefined}
            onKeyDown={event => {
              const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
              const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
              if (!buttons.length || at < 0) return;
              const key = event.key;
              if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
              event.preventDefault();
              const i = key === "Home" ? 0 : key === "End" ? buttons.length - 1 : (at + (key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length;
              buttons[i].focus();
            }}
            className={"seek-picker seek-" + menu}
            role="group"
            aria-label={t(menu === "attach" ? "Attachments" : assistant ? "Tools" : "Plugins")}
          >
            {menu === "plugins" && <h2>{t(assistant ? "Tools" : "Plugins")}</h2>}
            {(menu === "attach" ? options : plugins).map(
              ({ icon: Icon, label, run: action, selected, disabled }, i) => (
                <div className="seek-option" key={label}>
                  {menu === "plugins" && i === 1 && research && (
                    <div
                      data-research-menu
                      onClick={() => {
                        run(() => {});
                      }}
                    />
                  )}
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={selected}
                    onClick={() => run(action)}
                  >
                    <span>
                      <Icon />
                    </span>
                    {label}
                    {selected && <Check size={18} />}
                  </button>
                </div>
              ),
            )}
          </div>
        )}
        {tray}
        <SkillDraftChip draft={value} onChange={change} t={t} />
        <textarea
          ref={field}
          rows={1}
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
            setMenu(s === "@" ? "plugins" : null);
          }}
          onKeyDown={(e) => {
            if (menu && e.key === "ArrowDown" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              focusChoice();
              return;
            }
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229 && !composing.current &&
              !navigator.maxTouchPoints &&
              !matchMedia("(pointer: coarse)").matches
            ) {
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
          <button type="button" className="seek-model" onClick={choose} title={t("AI Model")}>
            <strong>{model}</strong>
            <ChevronDown size={14} />
            <span>
              {[deep && t("Deep Research"), ...plugins.filter((p) => p.selected).map((p) => p.label)]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </button>
        )}
        {expand && value.length > 100 && (
          <button type="button" onClick={expand} aria-label={t("Full text")}>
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
  run: () => void;
  accent?: boolean;
};
export function SettingsView({
  open,
  section = "settings",
  groups,
  close,
  info,
}: {
  open: boolean;
  section?: string;
  groups: Setting[][];
  close: () => void;
  info: () => void;
}) {
  const t = useT();
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) close(); }}>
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
          <Dialog.Title className="sr-only">{t("Settings")}</Dialog.Title>
          <Header title={t("Settings")} back={close}>
            <button aria-label={t("Help")} onClick={info}><CircleHelp /></button>
          </Header>
          <SettingsRows key={section} groups={groups} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SettingsRows({ groups }: { groups: Setting[][] }) {
  const t = useT();
  const [q, setQ] = useState("");
  const filtered = groups
    .map((group) =>
      group.filter((item) =>
        [item.label, item.hint, item.detail].join(" ").toLowerCase().includes(q.trim().toLowerCase()),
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
