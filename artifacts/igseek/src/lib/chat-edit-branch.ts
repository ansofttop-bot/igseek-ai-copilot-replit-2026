// A branch is an explicit, independent text chat. Nothing points back to its source.
type Role = "user" | "assistant";
type Visible = { id: string; role: Role; content: string };
const richKeys = ["attachments","artifacts","images","webImages","pendingImage","imageFallbackNotice","activities","browserPreview","calendarEvents","taskEvents","gmailEvents","notifications","refusals","tabTransitions","limitCooldown","memorySaved"] as const;
export const branchRichFields=[...richKeys,"web_images","pending_image","image_fallback_notice","browser_preview","background_preview","calendar_events","task_events","gmail_events","tab_transitions","limit_cooldown","memory_saved"] as const;
export function hasRichBranchContent(m: Record<string, unknown> | Visible) {
  return branchRichFields.some(key => {
    const value=(m as Record<string,unknown>)[key];
    return Array.isArray(value)?value.length>0:Boolean(value);
  });
}
export class BranchFailure extends Error {}
export const unsuitableBranchText = (text: string) => !text.trim() || /<!--|!\[|\bdata:[^\s;,]+[;,]|<\/?[a-z][a-z0-9:-]*\b/i.test(text);
export function prepareEditBranch(messages: readonly Visible[], target: string, draft: string, title: string) {
  const idx = messages.findIndex(m => m.id === target);
  if (idx < 0 || messages[idx].role !== "user" || !draft.trim()) throw new BranchFailure("changed");
  if (messages.slice(0,idx+1).some(hasRichBranchContent)) throw new BranchFailure("text");
  const source = messages.slice(0, idx + 1).map(({id, role, content}) => ({id, role, content}));
  if (idx > 60 || source.reduce((n, m) => n + m.content.length, draft.length) > 160000) throw new BranchFailure("size");
  // Raw inline files or markup may contain parsed file bodies, non-visible text, or tools.
  // Never clone them as if they were the visible question. Metadata is never copied.
  if (source.some(m => unsuitableBranchText(m.content)) || unsuitableBranchText(draft)) throw new BranchFailure("text");
  const created_at = new Date().toISOString();
  const header = {id:crypto.randomUUID(), title:title.slice(0, 100), updated_at:created_at, is_saved:false, project_id:null};
  // Deliberately do not serialize original message IDs, variants, reasoning, artifacts, or tool state.
  const rows = source.slice(0, -1).map(({role, content}, position) => ({id:crypto.randomUUID(), role, content, created_at, position}));
  return {source, header, rows, draft:draft.trim()};
}
export type EditBranch = ReturnType<typeof prepareEditBranch>;
export function persistGuestBranch(storage: Pick<Storage, "getItem"|"setItem">, key: string, sourceId: string, branch: EditBranch) {
  // One synchronous replace. Refuse missing/stale/corrupt source; quota errors propagate.
  const store = JSON.parse(storage.getItem(key) || "null");
  const sourceRows = store?.messages?.[sourceId];
  if (!Array.isArray(store?.chats) || !store.chats.some((c:{id:string}) => c.id === sourceId) ||
      !Array.isArray(sourceRows) || !branch.source.every((m,i) =>
        sourceRows[i]?.id === m.id && sourceRows[i]?.role === m.role && sourceRows[i]?.content === m.content)) {
    throw new BranchFailure("changed");
  }
  if (Object.hasOwn(store.messages, branch.header.id) || store.chats.some((c:{id:string})=>c.id === branch.header.id)) throw new BranchFailure("changed");
  storage.setItem(key, JSON.stringify({...store, chats:[branch.header, ...store.chats], messages:{...store.messages, [branch.header.id]:branch.rows}}));
}

type AccountRow = Record<string,unknown>;
type BranchTable = "chats"|"chat_messages";
interface BranchTransaction {
  get(table:BranchTable,id:string):Promise<AccountRow|undefined>;
  set(table:BranchTable,id:string,row:AccountRow):void;
}
export async function writeAccountBranch(transaction:(f:(tx:BranchTransaction)=>Promise<void>)=>Promise<void>,
  uid:string, sourceId:string, branch:EditBranch, current:()=>boolean) {
  const owned = (data:AccountRow|undefined) => data && (data.user_id ?? data.userId) === uid
    && (data.userId ?? uid) === uid;
  const {header, rows} = branch;
  // Unlike the optimistic cache-backed insert path, an unsuccessful transaction never
  // creates an incomplete fork. Revalidate every copied source row at commit time.
  await transaction(async tx => {
    if (!current()) throw new BranchFailure("changed");
    const parent = await tx.get("chats", sourceId);
    if (!owned(parent) || (parent?.chat_type ?? parent?.chatType ?? "chat") !== "chat") throw new BranchFailure("changed");
    const originals = await Promise.all(branch.source.map(m => tx.get("chat_messages", m.id)));
    if (!current() || originals.some((row,i) => {
      const m = branch.source[i];
      return !owned(row) || (row?.chat_id ?? row?.chatId) !== sourceId || (row?.chatId ?? sourceId)!==sourceId || row?.role !== m.role || row?.content !== m.content;
    })) throw new BranchFailure("changed");
    const owner = {user_id:uid, userId:uid};
    const dates = {updated_at:header.updated_at, updatedAt:header.updated_at, created_at:header.updated_at, createdAt:header.updated_at};
    tx.set("chats", header.id, {...owner,...dates,title:header.title,chat_type:"chat",chatType:"chat",is_saved:false,isSaved:false,project_id:null,projectId:null});
    for (const {id, role, content, position} of rows) {
      tx.set("chat_messages", id, {...owner,...dates,chat_id:header.id,chatId:header.id,role,content,position});
    }
  });
}
