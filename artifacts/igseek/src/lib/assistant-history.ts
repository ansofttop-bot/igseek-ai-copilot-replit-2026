import { auth } from "./firebase";
import { firebaseClient } from "./firebase-service";
import { subscribeCloudChatMessages } from "./cloud-sync";

export type HistoryItem = { id:string; role:"user"|"assistant"; content:string; createdAt:string };
const resetPrefix = "assist_reset_";
const thread = (uid:string) => "assistant_"+uid;
const signedIn = (uid:string | null): uid is string =>
  Boolean(uid && uid !== "guest" && !uid.startsWith("local_") && uid === auth.currentUser?.uid);

// Only the text transcript travels between devices. Interactive cards and their
// pending controls are never recreated on a different device.
export function saveAssistantTurn(uid:string|null, message:HistoryItem) {
  if (!signedIn(uid)) return;
  return firebaseClient.from("chat_messages").insert({
    id:message.id, user_id:uid, chat_id:thread(uid), role:message.role, content:message.content,
    created_at:message.createdAt, createdAt:message.createdAt, position:Date.parse(message.createdAt),
  });
}

export function startNewAssistantThread(uid:string|null) {
  if (!signedIn(uid)) return;
  return saveAssistantTurn(uid,{id:resetPrefix+uid,role:"user",content:"",createdAt:new Date().toISOString()});
}

export function watchAssistantHistory(uid:string|null, receive:(merge:(previous:HistoryItem[])=>HistoryItem[])=>void) {
  if (!signedIn(uid)) return;
  return subscribeCloudChatMessages(uid, thread(uid), rows => {
    if (!signedIn(uid)) return;
    const reset = rows.find(row=>row.id === resetPrefix+uid);
    const cutoff = reset ? Date.parse(reset.created_at) : 0;
    receive(previous=>{
      const byId = new Map(previous.map(m=>[m.id,m]));
      for (const row of rows) {
        if (row.id === resetPrefix+uid) continue;
        byId.set(row.id,{...byId.get(row.id),id:row.id,role:row.role,content:row.content,createdAt:row.created_at});
      }
      return [...byId.values()].filter(m=>Date.parse(m.createdAt)>cutoff)
        .sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt) || a.id.localeCompare(b.id)).slice(-40);
    });
  });
}
