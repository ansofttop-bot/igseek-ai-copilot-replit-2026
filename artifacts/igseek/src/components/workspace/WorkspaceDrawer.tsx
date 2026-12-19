import { useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Bookmark,
  BookmarkMinus,
  Bot,
  ChevronDown,
  CodeXml,
  FolderClosed,
  House,
  LayoutGrid,
  Loader2,
  MessageSquare,
  Pencil,
  Puzzle,
  Search,
  Settings,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import { drawerHistory, type DrawerChat } from "@/lib/drawer-history";
import { useT } from "@/lib/i18n";
import { ActionMenu, Brand, SearchField, type Destination } from "./WorkspaceShell";

const sections = [
  ["chat", "Home", House],
  ["assistant", "Assistant", Bot],
  ["plugins", "Plugins", Puzzle],
  ["more", "More", LayoutGrid],
] as const;

type DrawerProps = {
  open: boolean;
  close: () => void;
  go: (target: Destination) => void;
  newChat: () => void;
  active: Destination;
  history?: HistoryProps;
  children?: ReactNode;
};

type HistoryProps = {
  activeChatId: string | null;
  chats: readonly DrawerChat[];
  projects: readonly { id: string; name: string }[];
  loading: boolean;
  engineChatIds: ReadonlySet<string>;
  isGenerating: (id: string) => boolean;
  onSelect: (id: string, engine: boolean) => void;
  onRename: (id: string, title: string) => void;
  onSave: (id: string, saved: boolean) => void;
  onDelete: (chat: DrawerChat) => void;
};

export function WorkspaceDrawer({ open, close, go, newChat, active, history, children }: DrawerProps) {
  const t = useT();
  const [selectedProject, setSelectedProject] = useState("");
  const [query, setQuery] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const searching = query !== null;
  const endSearch = () => {
    setQuery(null);
    searchButton.current?.focus();
  };
  return (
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
            <Brand />
            {history && (
              <button
                ref={searchButton}
                type="button"
                aria-label={t("Search chats")}
                aria-expanded={searching}
                onClick={() => {
                  if (searching) return endSearch();
                  setQuery("");
                  if (body.current) body.current.scrollTop = 0;
                }}
              >
                <Search />
              </button>
            )}
            <Dialog.Close aria-label={t("Close")}>
              <X />
            </Dialog.Close>
          </div>
          {searching && (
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
          )}
          <div className="seek-drawer-body" ref={body}>
            {!searching && (
              <nav aria-label={t("Workspace navigation")}>
                {sections.map(([id, label, Icon]) => (
                  <button
                    type="button"
                    key={id}
                    aria-current={active === id ? "page" : undefined}
                    onClick={() => {
                      close();
                      go(id);
                    }}
                  >
                    <Icon aria-hidden="true" />
                    {t(label)}
                  </button>
                ))}
              </nav>
            )}
            {history ? (
              <ChatHistory
                {...history}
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
            <button
              type="button"
              aria-label={t("Settings")}
              onClick={() => {
                close();
                go("settings");
              }}
            >
              <Settings />
            </button>
            <button
              type="button"
              className="seek-primary"
              onClick={() => {
                close();
                newChat();
              }}
            >
              <SquarePen aria-hidden="true" />
              {t("New chat")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ChatHistory(
  props: HistoryProps & {
    query: string;
    selectedProject: string;
    setSelectedProject: (id: string) => void;
    editing: string | null;
    setEditing: (id: string | null) => void;
  },
) {
  const { chats, projects, loading, query, selectedProject, setSelectedProject, editing, setEditing } = props;
  const t = useT();
  const untitled = t("New chat");
  const { matches, projectId, filtered } = drawerHistory(chats, projects, selectedProject, query, untitled);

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
      {matches.map((chat) => {
        const { id, is_saved: saved } = chat;
        const engine = props.engineChatIds.has(id);
        const current = props.activeChatId === id;
        const title = chat.title || untitled;
        const Icon = engine ? CodeXml : saved ? Bookmark : MessageSquare;
        return (
          <div key={id} className="seek-history" data-active={current}>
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
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur();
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
                  <span dir="auto">{title}</span>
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
                    { label: t("Delete"), icon: Trash2, run: () => props.onDelete(chat) },
                  ]}
                />
              </>
            )}
          </div>
        );
      })}
      {!matches.length && (
        <p className="seek-muted" role="status">
          {t(loading ? "Loading…" : filtered ? "No results" : "No chats yet")}
        </p>
      )}
    </>
  );
}
