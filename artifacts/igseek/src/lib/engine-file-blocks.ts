export interface ParsedEngineResult {
  filesMap: Record<string, string>;
  updatedList: string[];
  cleanChatText: string;
}

/**
 * Extracts generated project files from streamed markdown fences (` ```file:path ` or ` ```tsx `)
 * plus any structured SSE `artifact` events.
 */
export function parseEngineFileBlocks(
  rawText: string,
  extraArtifacts: Array<{ title?: string; language?: string; content?: string }> = [],
  mode: "generate" | "explicit-files" | "reference" = "generate",
): ParsedEngineResult {
  if(mode==="reference")return {filesMap:{},updatedList:[],cleanChatText:rawText.trim()};
  const newFilesMap: Record<string, string> = {};
  const updatedList: string[] = [];

  const fileRegex = /```file:\s*([^\r\n`]+?)\s*\r?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = fileRegex.exec(rawText)) !== null) {
    const filePath = match[1].trim().replace(/^['"]|['"]$/g, "");
    const fileContent = match[2].trim();
    if (filePath && fileContent) {
      if (!(filePath in newFilesMap)) updatedList.push(filePath);
      newFilesMap[filePath] = fileContent;
    }
  }

  for (const art of extraArtifacts) {
    const content = typeof art.content === "string" ? art.content.trim() : "";
    if (!content) continue;
    const rawTitle = (art.title || "src/App.tsx").trim();
    const ext =
      art.language === "css"
        ? "css"
        : art.language === "html"
          ? "html"
          : art.language === "json"
            ? "json"
            : "tsx";
    const filePath = rawTitle.includes(".") ? rawTitle : `src/${rawTitle.replace(/[^\w.-]+/g, "_")}.${ext}`;
    if (!(filePath in newFilesMap)) updatedList.push(filePath);
    newFilesMap[filePath] = content;
  }

  if (mode === "generate" && updatedList.length === 0) {
    const codeFence = /```(?:tsx|jsx|typescript|javascript|html)?\s*\r?\n([\s\S]*?)```/i.exec(rawText);
    if (codeFence && codeFence[1] && codeFence[1].trim()) {
      const code = codeFence[1].trim();
      const target = /<!doctype html/i.test(code) ? "index.html" : "src/App.tsx";
      newFilesMap[target] = code;
      updatedList.push(target);
    }
  }

  const cleanChatText = rawText.replace(/```file:\s*[^\r\n`]*\r?\n[\s\S]*?```/g, "").trim();
  return {
    filesMap: newFilesMap,
    updatedList,
    cleanChatText,
  };
}
