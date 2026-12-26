import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { debianWorkspacePaths } from "./debian-agent-runtime";
import { isWorkspaceZipName, isWorkspaceZip, MAX_WORKSPACE_ZIP_BYTES, ZIP_FRAME_EVENT } from "./workspace-zip";

// Use the verified account ID, never a caller/model-selected scope. Hashing
// keeps Firebase IDs that differ only after sanitization in separate folders.
export function chatWorkspaceOwnerScope(ownerId: string): string {
  return "chat_" + createHash("sha256").update(ownerId).digest("hex").slice(0, 59);
}

type ZipFailure = "unavailable" | "too_large" | "invalid_zip";
class ZipError extends Error {
  readonly reason: ZipFailure;
  constructor(reason: ZipFailure) { super(reason); this.reason = reason; }
}
const ZIP_MESSAGES: Record<ZipFailure,string> = {
  unavailable: "Choose an existing .zip in this account's Chat terminal workspace. Workspaces are temporary; if needed, recreate the ZIP with the terminal in this chat.",
  too_large: "The ZIP exceeds the 1 MiB live-chat download limit.",
  invalid_zip: "This file is not a supported ZIP archive. Create a standard, single-volume ZIP in the terminal.",
};

async function readFileBounded(ownerId: string, input: unknown, scope?: string): Promise<{ filename: string; bytes: Buffer }> {
  if (typeof input !== "string" || input.length > 512 || /[\\:\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(input)) throw new ZipError("unavailable");
  const relative = input.startsWith("/workspace/") ? input.slice(11) : input;
  const segments = relative.split("/");
  if (segments.length > 20 || segments.some(s => !s || s === "." || s === "..")) throw new ZipError("unavailable");
  const filename = segments.at(-1);
  if (!isWorkspaceZipName(filename)) throw new ZipError("unavailable");
  const { workspaceDir } = debianWorkspacePaths(scope ?? chatWorkspaceOwnerScope(ownerId));
  const target = path.join(workspaceDir, relative);
  // A workspace or any component may not be a symlink. Verify the opened
  // descriptor too, so checking then opening across a rename cannot export
  // something from another workspace or elsewhere on the host.
  if (await fs.realpath(workspaceDir) !== workspaceDir || await fs.realpath(target) !== target) throw new ZipError("unavailable");
  const file = await fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (await fs.realpath("/proc/self/fd/" + file.fd) !== target) throw new ZipError("unavailable");
    const stat = await file.stat();
    // Reject hard links and special files as well.
    if (!stat.isFile() || stat.nlink !== 1) throw new ZipError("unavailable");
    if (stat.size > MAX_WORKSPACE_ZIP_BYTES) throw new ZipError("too_large");
    const bytes = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size) throw new ZipError("unavailable");
    const archive = bytes.subarray(0, offset);
    if (!isWorkspaceZip(archive)) throw new ZipError("invalid_zip");
    return { filename, bytes: archive };
  } finally { await file.close(); }
}

export async function publishWorkspaceZip(
  ownerId: string | null | undefined, args: unknown,
  send: (event: string, data: string) => void, signal: AbortSignal, scope?: string,
): Promise<{ ok: boolean; message?: string; error?: string }> {
  if (!ownerId || signal.aborted || (scope && !/^export_[0-9a-f-]{36}$/.test(scope))) return { ok: false, error: "ZIP download requires an active signed-in Chat turn." };
  if (!args || typeof args !== "object" || Array.isArray(args) ||
      Object.keys(args).length !== 1 || !Object.hasOwn(args, "path")) return { ok: false, error: ZIP_MESSAGES.unavailable };
  try {
    const { filename, bytes } = await readFileBounded(ownerId, (args as { path: unknown }).path, scope);
    if (signal.aborted) return { ok: false, error: "This chat turn was interrupted." };
    // Only the originating authenticated response carries the bytes. This
    // envelope is not a tool result, message body, Library file, URL, or log.
    send(ZIP_FRAME_EVENT, JSON.stringify({
      id: randomUUID(), filename, byteLength: bytes.length, bytesBase64: bytes.toString("base64"),
    }));
    return { ok: true, message: "The ZIP download card is now attached. Confirm briefly; do not write archive bytes or a made-up link in the reply." };
  } catch (e) {
    return { ok: false, error: ZIP_MESSAGES[e instanceof ZipError ? e.reason : "unavailable"] };
  }
}
