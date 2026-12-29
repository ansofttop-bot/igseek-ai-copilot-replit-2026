import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "@/lib/i18n";
import { cacheChatLayout, chatLayoutKey, type NewChatLayout } from "@/lib/chat-layout";

function read(owner: string): NewChatLayout {
  try {
    return localStorage.getItem(chatLayoutKey(owner)) === "old" ? "old" : "new";
  } catch {
    return "new";
  }
}

export function useNewChatLayout(owner?: string) {
  const fallback = useMemo<NewChatLayout>(() => (owner ? read(owner) : "new"), [owner]);
  const [choice, setChoice] = useState<{ owner: string; value: NewChatLayout }>();
  const pending = useRef<{ owner: string; value: NewChatLayout } | null>(null);
  const apply = useCallback((uid: string, value: NewChatLayout) => {
    setChoice({ owner: uid, value });
    cacheChatLayout(uid, value);
  }, []);
  const fromProfile = useCallback(
    (uid: string, value: unknown) => {
      if (value !== "new" && value !== "old") return;
      // A delayed initial profile read must not undo a change made during login.
      if (pending.current?.owner === uid && pending.current.value !== value) return;
      pending.current = null;
      apply(uid, value);
    },
    [apply],
  );
  useEffect(() => {
    if (!owner) return;
    const sync = (event: StorageEvent) => {
      if (event.key === chatLayoutKey(owner)) {
        pending.current = null;
        setChoice({ owner, value: read(owner) });
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [owner]);
  const select = (value: NewChatLayout) => {
    if (!owner) return;
    pending.current = { owner, value };
    apply(owner, value);
  };
  return { value: owner && choice?.owner === owner ? choice.value : fallback, select, fromProfile };
}

export const layoutNames = { new: "Signature", old: "Classic" };
export const layoutLabels = {
  ru: "Дизайн чата и меню",
  en: "Chat and sidebar",
  es: "Diseño de chat y menú",
  fr: "Chat et menu",
  ar: "تصميم المحادثة والقائمة",
};

export function NewChatSetting({
  value,
  onChange,
}: {
  value: NewChatLayout;
  onChange: (choice: NewChatLayout) => void;
}) {
  const label = layoutLabels[useLang()];
  return (
    <div className="ig-start-setting">
      <span>{label}</span>
      <div role="group" aria-label={label}>
        {(["new", "old"] as const).map((option) => (
          <button
            type="button"
            key={option}
            data-chat-layout-option={option}
            aria-pressed={value === option}
            onClick={() => onChange(option)}
          >
            {layoutNames[option]}
          </button>
        ))}
      </div>
    </div>
  );
}
