export { normalizeConnectorHttpsLink as publicHttpsDestination } from "./device-connector-link.ts";
export const BROWSER_DEVICE_TASKS = ["save_text", "choose_text_files", "open_https_link"] as const;
export const TERMINAL_DEVICE_TASKS = ["disk_space", "git_status"] as const;
export type DeviceTaskKind = typeof BROWSER_DEVICE_TASKS[number] | typeof TERMINAL_DEVICE_TASKS[number];
export type SharedTextFile = { name: string; size: number };
export const MAX_SHARED_FILES = 20;
export const MAX_SHARED_FILE_SIZE = 50 * 1024 * 1024;

export function safeTextFilename(name: string): boolean {
  return name.length <= 100 && /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_. -]*\.(txt|md)$/iu.test(name)
    && !name.includes("..") && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\./iu.test(name);
}

// Keep only reviewed metadata. No file handles, contents, URLs or relative paths are retained.
export function selectedTextFileMetadata(files: ArrayLike<Pick<File, "name" | "size">>): SharedTextFile[] {
  return Array.from({length: Math.min(files.length, MAX_SHARED_FILES)}, (_, i) => files[i])
    .filter(({name, size}) => safeTextFilename(name) && Number.isSafeInteger(size) && size >= 0 && size <= MAX_SHARED_FILE_SIZE)
    .map(({name, size}) => ({name, size}));
}
