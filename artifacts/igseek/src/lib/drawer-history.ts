export type DrawerChat = {
  id: string;
  title: string;
  updated_at?: string;
  is_saved: boolean;
  project_id: string | null;
};

export function groupDrawerChats(rows: readonly DrawerChat[], now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  const groups = { Today: [] as DrawerChat[], Yesterday: [] as DrawerChat[], Earlier: [] as DrawerChat[] };
  for (const chat of rows) {
    const time = Date.parse(chat.updated_at ?? "");
    groups[time >= today ? "Today" : time >= yesterday ? "Yesterday" : "Earlier"].push(chat);
  }
  return Object.entries(groups).filter(([, chats]) => chats.length > 0);
}

export function drawerHistory(
  chats: readonly DrawerChat[],
  projects: readonly { id: string }[],
  selectedProject: string,
  query: string,
  untitled: string,
) {
  // A project can disappear during a sync while the drawer is closed.
  const projectId = projects.some((p) => p.id === selectedProject) ? selectedProject : "";
  const needle = query.trim().toLowerCase();
  const matches = chats.filter(
    (chat) =>
      (!projectId || chat.project_id === projectId) &&
      (!needle || (chat.title || untitled).toLowerCase().includes(needle)),
  );
  return { matches, projectId, filtered: Boolean(projectId || needle) };
}

export function splitUserContent(
  content: string,
): Array<
  | { type: "text"; text: string }
  | { type: "image"; url: string; name?: string }
  | { type: "file"; name: string; size?: string; mimeType?: string }
> {
  const re =
    /<!--IGFILE:([^>]+)-->[\s\S]*?<!--\/IGFILE-->|!\[([^\]]*)\]\((data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+)\)/g;
  const parts: Array<
    | { type: "text"; text: string }
    | { type: "image"; url: string; name?: string }
    | { type: "file"; name: string; size?: string; mimeType?: string }
  > = [];
  const cleanText = (raw: string) =>
    raw
      .split("\n")
      .filter((line) => !line.trim().startsWith("[Image]"))
      .join("\n")
      .trim();
  const pushText = (raw: string) => {
    const text = cleanText(raw);
    if (text) parts.push({ type: "text", text });
  };
  let last = 0;
  for (const match of content.matchAll(re)) {
    pushText(content.slice(last, match.index));
    if (match[1]) {
      try {
        const meta = JSON.parse(decodeURIComponent(match[1])) as {
          name?: string;
          size?: string;
          mimeType?: string;
        };
        parts.push({
          type: "file",
          name: typeof meta.name === "string" && meta.name ? meta.name : "file",
          size: typeof meta.size === "string" ? meta.size : undefined,
          mimeType: meta.mimeType,
        });
      } catch {
        parts.push({ type: "file", name: "file" });
      }
    } else if (match[3]) {
      parts.push({ type: "image", url: match[3], name: match[2] || undefined });
    }
    last = (match.index ?? 0) + match[0].length;
  }
  pushText(content.slice(last));
  return parts;
}

export type HistoryFile = {
  name: string;
  size?: string;
  image: boolean;
  count: number;
};

type CachedMessage = {
  user_id?: string;
  userId?: string;
  chat_id?: string;
  chatId?: string;
  position?: number;
  role?: string;
  content?: string;
};

// Keep metadata only. Never put message bodies or embedded image URLs in the drawer.
export function historyFiles(rows: readonly CachedMessage[], owner: string) {
  const result = new Map<string, HistoryFile>();
  const latest = new Map<string, number>();
  for (const row of rows) {
    if (!row || row.role !== "user" || (row.user_id || row.userId) !== owner) continue;
    const id = row.chat_id || row.chatId;
    const text = row.content;
    if (!id || typeof text !== "string" || (!text.includes("<!--IGFILE:") && !text.includes("](data:image/")))
      continue;
    const files = splitUserContent(text).filter((part) => part.type !== "text");
    const file = files[0];
    if (!file) continue;
    const previous = result.get(id);
    const position = row.position ?? 0;
    if (previous && position < (latest.get(id) ?? 0)) {
      previous.count += files.length;
      continue;
    }
    latest.set(id, position);
    result.set(id, {
      name: file.name || "",
      image: file.type === "image",
      size: file.type === "file" ? file.size : undefined,
      count: (previous?.count ?? 0) + files.length,
    });
  }
  return result;
}
