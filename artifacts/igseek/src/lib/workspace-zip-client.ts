import type { Artifact } from "./artifact-payload";
import { isWorkspaceZip, isWorkspaceZipName, MAX_WORKSPACE_ZIP_BYTES, MAX_ZIP_FRAME_CHARS } from "./workspace-zip";

const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const files = new Map<string, { owner: string; name: string; blob: Blob }>();
const MAX_CACHED_ZIPS = 8;
const canonicalBase64 = /^[A-Za-z0-9+/]+={0,2}$/;

// The bytes live only in the receiving tab, never in the renderable artifact
// metadata, cloud/local transcript, or Library. Bounded by count and byte cap.
export function readWorkspaceZipFrame(raw: string, owner: string | null | undefined): Artifact | null {
  if (!owner || raw.length > MAX_ZIP_FRAME_CHARS) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || !idPattern.test(typeof data.id === "string" ? data.id : "") ||
        !isWorkspaceZipName(data.filename) || !Number.isInteger(data.byteLength) ||
        data.byteLength < 22 || data.byteLength > MAX_WORKSPACE_ZIP_BYTES ||
        typeof data.bytesBase64 !== "string" || data.bytesBase64.length !== 4 * Math.ceil(data.byteLength / 3) ||
        !canonicalBase64.test(data.bytesBase64) || files.has(data.id)) return null;
    const rawBytes = atob(data.bytesBase64);
    if (rawBytes.length !== data.byteLength || btoa(rawBytes) !== data.bytesBase64) return null;
    const bytes = Uint8Array.from(rawBytes, element => element.charCodeAt(0));
    if (!isWorkspaceZip(bytes)) return null;
    const blob = new Blob([bytes], { type: "application/zip" });
    if (files.size >= MAX_CACHED_ZIPS) {
      const oldest = files.keys().next().value;
      if (oldest) files.delete(oldest);
    }
    files.set(data.id, { owner, name: data.filename, blob });
    return { kind: "workspace_zip", id: data.id, title: data.filename, language: "zip", content: "", byteLength: blob.size };
  } catch { return null; }
}

export function workspaceZipBlob(artifact: Artifact, owner: string | null | undefined): Blob | undefined {
  if (!owner || artifact.kind !== "workspace_zip" || !isWorkspaceZipName(artifact.title)) return undefined;
  const entry = files.get(artifact.id);
  return entry && entry.owner === owner && entry.name === artifact.title && entry.blob.size === artifact.byteLength
    ? entry.blob : undefined;
}

export function discardWorkspaceZipsExcept(owner: string | null | undefined): void {
  for (const [id, file] of files) {
    if (file.owner !== owner) files.delete(id);
  }
}
