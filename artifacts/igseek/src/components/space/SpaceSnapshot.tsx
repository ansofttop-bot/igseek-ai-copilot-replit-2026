import {useState,useEffect} from "react";
import {Code2,Copy,X} from "lucide-react";
import {SpaceAppPreview} from "./SpaceAppPreview";
import type {Translate} from "./SpaceMarket";
import {isSpaceRasterDataUrl} from "@/lib/space-client";
import type {SpaceSnapshot} from "@/lib/space-contract";
async function copyText(value: string) {
  if (!navigator.clipboard?.writeText) throw new Error("clipboard");
  await navigator.clipboard.writeText(value);
}

export function SnapshotPreview({snapshot, title, t, onRemoveMessage}: {
  snapshot: SpaceSnapshot; title: string; t: Translate; onRemoveMessage?: (index: number) => void;
}) {
  const [codeVisible, setCodeVisible] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  useEffect(() => { setCopyStatus(""); setCodeVisible(false); }, [snapshot.kind]);
  if (snapshot.kind === "chat") return <div className="ig-space-transcript" data-space-transcript>
    {snapshot.messages.map((message, index) => <div key={index} className={"ig-space-message ig-space-message--" + message.role}>
      <div className="ig-space-message-heading">
        <strong>{message.role === "user" ? t("Пользователь", "User") : "IGseek"}</strong>
        {onRemoveMessage && <button type="button" className="ig-space-icon-button" data-space-remove-message={index}
          disabled={snapshot.messages.length <= 1} aria-label={t("Убрать сообщение ", "Remove message ") + (index + 1)}
          onClick={() => onRemoveMessage(index)}><X size={15} aria-hidden="true"/></button>}
      </div>
      <p>{message.content}</p>
    </div>)}
  </div>;
  if (snapshot.kind === "image") return isSpaceRasterDataUrl(snapshot.dataUrl)
    ? <div className="ig-space-image-preview" data-space-image-preview><img src={snapshot.dataUrl} alt={title || t("Опубликованное изображение", "Published image")} draggable={false}/></div>
    : <p role="alert">{t("Формат изображения недоступен.", "Unsupported image format.")}</p>;
  return <div className="ig-space-static-app">
    <SpaceAppPreview html={snapshot.html} title={title || t("Предпросмотр приложения", "App preview")}/>
    <p className="ig-space-muted">{t("Безопасный статический просмотр: скрипты, внешние ресурсы и интерактивные действия отключены.", "Safe static preview: scripts, external resources and interactive actions are disabled.")}</p>
    <div className="ig-space-actions">
      <button type="button" className="ig-space-button" onClick={() => setCodeVisible(value => !value)} aria-expanded={codeVisible}
        data-space-show-source><Code2 size={16} aria-hidden="true"/>{codeVisible ? t("Скрыть код", "Hide source") : t("Исходный код", "Source code")}</button>
      {codeVisible && <button type="button" className="ig-space-button" onClick={() => void copyText(snapshot.html).then(() => setCopyStatus(t("Код скопирован.", "Source copied."))).catch(() => setCopyStatus(t("Не удалось скопировать. Выделите текст вручную.", "Copy failed. Select the text manually.")))}><Copy size={15} aria-hidden="true"/>{t("Скопировать", "Copy")}</button>}
    </div>
    {codeVisible && <pre className="ig-space-source" tabIndex={0} data-space-public-source>{snapshot.html}</pre>}
    {copyStatus && <p role="status" className="ig-space-muted">{copyStatus}</p>}
  </div>;
}

