import { useMemo } from "react";
import { buildEnginePreviewHtml } from "@/lib/engine-preview";

// Loading the TSX parser belongs to Engine Preview, not the initial Chat bundle.
export default function EnginePreviewFrame({ files, title }: { files: Record<string, string>; title: string }) {
  const html = useMemo(() => buildEnginePreviewHtml(files), [files]);
  return <iframe title={title} srcDoc={html} sandbox="allow-scripts allow-forms"
    referrerPolicy="no-referrer" className="ig-linear-preview-frame h-full w-full border-0" />;
}
