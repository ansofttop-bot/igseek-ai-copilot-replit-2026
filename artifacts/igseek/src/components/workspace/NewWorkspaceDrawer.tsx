import { useCreatorPins } from "@/components/creator/CreatorPins";
import { useCreatorPersonalization, CREATOR_SHORTCUT_LABELS } from "@/components/creator/CreatorCustomization";
import { orderedCreatorSections } from "@/lib/creator-personalization";
import { Fragment, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ListChecks,
  ChevronRight,
  PanelLeftClose,
  ChevronDown,
  FolderClosed,
  House,
  Orbit,
  LayoutGrid,
  Puzzle,
  Search,
  Settings,
  SquarePen,
  X,
} from "lucide-react";
import { drawerHistory, groupDrawerChats } from "@/lib/drawer-history";
import { useT } from "@/lib/i18n";
import { HistoryEntry, type DrawerProps, type HistoryProps } from "./WorkspaceDrawer";
import { SearchField, useWorkspaceMedia } from "./WorkspaceShell";

const sections = [
  ["chat", "Home", House],
  ["assistant", "Assistant", ListChecks],
  ["space", "Space", Orbit],
  ["plugins", "Plugins", Puzzle],
  ["more", "More", LayoutGrid],
] as const;

type NewDrawerProps = DrawerProps & {
  railHidden: boolean;
  hideRail: () => void;
};

export function NewWorkspaceDrawer({
  open,
  openDrawer,
  close,
  go,
  newChat,
  active,
  history,
  railHidden,
  hideRail,
  children,
}: NewDrawerProps) {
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
  const openSearch = (rail: boolean) => {
    setQuery("");
    if (rail) openDrawer?.();
    if (body.current) body.current.scrollTop = 0;
  };
  const contents = (rail: boolean) => {
    const inSearch = !rail && searching;
    return (
      <>
        <div className="ig-side-title">
          <span className="ig-workspace-logo">IGseek AI</span>
          {rail ? (
            <button type="button" aria-label={t("Close sidebar")} onClick={hideRail}>
              <PanelLeftClose />
            </button>
          ) : (
            <Dialog.Close aria-label={t("Close")}>
              <X />
            </Dialog.Close>
          )}
        </div>
        <button
          type="button"
          className={rail ? "ig-side-new ig-chat-rail-new" : "ig-side-new"}
          onClick={() => {
            close();
            newChat();
          }}
        >
          <span>{t("New chat")}</span>
          <SquarePen aria-hidden="true" />
        </button>
        {history &&
          (inSearch ? (
            <SearchField
              autoFocus
              value={query ?? ""}
              setValue={(value) => {
                setQuery(value);
                if (body.current) body.current.scrollTop = 0;
              }}
              label={t("Search chats")}
              onClose={endSearch}
            />
          ) : (
            <button
              type="button"
              ref={rail ? undefined : searchButton}
              className="seek-history-search"
              onClick={() => openSearch(rail)}
            >
              <Search aria-hidden="true" />
              {t("Search chats")}
            </button>
          ))}
        <div className={rail ? "ig-chat-rail-body" : "seek-drawer-body"} ref={rail ? undefined : body}>
          {!inSearch && (
            <nav aria-label={t(rail ? "Your workspace" : "Workspace navigation")}>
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
                  <Icon aria-hidden="true" />
                  <span>{t(label)}</span>
                  {id === "more" && <ChevronDown aria-hidden="true" />}
                </button>
              ))}
            </nav>
          )}
          {!inSearch && personal?.shortcuts.length ? <div className="ig-creator-shortcuts" role="group" aria-label={t("Quick shortcuts")}>{personal.shortcuts.map(id=><button type="button" className="rounded-lg border border-border px-2 text-xs" aria-current={active===id?"page":undefined} key={id} onClick={()=>{close();go(id);}}>{t(CREATOR_SHORTCUT_LABELS[id])}</button>)}</div> : null}
          {!inSearch && pins.buttons}
          {history ? (
            <ChatHistory
              {...history}
              openDrawer={rail ? openDrawer : undefined}
              searching={inSearch}
              query={rail ? "" : (query ?? "")}
              selectedProject={rail ? "" : selectedProject}
              setSelectedProject={setSelectedProject}
              editing={rail && open ? null : editing}
              setEditing={setEditing}
            />
          ) : (
            children
          )}
        </div>
        <div className="ig-side-footer">
          <button
            type="button"
            className={rail ? "ig-chat-rail-settings" : "seek-config"}
            onClick={() => {
              close();
              go("settings");
            }}
          >
            <Settings aria-hidden="true" />
            <span>{t("Settings")}</span>
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </>
    );
  };
  return (
    <>
      {pins.dialog}
    {desktop && active === "chat" && history && openDrawer && !railHidden && (
        <aside className="ig-chat-rail ig-sidebar" aria-label={t("Workspace navigation")}>
          {contents(true)}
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
            className="seek-drawer ig-sidebar"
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
            {contents(false)}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function ChatHistory(
  props: HistoryProps & {
    openDrawer?: () => void;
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
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const untitled = t("New chat");
  const { matches, projectId, filtered } = drawerHistory(chats, projects, selectedProject, query, untitled);

  // Search and project selection always expose all matching conversations.
  const previewLimit = 6;
  const limited = !props.searching && !filtered && matches.length > previewLimit;
  const rows = limited && !expanded ? matches.slice(0, previewLimit) : matches;
  const groups = groupDrawerChats(rows);
  const rail = Boolean(props.openDrawer);
  return (
    <>
      {!rail && projects.length > 0 && (
        <div className="seek-history-head">
          <h2>{t("Chats")}</h2>
          <label className="seek-project-filter">
            <FolderClosed aria-hidden="true" />
            <select
              aria-label={t("Projects")}
              value={projectId}
              onChange={(event) => setSelectedProject(event.target.value)}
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
        </div>
      )}
      {groups.map(([group, entries], index) => {
        const hidden = !filtered && !props.searching && collapsed.includes(group);
        const openAll = rail && index === 0;
        return (
          <Fragment key={group}>
            <div className={openAll ? "seek-history-head ig-chat-rail-history" : "seek-history-head"}>
              <h2>{t(group)}</h2>
              {openAll ? (
                <button type="button" aria-label={t("Chats") + " · " + t("More")} onClick={props.openDrawer}>
                  <ChevronDown aria-hidden="true" />
                </button>
              ) : (
                !props.searching &&
                !filtered && (
                  <button
                    type="button"
                    aria-expanded={!hidden}
                    aria-label={t(group)}
                    onClick={() =>
                      setCollapsed((previous) =>
                        hidden ? previous.filter((key) => key !== group) : [...previous, group],
                      )
                    }
                  >
                    <ChevronDown aria-hidden="true" />
                  </button>
                )
              )}
            </div>
            {!hidden &&
              entries.map((chat) => (
                <HistoryEntry
                  key={chat.id}
                  chat={chat}
                  history={props}
                  rail={rail}
                  editing={editing}
                  setEditing={setEditing}
                />
              ))}
          </Fragment>
        );
      })}
      {limited && (
        <button
          type="button"
          className="seek-history-reveal"
          aria-expanded={rail ? undefined : expanded}
          onClick={props.openDrawer ?? (() => setExpanded((value) => !value))}
        >
          {t(expanded ? "Show less" : "Show more")}
          {!expanded && <span>({matches.length - previewLimit})</span>}
          <ChevronDown aria-hidden="true" />
        </button>
      )}
      {!matches.length && (
        <p className="seek-muted" role="status">
          {t(loading ? "Loading…" : filtered ? "No results" : "No chats yet")}
        </p>
      )}
    </>
  );
}
