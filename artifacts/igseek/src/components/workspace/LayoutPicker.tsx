import { useId, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Eye, X } from "lucide-react";
import { useLang, useT } from "@/lib/i18n";
import { getStoredTheme } from "@/lib/theme";
import type { NewChatLayout } from "@/lib/chat-layout";
import { layoutLabels, layoutNames } from "./NewChatSetting";
import { NewChatWelcome, greetings } from "./NewChatWelcome";
import { Welcome } from "./Welcome";
import { Header } from "./WorkspaceShell";
import "./layout-picker.css";

const copy = {
  ru: {
    new: "Капсула вверху, три приветствия и обновлённое боковое меню.",
    old: "Отдельные кнопки, карточки подсказок и привычное боковое меню.",
    preview: "Посмотреть",
    notice: "Попробуйте Signature",
    enable: "Включить Signature",
    greetings: "В новом чате случайно появляется одно из трёх приветствий.",
    cards: "Листайте карточки в чате, чтобы выбрать подсказку для первого сообщения.",
  },
  en: {
    new: "A pill-shaped header, three greetings and a redesigned sidebar.",
    old: "Separate controls, stacked suggestions and the familiar sidebar.",
    preview: "Preview",
    notice: "Try Signature",
    enable: "Use Signature",
    greetings: "Each new chat shows one of three greetings at random.",
    cards: "Browse the cards in chat to pick a suggestion for your first message.",
  },
  es: {
    new: "Cabecera en forma de cápsula, tres saludos y menú lateral renovado.",
    old: "Botones separados, sugerencias apiladas y el menú lateral habitual.",
    preview: "Vista previa",
    notice: "Prueba Signature",
    enable: "Usar Signature",
    greetings: "Cada chat nuevo muestra uno de los tres saludos al azar.",
    cards: "Explora las tarjetas del chat para elegir una sugerencia para tu primer mensaje.",
  },
  fr: {
    new: "En-tête en capsule, trois messages d’accueil et menu latéral repensé.",
    old: "Boutons séparés, cartes de suggestions et menu latéral habituel.",
    preview: "Aperçu",
    notice: "Essayez Signature",
    enable: "Activer Signature",
    greetings: "Chaque nouveau chat affiche au hasard l’un des trois messages d’accueil.",
    cards: "Parcourez les cartes du chat pour choisir une suggestion de premier message.",
  },
  ar: {
    new: "شريط علوي بشكل كبسولة وثلاث تحيات وقائمة جانبية محدّثة.",
    old: "أزرار منفصلة وبطاقات اقتراحات متراكبة وقائمة جانبية مألوفة.",
    preview: "معاينة",
    notice: "جرّب Signature",
    enable: "تفعيل Signature",
    greetings: "تظهر إحدى التحيات الثلاث عشوائيًا في كل محادثة جديدة.",
    cards: "تصفّح البطاقات في المحادثة لاختيار اقتراح لرسالتك الأولى.",
  },
};

const noop = () => {};

function Preview({ layout, onEnable }: { layout: NewChatLayout; onEnable?: () => void }) {
  const lang = useLang();
  const text = copy[lang];
  const t = useT();
  const [index, setIndex] = useState(0);
  const signature = layout === "new";
  return (
    <Dialog.Root onOpenChange={() => setIndex(0)}>
      <Dialog.Trigger
        type="button"
        className="ig-layout-preview"
        aria-label={text.preview + " " + layoutNames[layout]}
      >
        <Eye size={16} aria-hidden />
        {text.preview}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="ig-layout-overlay">
          <Dialog.Content className="ig-layout-dialog">
            <div className="flex items-center justify-between gap-2">
              <Dialog.Title className="text-lg font-semibold">{layoutNames[layout]}</Dialog.Title>
              <Dialog.Close type="button" className="ig-layout-close" aria-label={t("Close")}>
                <X size={18} />
              </Dialog.Close>
            </div>
            <Dialog.Description className="text-sm text-start">
              {signature ? text.greetings : text.cards}
            </Dialog.Description>
            {/* Real chat components, isolated from navigation, history and draft input. */}
            <div inert className="seek-shell" data-page="chat" data-new-chat="true" data-chat-layout={layout}>
              <Header chooseModel={noop} wave={noop} />
              {signature ? (
                <NewChatWelcome
                  key={index}
                  previewLayout={greetings[index]}
                  theme={getStoredTheme()}
                  onPick={noop}
                  show
                />
              ) : (
                <Welcome onPick={noop} />
              )}
            </div>
            {signature && (
              <div role="group" aria-label={text.greetings} className="flex justify-center gap-2">
                {greetings.map((name, i) => (
                  <button
                    type="button"
                    key={name}
                    className="ig-layout-page"
                    aria-pressed={i === index}
                    onClick={() => setIndex(i)}
                  >
                    {(i + 1).toLocaleString(lang)}
                  </button>
                ))}
              </div>
            )}
            {onEnable && (
              <Dialog.Close type="button" className="ig-layout-enable" onClick={onEnable}>
                {text.enable}
              </Dialog.Close>
            )}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function LayoutPicker({
  value,
  onChange,
  disabled,
}: {
  value: NewChatLayout;
  onChange: (choice: NewChatLayout) => void;
  disabled: boolean;
}) {
  const lang = useLang();
  const group = useId();
  return (
    <fieldset className="ig-layout-picker" disabled={disabled}>
      <legend className="mb-2 text-sm font-semibold">{layoutLabels[lang]}</legend>
      <div className="grid grid-cols-2 gap-2">
        {(["new", "old"] as const).map((layout) => (
          <div className="ig-layout-option" key={layout}>
            <label>
              <input
                className="sr-only"
                type="radio"
                name={group}
                value={layout}
                checked={value === layout}
                onChange={() => onChange(layout)}
              />
              <span className="flex items-center justify-between gap-1 font-semibold text-sm">
                <bdi>{layoutNames[layout]}</bdi>
                <span className="ig-layout-check">{value === layout && <Check size={12} aria-hidden />}</span>
              </span>
              <span className="text-xs">{copy[lang][layout]}</span>
            </label>
            <Preview layout={layout} />
          </div>
        ))}
      </div>
    </fieldset>
  );
}

export function SignatureNotice({ owner, onEnable }: { owner: string; onEnable: () => void }) {
  const text = copy[useLang()];
  const t = useT();
  const key = "igseek:signature-dismissed:" + owner;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  function dismiss() {
    setHidden(true);
    try {
      localStorage.setItem(key, "1");
    } catch {
      /* Storage is unavailable. */
    }
  }
  if (hidden) return null;
  return (
    <aside className="ig-signature-notice">
      <div>
        <strong className="text-sm">{text.notice}</strong>
        <div className="text-xs">{text.new}</div>
        <Preview layout="new" onEnable={onEnable} />
      </div>
      <button
        type="button"
        className="ig-layout-close"
        onClick={dismiss}
        aria-label={t("Close") + " · " + text.notice}
      >
        <X size={17} />
      </button>
    </aside>
  );
}
