import { auth } from "./firebase";
import { firebaseClient } from "./firebase-service";
import { subscribeCloudChatMessages } from "./cloud-sync";
import { belongsToAssistant, legacyThreadId, type AssistantThread } from "./assistant-threads";

export type HistoryItem = { id: string; role: "user" | "assistant"; content: string; createdAt: string };
const signedIn = (uid: string | null): uid is string =>
  Boolean(uid && uid !== "guest" && !uid.startsWith("local_") && uid === auth.currentUser?.uid);

export function saveAssistantThread(uid: string | null, thread: AssistantThread) {
  if (!signedIn(uid) || !belongsToAssistant(uid, thread.id) || !thread.title) return;
  return firebaseClient.from("chats").insert({ id: thread.id, user_id: uid, chat_type: "assistant",
    title: thread.title, updated_at: thread.updatedAt, updatedAt: thread.updatedAt });
}

// Only the text transcript travels between devices, never interactive cards,
// pending/error states, attachments, or drafts.
export function saveAssistantTurn(uid: string | null, threadId: string, message: HistoryItem) {
  if (!signedIn(uid) || !belongsToAssistant(uid, threadId)) return;
  return firebaseClient.from("chat_messages").insert({
    id: message.id, user_id: uid, chat_id: threadId, role: message.role, content: message.content,
    created_at: message.createdAt, createdAt: message.createdAt, position: Date.parse(message.createdAt),
  });
}

export function watchAssistantHistory<T extends HistoryItem & { pending?: boolean; stopped?: boolean; error?: string }>(
  uid: string | null, threadId: string, receive: (merge: (previous: T[]) => T[]) => void,
) {
  if (!signedIn(uid) || !belongsToAssistant(uid, threadId)) return;
  return subscribeCloudChatMessages(uid, threadId, rows => {
    if (!signedIn(uid)) return;
    const resetId = `assist_reset_${uid}`;
    const reset = threadId === legacyThreadId(uid) && rows.find(row => row.id === resetId);
    const cutoff = reset ? Date.parse(reset.created_at) : -Infinity;
    receive(previous => {
      const byId = new Map(previous.map(m => [m.id, m]));
      for (const row of rows) {
        if (row.id === resetId) continue;
        const existing = byId.get(row.id);
        // A cloud echo may be the previous successful version during/after a retry.
        if (existing?.pending || existing?.error || existing?.stopped) continue;
        byId.set(row.id, { ...existing, id: row.id, role: row.role, content: row.content, createdAt: row.created_at } as T);
      }
      return [...byId.values()].filter(m => Date.parse(m.createdAt) > cutoff)
        .sort((a,b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
    });
  });
}
