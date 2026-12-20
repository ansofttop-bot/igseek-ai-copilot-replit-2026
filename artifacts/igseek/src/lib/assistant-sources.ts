import { extractDocumentTextFromBytes, looksCorruptedBinaryString, sanitizeTextForApi } from "./word-parser";

export const SOURCE_LIMIT = 3;
export const SOURCE_CHARS = 12_000;
export const SOURCE_NAME = 160;
export const FILE_BYTES = 512 * 1024;
export const LOCAL_FORMATS = ".txt,.md,.markdown,.csv,.tsv,.json,.rtf";
export type SourceEvidence = { name: string; text: string };
export type SourceDraft = SourceEvidence & { clipped: boolean };

export function sourceExcerpt(name: string, value: string): SourceDraft | null {
  if (!name.trim() || !value || value.startsWith("data:") || value.includes("\0") || looksCorruptedBinaryString(value)) return null;
  const text = sanitizeTextForApi(value).trim();
  const label = sanitizeTextForApi(name).replace(/[\r\n\t\u202A-\u202E\u2066-\u2069]/g, " ").trim().slice(0, SOURCE_NAME);
  if (!text || !label) return null;
  return {
    name: label,
    text: sanitizeTextForApi(text.slice(0, SOURCE_CHARS)), clipped: text.length > SOURCE_CHARS,
  };
}

export async function readSourceFile(file: File, en: boolean): Promise<SourceDraft> {
  const ext = "." + file.name.split(".").pop()?.toLowerCase();
  if (!LOCAL_FORMATS.split(",").includes(ext)) throw Error(en ? "Choose a TXT, Markdown, CSV, TSV, JSON or RTF file." : "Выберите файл TXT, Markdown, CSV, TSV, JSON или RTF.");
  if (file.size > FILE_BYTES) throw Error(en ? "The file exceeds 512 KB. Choose a smaller excerpt." : "Файл больше 512 КБ. Выберите меньший фрагмент.");
  const invalid = () => Error(en ? "No readable text found. For plain text, use UTF-8." : "Не удалось прочитать текст. Для обычного текста используйте UTF-8.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let raw: string;
  if (ext === ".rtf") {
    if (!new TextDecoder().decode(bytes.subarray(0, 9)).startsWith("{\\rtf")) throw invalid();
    raw = await extractDocumentTextFromBytes(bytes, file.name, "application/rtf");
  } else {
    try { raw = new TextDecoder("utf-8", {fatal:true}).decode(bytes); } catch { throw invalid(); }
  }
  const result = sourceExcerpt(file.name, raw);
  if (!result) throw invalid();
  return result;
}
