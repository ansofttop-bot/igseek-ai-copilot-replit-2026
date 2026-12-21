import { motion } from "motion/react";
import { BookOpen, Download, FileCode } from "lucide-react";
import { toast } from "sonner";
import { addFileToUnifiedLibrary } from "@/lib/unified-library";
import { downloadBrowserFile } from "@/lib/download-browser-file";
import { saveAndroidText } from "@/lib/save-android-text";
import type { Artifact } from "@/lib/artifact-payload";

export function ArtifactCard({ artifact, t }: { artifact: Artifact; t: (s: string) => string }) {
  const extFor = (lang: string) => {
    const map: Record<string, string> = {
      html: "html", css: "css", javascript: "js", js: "js",
      typescript: "ts", ts: "ts", tsx: "tsx", jsx: "jsx",
      python: "py", py: "py", json: "json", yaml: "yml", yml: "yml",
      sql: "sql", markdown: "md", md: "md", bash: "sh", sh: "sh",
      text: "txt", txt: "txt",
    };
    return map[lang.toLowerCase()] ?? "txt";
  };
  const slug = artifact.title
    .toLowerCase()
    .replace(/[^a-z0-9\u0400-\u04ff]+/gi, "-")
    .replace(/^-+|-+$/g, "") || "artifact";
  const filename = `${slug}.${extFor(artifact.language)}`;

  const download = async () => {
    try {
      const nativeSave = saveAndroidText(filename, artifact.content || "");
      if (nativeSave) {
        if (await nativeSave === "saved") toast.success(t("File saved on device."));
        return;
      }
      await downloadBrowserFile(filename, undefined, artifact.content || "");
      toast.success(`${t("File downloaded:")} ${filename}`);
    } catch (e: any) {
      toast.error(t(e?.message || "Download failed"));
    }
  };

  const saveToLibrary = async () => {
    try {
      const file = new File([artifact.content], filename, { type: "text/plain;charset=utf-8" });
      await addFileToUnifiedLibrary(file, { taskTitle: artifact.title });
      toast.success(`${t("Saved to Library:")} ${artifact.title}`);
    } catch (e: any) {
      toast.error(e?.message || t("Failed to save to Library"));
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="group relative flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 w-full max-w-full min-w-0 overflow-hidden rounded-[18px] border border-zinc-200/80 dark:border-white/[0.09] bg-white/90 dark:bg-[#151518] p-3 hover:border-zinc-300 dark:hover:border-white/15 transition-colors"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.04]">
          <FileCode className="h-4.5 w-4.5 text-brand" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium text-zinc-900 dark:text-zinc-100">{artifact.title}</div>
          <div className="truncate text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
            {t("Code")} · {artifact.language.toUpperCase()}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => void saveToLibrary()}
          title={t("Save to Library")}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-[12px] font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t("Library")}</span>
        </button>
        <button
          type="button"
          onClick={download}
          title={t("Download")}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 hover:bg-zinc-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] px-2.5 py-1.5 text-[12px] font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t("Download")}</span>
        </button>
      </div>
    </motion.div>
  );
}
