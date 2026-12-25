import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Download } from "lucide-react";
import { useLang } from "../../lib/i18n";
import { saveChatFile } from "../../lib/save-chat-file";
import { cachedWorkbookWriter, loadWorkbookWriter, makeTableFile, WorkbookLimitError } from "../../lib/table-workbook";
import { tableToTSV } from "../../lib/table-clipboard";

const labels = {
  en: ["Copy table", "Table copied", "Couldn’t copy the table"],
  ru: ["Скопировать таблицу", "Таблица скопирована", "Не удалось скопировать таблицу"],
  es: ["Copiar tabla", "Tabla copiada", "No se pudo copiar la tabla"],
  fr: ["Copier le tableau", "Tableau copié", "Impossible de copier le tableau"],
  ar: ["نسخ الجدول", "تم نسخ الجدول", "تعذّر نسخ الجدول"],
} as const;

const excelLabels = {
  en: { download: "Download Excel (.xlsx)", loading: "Preparing Excel file…", ready: "File ready. Tap Download Excel again to save it.", error: "Couldn’t download the table. Try Copy table instead.", limit: "This table exceeds an Excel limit. Use Copy table instead.", unsupported: "This app can’t save this file. Open the chat in your browser." },
  ru: { download: "Скачать Excel (.xlsx)", loading: "Подготавливаем файл Excel…", ready: "Файл готов. Нажмите «Скачать Excel» ещё раз, чтобы сохранить.", error: "Не удалось скачать таблицу. Попробуйте её скопировать.", limit: "Таблица превышает ограничения Excel. Скопируйте её вместо скачивания.", unsupported: "Эта версия приложения не сохраняет файл. Откройте чат в браузере." },
  es: { download: "Descargar Excel (.xlsx)", loading: "Preparando el archivo Excel…", ready: "Archivo listo. Pulsa Descargar Excel de nuevo para guardarlo.", error: "No se pudo descargar la tabla. Prueba a copiarla.", limit: "La tabla supera los límites de Excel. Prueba a copiarla.", unsupported: "Esta aplicación no puede guardar el archivo. Abre el chat en tu navegador." },
  fr: { download: "Télécharger Excel (.xlsx)", loading: "Préparation du fichier Excel…", ready: "Fichier prêt. Appuyez à nouveau sur Télécharger Excel pour l’enregistrer.", error: "Téléchargement impossible. Essayez de copier le tableau.", limit: "Ce tableau dépasse les limites d’Excel. Essayez de le copier.", unsupported: "Cette application ne peut pas enregistrer le fichier. Ouvrez la conversation dans votre navigateur." },
  ar: { download: "تنزيل Excel (.xlsx)", loading: "جارٍ تجهيز ملف Excel…", ready: "الملف جاهز. اضغط على تنزيل Excel مجددًا لحفظه.", error: "تعذّر تنزيل الجدول. جرّب نسخ الجدول.", limit: "يتجاوز الجدول حدود Excel. جرّب نسخه.", unsupported: "لا يمكن لهذا التطبيق حفظ الملف. افتح المحادثة في متصفحك." },
} as const;

export function CopyableMarkdownTable({ children }: { children?: ReactNode }) {
  const lang = useLang();
  const [copy, success, failure] = labels[lang];
  const excel = excelLabels[lang];
  const exporting = useRef(false);
  const [exportState, setExportState] = useState<"idle" | "loading" | "ready" | "error" | "unsupported" | "limit">("idle");
  const ref = useRef<HTMLTableElement>(null);
  const pending = useRef(false);
  const [result, setResult] = useState<"idle" | "ok" | "error">("idle");
  useEffect(() => {
    if (result !== "ok") return;
    const id = setTimeout(() => setResult("idle"), 2200);
    return () => clearTimeout(id);
  }, [result]);

  const copyTable = async () => {
    if (!ref.current || pending.current) return;
    pending.current = true;
    setResult("idle");
    try {
      await navigator.clipboard.writeText(tableToTSV(ref.current));
      setResult("ok");
    } catch {
      setResult("error");
    } finally {
      pending.current = false;
    }
  };

  const downloadTable = async () => {
    if (exporting.current || !ref.current) return;
    exporting.current = true;
    try {
      let writer = cachedWorkbookWriter();
      if (!writer) {
        setExportState("loading");
        writer = await loadWorkbookWriter();
        // Native file sharing needs a fresh tap. Never try to share after waiting
        // for the writer chunk; the next tap builds and passes the file synchronously.
        if (typeof navigator.share === "function" && typeof navigator.canShare === "function") {
          setExportState("ready");
          return;
        }
      }
      if (!ref.current) return;
      const file = makeTableFile(ref.current, writer);
      const saving = saveChatFile(file);
      setExportState("idle");
      const outcome = await saving;
      if (outcome === "unsupported") setExportState("unsupported");
      // A dismissed native share sheet is not a successful download.
    } catch (error) {
      setExportState(error instanceof WorkbookLimitError ? "limit" : "error");
    } finally {
      exporting.current = false;
    }
  };

  const Icon = result === "ok" ? Check : Copy;
  return <div className="my-3 w-full min-w-0 max-w-full overflow-hidden rounded-[14px] border border-zinc-200/80 bg-white/85 dark:border-white/[0.09] dark:bg-black/25">
    <div className="not-prose flex flex-wrap items-center justify-end gap-x-2 border-b border-zinc-200/70 px-2 dark:border-white/[0.07]">
      <span role="status" className="text-xs text-zinc-700 dark:text-zinc-300">
        {result === "error" ? failure : result === "ok" ? success : ""}
      </span>
      <button type="button" onClick={copyTable}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current dark:text-zinc-300 dark:hover:bg-white/[0.08]">
        <Icon size={15} aria-hidden="true" /><span>{copy}</span>
      </button>
      <button type="button" onClick={downloadTable} aria-busy={exportState === "loading"}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current dark:text-zinc-300 dark:hover:bg-white/[0.08]">
        <Download size={15} aria-hidden="true" /><span>{excel.download}</span>
      </button>
      <span role="status" className={exportState === "idle" ? "sr-only" : "basis-full px-1 pb-1 text-start text-xs text-zinc-700 dark:text-zinc-300"}>
        {exportState === "idle" ? "" : excel[exportState]}
      </span>
    </div>
    <div className="w-full min-w-0 max-w-full overflow-x-auto">
      <table ref={ref} className="my-0 w-full border-collapse text-start text-xs tabular-nums sm:text-[13px]">{children}</table>
    </div>
  </div>;
}
