import { useCreatorPins } from "@/components/creator/CreatorPins";
import { useCreatorPersonalization, CREATOR_SHORTCUT_LABELS } from "@/components/creator/CreatorCustomization";
import { orderedCreatorSections } from "@/lib/creator-personalization";
import { Fragment, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Bookmark,
  BookmarkMinus,
  Bot,
  ChevronDown,
  CodeXml,
  FolderClosed,
  FileText,
  Image as Picture,
  House,
  Globe2,
  LayoutGrid,
  Loader2,
  MessageSquare,
  Pencil,
  Puzzle,
  Search,
  Settings,
  MessageCirclePlus,
  Trash2,
  X,
} from "lucide-react";
import { drawerHistory, type DrawerChat, type HistoryFile } from "@/lib/drawer-history";
import { useT } from "@/lib/i18n";
import { ActionMenu, AssistantBrandIcon, Brand, SearchField, useWorkspaceMedia, type Destination } from "./WorkspaceShell";

const sections = [
  ["chat", "Home", House],
  ["assistant", "Assistant", Bot],
  ["space", "Space", Globe2],
  ["plugins", "Plugins", Puzzle],
  ["more", "More", LayoutGrid],
] as const;

export type DrawerProps = {
  open: boolean;
  openDrawer?: () => void;
  close: () => void;
  go: (target: Destination) => void;
  newChat: () => void;
  active: Destination;
  history?: HistoryProps;
  userName?: string;
  children?: ReactNode;
};

export type HistoryProps = {
  activeChatId: string | null;
  chats: readonly DrawerChat[];
  files?: ReadonlyMap<string, HistoryFile>;
  projects: readonly { id: string; name: string }[];
  loading: boolean;
  engineChatIds: ReadonlySet<string>;
  isGenerating: (id: string) => boolean;
  onSelect: (id: string, engine: boolean) => void;
  onRename: (id: string, title: string) => void;
  onSave: (id: string, saved: boolean) => void;
  onDelete: (chat: DrawerChat) => void;
};

export function WorkspaceDrawer({
  open,
  openDrawer,
  close,
  go,
  newChat,
  active,
  history,
  userName,
  children,
}: DrawerProps) {
  const t = useT();
  const pins = useCreatorPins(close);
  const personal = useCreatorPersonalization()?.appearance ?? null;
  const personalSections=orderedCreatorSections(sections,personal);
  const [selectedProject, setSelectedProject] = useState("");
  const [query, setQuery] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const desktop = useWorkspaceMedia("(min-width: 1080px)");
  const searching = query !== null;
  const endSearch = () => {
    setQuery(null);
    requestAnimationFrame(() => searchButton.current?.focus());
  };
  return (
    <>
    {pins.dialog}
    {desktop && active === "chat" && history && openDrawer && (
      <aside className="ig-chat-rail" aria-label={t("Workspace navigation")}>
        <div className="ig-chat-rail-brand"><Brand /></div>
        <div className="ig-chat-rail-body">
          <button type="button" className="ig-chat-rail-new" onClick={newChat}>
            <MessageCirclePlus aria-hidden="true" /><span>{t("New chat")}</span>
          </button>
          <button type="button" onClick={() => { setQuery(""); openDrawer(); }}>
            <Search aria-hidden="true" /><span>{t("Search chats")}</span>
          </button>
          <nav aria-label={t("Your workspace")}>
            {personalSections.map(([key, label, Icon]) => (
              <button type="button" key={key} aria-current={key === active ? "page" : undefined} onClick={() => go(key)}>
                {key === "assistant" ? <AssistantBrandIcon /> : <Icon aria-hidden="true" />}<span>{t(label)}</span>
              </button>
            ))}
          </nav>
          {personal?.shortcuts.length ? <div className="ig-creator-shortcuts" role="group" aria-label={t("Quick shortcuts")}>{personal.shortcuts.map(id=><button type="button" className="rounded-lg border border-border px-2 text-xs" key={id} onClick={()=>{go(id);}}>{t(CREATOR_SHORTCUT_LABELS[id])}</button>)}</div> : null}
          {pins.buttons}
          <div className="ig-chat-rail-history">
            <h2>{t("Chats")}</h2>
            <button type="button" title={t("More")} aria-label={t("Chats") + " · " + t("More")} onClick={openDrawer}>
              <ChevronDown aria-hidden="true" />
            </button>
          </div>
          {history.chats.slice(0, 6).map(chat => (
            <HistoryEntry key={chat.id} chat={chat} history={history} rail
              editing={open ? null : editing} setEditing={setEditing} />
          ))}
          {!history.chats.length && <p>{t(history.loading ? "Loading…" : "No chats yet")}</p>}
        </div>
        <button type="button" className="ig-chat-rail-settings" onClick={() => go("settings")}><Settings aria-hidden="true" /><span>{t("Settings")}</span></button>
      </aside>
    )}
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="seek-shade seek-drawer-shade" />
        <Dialog.Content
          className="seek-drawer"
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            setQuery(null);
            setEditing(null);
            if (document.activeElement === document.body) opener.current?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(event) => {
            // Radix handles Escape in the capture phase, before the input receives it.
            if (event.isComposing) {
              event.preventDefault();
            } else if (editing) {
              event.preventDefault();
              setEditing(null);
            } else if (searching) {
              event.preventDefault();
              if (query) setQuery("");
              else endSearch();
            }
          }}
        >
          <Dialog.Title className="sr-only">{t("Workspace navigation")}</Dialog.Title>
          <div className="seek-drawer-head">
            {userName ? (
              <span className="seek-identity">
                <i aria-hidden="true">{Array.from(userName.trim())[0]?.toUpperCase()}</i>
                <span dir="auto">{userName}</span>
              </span>
            ) : (
              <Brand />
            )}
            <button
              type="button"
              aria-label={t("New chat")}
              title={t("New chat")}
              onClick={() => {
                close();
                newChat();
              }}
            >
              <MessageCirclePlus />
            </button>
            <Dialog.Close aria-label={t("Close")}>
              <X />
            </Dialog.Close>
          </div>
          <div className="seek-drawer-body" ref={body}>
            {!searching && (
              <nav aria-label={t("Workspace navigation")}>
                {personalSections.map(([id, label, Icon]) => (
                  <button
                    type="button"
                    key={id}
                    aria-current={active === id ? "page" : undefined}
                    onClick={() => {
                      close();
                      go(id);
                    }}
                  >
                    {id === "assistant" ? <AssistantBrandIcon /> : <Icon aria-hidden="true" />}
                    {t(label)}
                  </button>
                ))}
              </nav>
            )}
            {!searching && personal?.shortcuts.length ? <div className="ig-creator-shortcuts" role="group" aria-label={t("Quick shortcuts")}>{personal.shortcuts.map(id=><button type="button" className="rounded-lg border border-border px-2 text-xs" aria-current={active===id?"page":undefined} key={id} onClick={()=>{close();go(id);}}>{t(CREATOR_SHORTCUT_LABELS[id])}</button>)}</div> : null}
            {!searching && pins.buttons}
            {history ? (
              <ChatHistory
                {...history}
                searching={searching}
                query={query ?? ""}
                selectedProject={selectedProject}
                setSelectedProject={setSelectedProject}
                editing={editing}
                setEditing={setEditing}
              />
            ) : (
              children
            )}
          </div>
          <div className="seek-drawer-foot">
            {searching ? (
              <SearchField
                autoFocus
                value={query}
                setValue={(value) => {
                  setQuery(value);
                  if (body.current) body.current.scrollTop = 0;
                }}
                label={t("Search chats")}
                onClose={endSearch}
              />
            ) : history ? (
              <button
                ref={searchButton}
                type="button"
                className="seek-history-search"
                aria-label={t("Search chats")}
                onClick={() => {
                  setQuery("");
                  if (body.current) body.current.scrollTop = 0;
                }}
              >
                <Search />
                {t("Search")}
              </button>
            ) : null}
            <button
              type="button"
              className="seek-config"
              aria-label={t("Settings")}
              onClick={() => {
                close();
                go("settings");
              }}
            >
              <Settings />
              {!history && t("Settings")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
    </>
  );
}

export function HistoryEntry({ chat, history: props, rail, editing, setEditing }: {
  chat: DrawerChat;
  history: HistoryProps;
  rail?: boolean;
  editing: string | null;
  setEditing: (id: string | null) => void;
}) {
  const t = useT();
  const { id, is_saved: saved } = chat;
  const engine = props.engineChatIds.has(id);
  const current = props.activeChatId === id;
  const title = chat.title || t("New chat");
  const file = !rail && props.files?.get(id);
  const Icon = engine ? CodeXml : saved ? Bookmark : MessageSquare;
  return (
    <div className={rail ? "ig-rail-entry" : "seek-history"} data-active={current}>
      {editing === id ? (
        <input
          autoFocus
          aria-label={t("Rename")}
          maxLength={120}
          defaultValue={chat.title}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => {
            const next = event.currentTarget.value.trim();
            setEditing(null);
            if (next && next !== chat.title) props.onRename(id, next);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              event.currentTarget.value = chat.title;
              event.currentTarget.blur();
            }
          }}
        />
      ) : (
        <>
          <button
            type="button"
            className="seek-history-open"
            aria-current={current ? "true" : undefined}
            title={title}
            onClick={() => props.onSelect(id, engine)}
          >
            {props.isGenerating(id) ? (
              <Loader2 className="animate-spin" aria-label={t("Loading…")} />
            ) : (
              <Icon aria-hidden="true" />
            )}
            {engine && <span className="sr-only">{t("Engine")} </span>}
            {saved && <span className="sr-only">{t("Saved")} </span>}
            <span className="seek-history-title">
              <span dir="auto">{title}</span>
              {file && <FilePreview file={file} />}
            </span>
          </button>
          <ActionMenu
            label={`${t("More")} · ${title}`}
            actions={[
              { label: t("Rename"), icon: Pencil, run: () => setEditing(id) },
              {
                label: t(saved ? "Unsave chat" : "Save chat"),
                icon: saved ? BookmarkMinus : Bookmark,
                run: () => props.onSave(id, !saved),
              },
              { label: t("Delete"), icon: Trash2, danger: true, run: () => props.onDelete(chat) },
            ]}
          />
        </>
      )}
    </div>
  );
}

function ChatHistory(
  props: HistoryProps & {
    query: string;
    searching: boolean;
    selectedProject: string;
    setSelectedProject: (id: string) => void;
    editing: string | null;
    setEditing: (id: string | null) => void;
  },
) {
  const { chats, projects, loading, query, selectedProject, setSelectedProject, editing, setEditing } = props;
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const untitled = t("New chat");
  const { matches, projectId, filtered } = drawerHistory(chats, projects, selectedProject, query, untitled);

  // Search and project selection always expose all matching conversations.
  const previewLimit = 6;
  const limited = !props.searching && !filtered && matches.length > previewLimit;
  const rows = limited && !expanded ? matches.slice(0, previewLimit) : matches;
  const reveal = limited && <button type="button" className="seek-history-reveal" aria-expanded={expanded}
    onClick={() => setExpanded(value => !value)}>
    {t(expanded ? "Show less" : "Show more")}
    {!expanded && <span>({matches.length - previewLimit})</span>}<ChevronDown aria-hidden="true" />
  </button>;

  return (
    <>
      <div className="seek-history-head">
        <h2>{t("Chats")}</h2>
        {!loading && <span aria-live="polite">{matches.length}</span>}
        {projects.length > 0 && (
          <label className="seek-project-filter">
            <FolderClosed aria-hidden="true" />
            <select
              aria-label={t("Projects")}
              value={projectId}
              onChange={(e) => setSelectedProject(e.target.value)}
            >
              <option value="">{t("All projects")}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </label>
        )}
      </div>
      {rows.map((chat, index) => (
        <Fragment key={chat.id}>
          <HistoryEntry chat={chat} history={props} editing={editing} setEditing={setEditing} />
          {index === previewLimit - 1 && reveal}
        </Fragment>
      ))}
      {!matches.length && (
        <p className="seek-muted" role="status">
          {t(loading ? "Loading…" : filtered ? "No results" : "No chats yet")}
        </p>
      )}
    </>
  );
}

function FilePreview({ file }: { file: HistoryFile }) {
  const t = useT();
  const Icon = file.image ? Picture : FileText;
  const extension = file.name.match(/\.([a-z0-9]{1,10})$/i)?.[1]?.toUpperCase();
  const fallback = t(file.image ? "Image" : "File");
  return (
    <span className="seek-file-preview" title={file.name}>
      <Icon aria-hidden="true" />
      <span>
        <span dir="auto">{file.name || fallback}</span>
        <small>
          {extension || fallback}
          {file.size && " · " + file.size}
        </small>
      </span>
      {file.count > 1 && <small>+{file.count - 1}</small>}
    </span>
  );
}
