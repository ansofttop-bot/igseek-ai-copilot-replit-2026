import { useState } from "react";
import { Megaphone, Pin, Send, Vote } from "lucide-react";
import { creatorChatCapability, type CreatorChatKind } from "@/lib/creator-chat-contract";
import { useLang } from "@/lib/i18n";
import { useCreatorPersonalization } from "./CreatorCustomization";
import { isCurrentCreatorOwner } from "./creator-request";

import {CreatorCabinet} from "./CreatorAccountEntry";
const pins = [
  ["post", Megaphone, "Посты в канал", "Channel posts"],
  ["idea", Send, "Личные сообщения", "Private messages"],
  ["poll", Vote, "Опросы и уведомления", "Polls and announcements"],
] as const;

// Outside normal history so cleanup, search, sharing and sync never touch creator messages.
export function useCreatorPins(closeDrawer: () => void) {
  const personal = useCreatorPersonalization();
  const ru = useLang() === "ru";
  const [selected, select] = useState<{ uid:string; kind:CreatorChatKind } | null>(null);
  const uid = personal?.ownerId;
  const access = personal?.access;
  if (!uid || !access || !isCurrentCreatorOwner(uid) || !access.capabilities.includes("creator:dashboard")) return {};
  const allowed = pins.filter(([kind]) => access.capabilities.includes(creatorChatCapability[kind]));
  if (!allowed.length) return {};
  return {
    buttons: <section className="ig-creator-pins" aria-label={ru ? "Закреплённые чаты" : "Pinned chats"}>
      <h2><Pin size={13} aria-hidden/>{ru ? "Закреплённые" : "Pinned"}</h2>
      {allowed.map(([kind, Icon, label, name]) =>
        <button type="button" key={kind} data-creator-pin={kind} onClick={() => {closeDrawer(); select({uid, kind});}}>
          <Icon size={17} aria-hidden/><span>{ru ? label : name}</span>
        </button>
      )}
    </section>,
    dialog: selected?.uid === uid && allowed.some(([k])=>k===selected.kind)
      ? <CreatorCabinet key={uid} ownerId={uid} access={access}
          initialKind={selected.kind} onClose={() => select(null)}/> : null
  };
}
