import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowLeft,
  ArrowUp,
  AudioLines,
  Bookmark,
  Bot,
  Camera,
  Check,
  ChevronRight,
  CircleHelp,
  CodeXml,
  EllipsisVertical,
  FileCode,
  FolderClosed,
  HardDriveDownload,
  House,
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
  SquarePen,
  Video,
  Workflow,
  X,
  type LucideIcon,
} from "lucide-react";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { useT, useLang, localeFor } from "@/lib/i18n";
import { useAutoResizeTextarea } from "@/hooks/useAutoResizeTextarea";
import { SkillDraftChip } from "./SkillDraftChip";
import logo from "@/assets/igseek-logo.png";

export type Destination =
  | "chat"
  | "flow"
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
  | "memory"
  | "settings";
type Go = (target: Destination) => void;
type Action = {
  label: string;
  icon: LucideIcon;
  run: () => void;
  selected?: boolean;
  disabled?: boolean;
  color?: string;
};
type Area = "chat" | "flow" | "more";

export function Brand() {
  return (
    <span className="seek-brand">
      <i style={{ maskImage: "url(" + logo + ")" }} />
      IGseek
    </span>
  );
}

export function Header({
  title,
  back,
  menu,
  wave,
  actions,
  children,
}: {
  title?: string;
  back?: () => void;
  menu?: () => void;
  wave?: () => void;
  actions?: Action[];
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <header className="seek-head">
      <button className="seek-round" aria-label={t(back ? "Back" : "Menu")} onClick={back || menu}>
        {back ? (
          <ArrowLeft />
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M3 8h18M3 16h12" />
          </svg>
        )}
      </button>
      {title ? <h1>{title}</h1> : <Brand />}
      <div className="seek-actions">
        {wave && (
          <button aria-label="Wave" title="IGseek Wave" onClick={wave}>
            <AudioLines />
          </button>
        )}
        {actions?.length ? <ActionMenu actions={actions} /> : null}
        {children}
      </div>
    </header>
  );
}

export function ActionMenu({ actions }: { actions: Action[] }) {
  const t = useT();
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={t("More")}>
        <EllipsisVertical />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="seek-menu" align="end" sideOffset={8} collisionPadding={14}>
          {actions.map(({ label, icon: Icon, run, selected, disabled }) => (
            <Popover.Close key={label} disabled={disabled} onClick={run}>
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

function GridIcon({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" fill={active ? "currentColor" : "none"}>
      {[7, 17].flatMap((x) => [7, 17].map((y) => <circle key={x * 100 + y} cx={x} cy={y} r={3.5} />))}
    </svg>
  );
}

export function Dock({ active, go }: { active: Area; go: Go }) {
  const t = useT();
  return (
    <nav className="seek-dock" aria-label={t("Workspace navigation")}>
      {(["chat", "flow", "more"] as const).map((id, i) => (
        <button
          key={id}
          title={t(["Home", "Flow", "More"][i])}
          aria-label={t(["Home", "Flow", "More"][i])}
          aria-current={active === id ? "page" : undefined}
          onClick={() => go(id)}
        >
          {i === 0 ? (
            <House fill={active === id ? "currentColor" : "none"} />
          ) : i === 1 ? (
            <Workflow />
          ) : (
            <GridIcon active={active === id} />
          )}
        </button>
      ))}
    </nav>
  );
}

export function Drawer({
  open,
  close,
  go,
  newChat,
  children,
  query,
  setQuery,
}: {
  open: boolean;
  close: () => void;
  go: Go;
  newChat: () => void;
  children: ReactNode;
  query: string;
  setQuery: (s: string) => void;
}) {
  const t = useT();
  const [search, setSearch] = useState(false);
  const leave = () => {
    setSearch(false);
    setQuery("");
    close();
  };
  useEffect(() => {
    if (!open) setSearch(false);
  }, [open]);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) leave();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="seek-shade" />
        <Dialog.Content className="seek-drawer" aria-describedby={undefined}>
          <Dialog.Title className="sr-only">{t("Workspace navigation")}</Dialog.Title>
          <div className="seek-drawer-body">
            <Dialog.Close className="seek-dismiss" aria-label={t("Close")}>
              <X size={21} />
            </Dialog.Close>
            <nav>
              {(["chat", "flow", "more"] as const).map((id, i) => (
                <button
                  key={id}
                  onClick={() => {
                    leave();
                    go(id);
                  }}
                >
                  {i === 0 ? <House /> : i === 1 ? <Workflow /> : <GridIcon active={false} />}
                  {t(["Home", "Flow", "More"][i])}
                </button>
              ))}
            </nav>
            <h2>{t("Chats")}</h2>
            {children}
          </div>
          <div className="seek-drawer-foot">
            {search ? (
              <SearchField
                autoFocus
                value={query}
                setValue={setQuery}
                label={t("Search chats")}
                onClose={() => {
                  setSearch(false);
                  setQuery("");
                }}
              />
            ) : (
              <>
                <button
                  className="seek-primary"
                  onClick={() => {
                    leave();
                    newChat();
                  }}
                >
                  <SquarePen />
                  {t("New chat")}
                </button>
                <div className="seek-actions">
                  <button aria-label={t("Search chats")} onClick={() => setSearch(true)}>
                    <Search />
                  </button>
                  <button
                    aria-label={t("Settings")}
                    onClick={() => {
                      leave();
                      go("settings");
                    }}
                  >
                    <Settings />
                  </button>
                </div>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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
        placeholder={label}
      />
      {value || onClose ? (
        <button type="button" aria-label={t("Close")} onClick={() => (value ? setValue("") : onClose?.())}>
          <X />
        </button>
      ) : voice ? (
        <button aria-label={t("Voice input")} onClick={() => audio.toggle()} disabled={audio.isTranscribing}>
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

const features: [Destination, string, LucideIcon, string][] = [
  ["library", "Library", Library, "#ffd954"],
  ["projects", "Projects", FolderClosed, "#61cbff"],
  ["video", "Video Studio", Video, "#48c4ff"],
  ["saved", "Saved", Bookmark, "#ac77ff"],
  ["engine", "Engine", CodeXml, "#79a1ff"],
  ["skills", "Skills", Shapes, "#5bd5bd"],
  ["memory", "Memory", NotebookText, "#b283ff"],
  ["assistant", "Assistant", Bot, "#4bb7ff"],
  ["local", "Local", HardDriveDownload, "#74e3be"],
  ["docs", "Docs", FileCode, "#ffc365"],
  ["wave", "Wave", AudioLines, "#71c6ff"],
  ["settings", "Settings", Settings, "#bda3fa"],
];
export function More({ go, menu, extra }: { go: Go; menu: () => void; extra?: ReactNode }) {
  const t = useT();
  const [q, setQ] = useState("");
  const items = features.filter(([id, label]) =>
    (id + " " + t(label)).toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <Header title={t("More")} menu={menu}>
        <button aria-label={t("Settings")} onClick={() => go("settings")}>
          <Settings />
        </button>
      </Header>
      <div className="seek-scroll">
        <div className="seek-grid">
          {items.map(([id, label, Icon, color]) => (
            <button key={id} onClick={() => go(id)}>
              {t(label)}
              <Icon
                color={color}
                fill={id === "projects" || id === "saved" ? color : "none"}
                strokeWidth={2.25}
              />
            </button>
          ))}
        </div>
        {!items.length && <p className="seek-muted">{t("No tools found")}</p>}
        {!q && extra}
      </div>
      <SearchField voice value={q} setValue={setQ} label={t("Search")} />
    </>
  );
}

export function Welcome({
  onPick,
  show = true,
  example,
}: {
  onPick: (s: string) => void;
  show?: boolean;
  example?: { title: string; text: string };
}) {
  const t = useT(),
    lang = useLang();
  const day = new Date().getDay();
  const greetings = [
    "Хорошего воскресенья!",
    "Хорошего понедельника!",
    "Хорошего вторника!",
    "Хорошей среды!",
    "Хорошего четверга!",
    "Хорошей пятницы!",
    "Хорошей субботы!",
  ];
  return (
    <section className="seek-welcome">
      <h1>
        {lang === "ru"
          ? greetings[day]
          : lang === "en"
            ? "Happy " + new Intl.DateTimeFormat("en", { weekday: "long" }).format(new Date()) + "!"
            : t("Welcome to IGseek")}
      </h1>
      <p>{t("How can I help today?")}</p>
      {show && (
        <button
          className="seek-suggestion"
          onClick={() => onPick(example?.text || t("Help me plan my week. Ask about my priorities first."))}
        >
          <span aria-hidden="true">⏰</span>
          <span>
            <strong>{example?.title || t("Plan the week with IGseek")}</strong>
            <small>{example?.text || t("Organize tasks and make time for what matters")}</small>
          </span>
        </button>
      )}
    </section>
  );
}

type ComposerProps = {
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
  attach: (source: "camera" | "photo" | "files") => void;
  expand?: () => void;
  tray?: ReactNode;
  research?: boolean;
};
export function Composer({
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
  attach,
  expand,
  tray,
  research,
}: ComposerProps) {
  const t = useT();
  const [menu, setMenu] = useState<"attach" | "plugins" | null>(null);
  const [focus, setFocus] = useState(false);
  const root = useRef<HTMLFormElement>(null);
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
      if (!root.current?.contains(e.target as Node)) setMenu(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);
  const openPlugins = () => {
    field.current?.focus();
    setMenu("plugins");
  };
  const run = (action: () => void) => {
    setMenu(null);
    if (menu === "plugins" && typed) change(value.slice(1));
    action();
  };
  const options: Action[] = [
    { icon: Camera, label: t("Camera"), run: () => attach("camera") },
    { icon: Photo, label: t("Photo"), run: () => attach("photo") },
    { icon: Paperclip, label: t("Files"), run: () => attach("files") },
    { icon: Shapes, label: t("Plugins"), run: openPlugins },
  ];
  const submit = () => {
    if (!busy && !disabled && (value.trim() || tray)) {
      setMenu(null);
      send();
    }
  };
  return (
    <form
      ref={root}
      onPointerDown={(e) => {
        if (document.activeElement === field.current && (e.target as Element).closest("button"))
          e.preventDefault();
      }}
      className="seek-compose"
      data-expanded={expanded}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {menu && (
        <div
          className={"seek-picker seek-" + menu}
          role="group"
          aria-label={t(menu === "attach" ? "Attachments" : "Plugins")}
        >
          {menu === "plugins" && <h2>{t("Plugins")}</h2>}
          {(menu === "attach" ? options : plugins).map(
            ({ icon: Icon, label, run: action, selected, color, disabled }, i) => (
              <div className="seek-option" key={label}>
                {menu === "plugins" && i === 1 && research && (
                  <div
                    data-research-menu
                    onClick={() => {
                      run(() => {});
                    }}
                  />
                )}
                <button type="button" disabled={disabled} aria-pressed={selected} onClick={() => run(action)}>
                  <span>
                    <Icon color={color} />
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
        placeholder={t(busy ? "Add" : "Ask IGseek")}
        value={value}
        onInput={sync}
        onFocus={() => {
          setFocus(true);
          if (menu === "attach") setMenu(null);
        }}
        onBlur={() => setFocus(false)}
        onChange={(e) => {
          const s = e.target.value;
          change(s);
          setMenu(s === "@" ? "plugins" : null);
        }}
        onKeyDown={(e) => {
          if (
            e.key === "Enter" &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing &&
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
        className="seek-plus"
        aria-label={t("Attachments")}
        aria-expanded={!!menu}
        onClick={() => setMenu(menu ? null : "attach")}
      >
        <Plus />
      </button>
      {expanded && (
        <button type="button" className="seek-model" onClick={choose} title={t("AI Model")}>
          {model}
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
        aria-label={t(recording ? "Stop recording" : "Voice input")}
        onClick={mic}
        disabled={transcribing}
        aria-pressed={!!recording}
      >
        {transcribing ? <Loader2 className="animate-spin" /> : recording ? <MicOff /> : <Mic />}
      </button>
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
  groups,
  close,
  info,
}: {
  groups: Setting[][];
  close: () => void;
  info: () => void;
}) {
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
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="seek-shade" />
        <Dialog.Content className="seek-settings" aria-describedby={undefined}>
          <Dialog.Title className="sr-only">{t("Settings")}</Dialog.Title>
          <Header title={t("Settings")} back={close}>
            <button aria-label={t("Help")} onClick={info}>
              <CircleHelp />
            </button>
          </Header>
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
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
