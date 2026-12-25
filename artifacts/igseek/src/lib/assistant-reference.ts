// One explicitly selected, ephemeral piece of evidence. No transcript access,
// persistent identifiers, model calls, storage or action dispatch in this module.
export const MAX_ASSISTANT_ANCHORS = 1;
export const MAX_ASSISTANT_ANCHOR_CHARS = 600;
export const REFERENCE_MAX_MESSAGES = 14;
export const REFERENCE_MAX_TURN = 16_000;

export type ReferenceMessage = {role:"user"|"assistant"; content:string};
export type ReferencePin = {index:number} | {text:string};

export function plainReferenceText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value) &&
    !/(?:data\s*:[\w.+-]+\/|;base64,|<!--\s*\/?IGFILE|<\/?(?:igfile|igseek[-_:]internal)\b)/i.test(value);
}

export function asQuotedReference(text:string): string {
  return JSON.stringify({quotedEarlierUserMessage:text});
}
export function fitsAnchor(text:unknown): text is string {
  // Reject, never silently clip, even for pathological all-escaped input.
  return plainReferenceText(text) && text.length <= MAX_ASSISTANT_ANCHOR_CHARS &&
    asQuotedReference(text).length <= 1200;
}

// Used after the existing access/tier and content checks. Only the current
// question is an active request. Quoted data stays in an ordinary user role,
// at its original chronological position, never in system/tool instructions.
export function referenceHistory(
  messages: readonly ReferenceMessage[], pin: ReferencePin, capacity:number,
): ReferenceMessage[] | null {
  if (!Number.isInteger(capacity) || capacity < 2 || messages.length < 1 ||
      messages.length > REFERENCE_MAX_MESSAGES || messages.at(-1)?.role !== "user" ||
      messages.some(m => (m.role !== "user" && m.role !== "assistant") ||
        !plainReferenceText(m.content) || m.content.length > REFERENCE_MAX_TURN)) return null;
  let index = -1;
  let text:string|undefined;
  if ("index" in pin) {
    index = pin.index;
    if (!Number.isInteger(index) || index < 0 || index >= messages.length - 1 ||
        messages[index].role !== "user") return null;
    text = messages[index].content;
  } else {
    text = pin.text;
    // The logical source might be older than the local request window but an
    // identical, eligible user turn could already be present. Reuse it.
    for(let i=messages.length-2;i>=0;i--) {
      if(messages[i].role === "user" && messages[i].content === text){ index=i; break; }
    }
  }
  if (!fitsAnchor(text)) return null;
  const source:ReferenceMessage={role:"user", content:asQuotedReference(text)};
  const first=Math.max(0, messages.length-capacity);
  if(index>=first) {
    return messages.slice(first).map((m,i)=>first+i===index?source:{role:m.role,content:m.content});
  }
  // Reserve exactly one ordinary history slot, never enlarge a tier's window.
  let start=Math.max(0,messages.length-(capacity-1));
  if (index >= 0 && start <= index) start=index+1;
  while(start<messages.length-1 && messages[start].role !== "user") start++;
  return [source,...messages.slice(start).map(m=>({role:m.role,content:m.content}))];
}
