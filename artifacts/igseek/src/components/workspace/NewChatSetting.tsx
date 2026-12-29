import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLang } from "@/lib/i18n";

export type NewChatLayout = "new" | "old";
const key = (owner: string) => "igseek:new-chat-layout:" + owner;

function read(owner: string): NewChatLayout {
  try {
    return localStorage.getItem(key(owner)) === "old" ? "old" : "new";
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
    try {
      localStorage.setItem(key(uid), value);
    } catch {
      /* Session state still works. */
    }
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
      if (event.key === key(owner)) {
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

const labels = {
  ru: ["Экран нового чата", "Новый", "Старый"],
  en: ["New chat screen", "New", "Old"],
  es: ["Pantalla de nuevo chat", "Nueva", "Anterior"],
  fr: ["Écran de discussion", "Nouveau", "Ancien"],
  ar: ["شاشة المحادثة الجديدة", "جديدة", "قديمة"],
};

export function NewChatSetting({
  value,
  onChange,
}: {
  value: NewChatLayout;
  onChange: (choice: NewChatLayout) => void;
}) {
  const [label, modern, classic] = labels[useLang()];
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
            {option === "new" ? modern : classic}
          </button>
        ))}
      </div>
    </div>
  );
}
