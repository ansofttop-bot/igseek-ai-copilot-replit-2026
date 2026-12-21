// Wire limits shared by the authenticated chat exporter and its browser reader.
export const ZIP_FRAME_EVENT = "workspace_zip";
export const MAX_WORKSPACE_ZIP_BYTES = 1024 * 1024;
export const MAX_ZIP_FRAME_CHARS = 4 * Math.ceil(MAX_WORKSPACE_ZIP_BYTES / 3) + 1024;

export function isWorkspaceZipName(name: unknown): name is string {
  return typeof name === "string" && name.length <= 160 &&
    /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_. ()-]*\.zip$/iu.test(name) &&
    name.trim() === name && !name.includes("..") &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\./iu.test(name) &&
    new TextEncoder().encode(name).length <= 180;
}

// Structural envelope check, not an archive reader: never inflate, inspect
// entries' contents, follow entry paths, or execute anything from the archive.
export function isWorkspaceZip(bytes: Uint8Array): boolean {
  if (bytes.length < 22 || bytes.length > MAX_WORKSPACE_ZIP_BYTES) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (at: number) => view.getUint32(at, true);
  const u16 = (at: number) => view.getUint16(at, true);
  if (u32(0) !== 0x04034b50 && u32(0) !== 0x06054b50) return false;
  const minEnd = Math.max(0, bytes.length - 22 - 65535);
  for (let end = bytes.length - 22; end >= minEnd; end--) {
    if (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length) continue;
    if (u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10)) return false;
    const count = u16(end + 10);
    const start = u32(end + 16);
    if (start + u32(end + 12) !== end) return false;
    let offset = start;
    for (let entry = 0; entry < count; entry++) {
      if (offset + 46 > end || u32(offset) !== 0x02014b50 || u16(offset + 34)) return false;
      const local = u32(offset + 42);
      if (local + 30 > start || u32(local) !== 0x04034b50) return false;
      const data = local + 30 + u16(local + 26) + u16(local + 28);
      if (data + u32(offset + 20) > start) return false;
      offset += 46 + u16(offset + 28) + u16(offset + 30) + u16(offset + 32);
    }
    return count ? offset === end && start > 0 : start === 0;
  }
  return false;
}
