// Device-only: one user-picked note in, a separate download out. Nothing here
// takes a path, requests write access, or sends the file to an API.
export const NOTE_BYTES = 256 * 1024;
type NoteFile = Pick<File, "name" | "size" | "arrayBuffer">;
export type NoteCopy = { filename: string; text: string };

export async function makeNoteCopy(file: NoteFile, reply: string, en: boolean): Promise<NoteCopy> {
  const match = /^([^.][^/\\]*)\.(txt|md)$/iu.exec(file.name);
  // Reject hidden names, path separators, controls and bidirectional overrides.
  if (!match || /[/\\\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(file.name)) {
    throw Error(en ? "Choose a .txt or .md note." : "Выберите заметку .txt или .md.");
  }
  if (file.size > NOTE_BYTES) throw Error(en ? "Choose a note no larger than 256 KiB." : "Выберите заметку не больше 256 КиБ.");
  const encoder = new TextEncoder();
  if (!reply.trim() || reply.length > NOTE_BYTES || encoder.encode(reply).length > NOTE_BYTES)
    throw Error(en ? "The reply is empty or too large to add (256 KiB limit)." : "Ответ пуст или слишком велик (до 256 КиБ).");
  const buffer = await file.arrayBuffer();
  let original: string;
  try {
    // Preserve a UTF-8 BOM, indentation, line endings and all original bytes.
    original = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer);
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/.test(original)) throw Error();
  } catch {
    throw Error(en ? "This note must be plain UTF-8 text." : "Нужна текстовая заметка в кодировке UTF-8.");
  }
  const nl = original.match(/\r\n|\n|\r/)?.[0] ?? "\n";
  const lastBreaks = (original.slice(-4).match(/[\r\n]+$/)?.[0] ?? "").replace(/\r\n/g, "\n").length;
  const prefix = !original || original === "\uFEFF" || lastBreaks >= 2 ? "" : lastBreaks ? nl : nl + nl;
  // Limit the stem by UTF-8 bytes, not UTF-16 units. Even a long CJK name
  // should fit comfortably within common desktop filename limits.
  let stem = "", bytes = 0;
  for (const char of match[1]) {
    const n = encoder.encode(char).length; if (bytes + n > 160) break;
    stem += char; bytes += n;
  }
  return { filename: stem + "-igseek." + match[2].toLowerCase(), text: original + prefix + reply.replace(/\r\n|\r|\n/g, nl) };
}
