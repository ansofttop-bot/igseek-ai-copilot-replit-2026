import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { LOCAL_MODEL_CHUNK_SIZE, LOCAL_MODEL_SOURCE, getLocalModelDownloadUrl, type LocalModelAsset, type LocalModelDefinition, parseContentRange, validateRangeResponse } from "./local-models.ts";

type WritableFile = {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
  abort?: () => Promise<void>;
};

type OpfsFile = {
  getFile(): Promise<File>;
  createWritable(): Promise<WritableFile>;
};

type OpfsDirectory = {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirectory>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFile>;
  removeEntry(name: string): Promise<void>;
};

type OpfsStorage = {
  getDirectory(): Promise<OpfsDirectory>;
  estimate?: () => Promise<{ quota?: number; usage?: number }>;
};

export type LocalModelProgress = {
  phase: "downloading" | "verifying";
  file: string;
  loaded: number;
  total: number;
};

function isNotFound(error: unknown): boolean {
  return error instanceof DOMException && error.name === "NotFoundError";
}

function storageApi(): OpfsStorage {
  if (!globalThis.isSecureContext || !("storage" in navigator)) {
    throw new Error("Local model storage requires a secure browser context (HTTPS or localhost).");
  }
  const storage = navigator.storage as Navigator["storage"] & Partial<OpfsStorage>;
  if (typeof storage.getDirectory !== "function") {
    throw new Error("This browser does not support persistent local model storage (Origin Private File System).");
  }
  return storage as OpfsStorage;
}

async function getModelDirectory(model: LocalModelDefinition, create: boolean): Promise<OpfsDirectory> {
  const root = await storageApi().getDirectory();
  const models = await root.getDirectoryHandle("igseek-local-models", { create });
  return models.getDirectoryHandle(`${model.id}-${model.revision.slice(0, 12)}`, { create });
}

async function getFileHandle(
  directory: OpfsDirectory,
  path: string,
  create: boolean,
): Promise<{ parent: OpfsDirectory; name: string; handle: OpfsFile }> {
  const parts = path.split("/");
  const name = parts.pop();
  if (!name || parts.some((part) => !part || part === "." || part === "..")) {
    throw new Error(`Invalid model file path: ${path}`);
  }
  let parent = directory;
  for (const part of parts) {
    parent = await parent.getDirectoryHandle(part, { create });
  }
  return { parent, name, handle: await parent.getFileHandle(name, { create }) };
}

async function existingFile(directory: OpfsDirectory, path: string): Promise<File | null> {
  try {
    return await (await getFileHandle(directory, path, false)).handle.getFile();
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

async function removeFile(directory: OpfsDirectory, path: string): Promise<void> {
  try {
    const { parent, name } = await getFileHandle(directory, path, false);
    await parent.removeEntry(name);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

function chunkPath(asset: LocalModelAsset, index: number): string {
  const safeName = asset.path.replaceAll("/", "__");
  return `partial/${safeName}/chunk-${index}.part`;
}

async function hashFile(file: File, onProgress?: (loaded: number) => void): Promise<string> {
  const hash = sha256.create();
  const reader = file.stream().getReader();
  let loaded = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      loaded += value.byteLength;
      onProgress?.(loaded);
    }
  } finally {
    reader.releaseLock();
  }
  return bytesToHex(hash.digest());
}

async function hasExpectedHash(file: File, asset: LocalModelAsset, onProgress?: (loaded: number) => void): Promise<boolean> {
  if (file.size !== asset.size) return false;
  return (await hashFile(file, onProgress)) === asset.sha256;
}

async function checkCapacity(requiredBytes: number): Promise<void> {
  const estimate = await storageApi().estimate?.();
  if (estimate?.quota === undefined || estimate.usage === undefined) return;
  const available = Math.max(0, estimate.quota - estimate.usage);
  if (available < requiredBytes) {
    const requiredMiB = Math.ceil(requiredBytes / (1024 * 1024));
    const availableMiB = Math.floor(available / (1024 * 1024));
    throw new Error(`Not enough browser storage: about ${requiredMiB} MiB is needed for the next file and temporary assembly, but only ${availableMiB} MiB is available.`);
  }
}

function validateAssetPath(path: string): void {
  if (!path || path.startsWith("/") || path.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error(`Unsafe model file path: ${path}`);
  }
}

async function countValidChunks(
  directory: OpfsDirectory,
  asset: LocalModelAsset,
): Promise<{ bytes: number; paths: string[] }> {
  let bytes = 0;
  const paths: string[] = [];
  const count = Math.ceil(asset.size / LOCAL_MODEL_CHUNK_SIZE);
  for (let index = 0; index < count; index += 1) {
    const path = chunkPath(asset, index);
    const file = await existingFile(directory, path);
    if (!file) continue;
    const start = index * LOCAL_MODEL_CHUNK_SIZE;
    const expectedSize = Math.min(LOCAL_MODEL_CHUNK_SIZE, asset.size - start);
    if (file.size === expectedSize) {
      bytes += file.size;
      paths.push(path);
    } else {
      await removeFile(directory, path);
    }
  }
  return { bytes, paths };
}

async function downloadRange(
  model: LocalModelDefinition,
  asset: LocalModelAsset,
  start: number,
  end: number,
  signal: AbortSignal,
): Promise<Blob> {
  const response = await fetch(getLocalModelDownloadUrl(model, asset), {
    headers: { Range: `bytes=${start}-${end}` },
    signal,
  });
  const blob = await response.blob();
  if (!validateRangeResponse(response.status, response.headers.get("content-range"), blob.size, start, end, asset.size)) {
    const range = parseContentRange(response.headers.get("content-range"));
    throw new Error(
      `The model host returned an invalid byte range for ${asset.path} (${response.status}${range ? `, ${range.start}-${range.end}/${range.total}` : ""}). Retry the download when the connection is stable.`,
    );
  }
  return blob;
}

async function assembleFile(directory: OpfsDirectory, asset: LocalModelAsset, chunkPaths: string[]): Promise<File> {
  const { handle } = await getFileHandle(directory, asset.path, true);
  const writer = await handle.createWritable();
  try {
    for (const path of chunkPaths) {
      const chunk = await existingFile(directory, path);
      if (!chunk) throw new Error(`A saved download chunk is missing for ${asset.path}. Resume the download.`);
      await writer.write(chunk);
    }
    await writer.close();
  } catch (error) {
    await writer.abort?.();
    throw error;
  }
  return handle.getFile();
}

export async function isLocalModelDownloaded(model: LocalModelDefinition): Promise<boolean> {
  const directory = await getModelDirectory(model, false).catch((error: unknown) => {
    if (isNotFound(error)) return null;
    throw error;
  });
  if (!directory) return false;
  for (const asset of model.assets) {
    const file = await existingFile(directory, asset.path);
    if (!file || file.size !== asset.size) return false;
  }
  return true;
}

export async function downloadLocalModel(
  model: LocalModelDefinition,
  signal: AbortSignal,
  onProgress: (progress: LocalModelProgress) => void,
): Promise<void> {
  const directory = await getModelDirectory(model, true);
  const total = model.assets.reduce((sum, asset) => sum + asset.size, 0);
  let completed = 0;

  for (const asset of model.assets) {
    validateAssetPath(asset.path);
    if (signal.aborted) throw new DOMException("Download cancelled.", "AbortError");

    onProgress({ phase: "verifying", file: asset.path, loaded: completed, total });
    const existing = await existingFile(directory, asset.path);
    if (existing && await hasExpectedHash(existing, asset)) {
      completed += asset.size;
      onProgress({ phase: "downloading", file: asset.path, loaded: completed, total });
      continue;
    }
    if (existing) await removeFile(directory, asset.path);

    const partials = await countValidChunks(directory, asset);
    await checkCapacity((asset.size - partials.bytes) + asset.size);
    let downloadedBytes = partials.bytes;
    onProgress({ phase: "downloading", file: asset.path, loaded: completed + downloadedBytes, total });
    const chunkCount = Math.ceil(asset.size / LOCAL_MODEL_CHUNK_SIZE);
    const chunkPaths = new Set(partials.paths);

    for (let index = 0; index < chunkCount; index += 1) {
      if (signal.aborted) throw new DOMException("Download cancelled.", "AbortError");
      const path = chunkPath(asset, index);
      if (chunkPaths.has(path)) continue;
      const start = index * LOCAL_MODEL_CHUNK_SIZE;
      const end = Math.min(asset.size - 1, start + LOCAL_MODEL_CHUNK_SIZE - 1);
      const blob = await downloadRange(model, asset, start, end, signal);
      const { handle } = await getFileHandle(directory, path, true);
      const writer = await handle.createWritable();
      await writer.write(blob);
      await writer.close();
      chunkPaths.add(path);
      downloadedBytes += blob.size;
      onProgress({ phase: "downloading", file: asset.path, loaded: completed + downloadedBytes, total });
    }

    onProgress({ phase: "verifying", file: asset.path, loaded: completed, total });
    const orderedChunkPaths = Array.from({ length: chunkCount }, (_, index) => chunkPath(asset, index));
    const assembled = await assembleFile(directory, asset, orderedChunkPaths);
    if (!(await hasExpectedHash(assembled, asset))) {
      await removeFile(directory, asset.path);
      for (const path of orderedChunkPaths) await removeFile(directory, path);
      throw new Error(`Integrity check failed for ${asset.path}. Invalid saved chunks were removed; start the download again.`);
    }
    for (const path of orderedChunkPaths) await removeFile(directory, path);
    completed += asset.size;
    onProgress({ phase: "downloading", file: asset.path, loaded: completed, total });
  }
}

export async function verifyLocalModel(
  model: LocalModelDefinition,
  onProgress: (file: string, loaded: number, total: number) => void,
): Promise<void> {
  const directory = await getModelDirectory(model, false);
  const total = model.assets.reduce((sum, asset) => sum + asset.size, 0);
  let completed = 0;
  for (const asset of model.assets) {
    const file = await existingFile(directory, asset.path);
    if (!file || !(await hasExpectedHash(file, asset, (loaded) => onProgress(asset.path, completed + loaded, total)))) {
      throw new Error(`Local model integrity check failed for ${asset.path}. Download it again from the Local tab.`);
    }
    completed += asset.size;
    onProgress(asset.path, completed, total);
  }
}

export async function createLocalModelCache(model: LocalModelDefinition) {
  const directory = await getModelDirectory(model, false);
  const assetByPath = new Map(model.assets.map((asset) => [asset.path, asset]));
  const prefix = `/${model.repo}/resolve/${model.revision}/`;

  return {
    async match(request: string): Promise<Response | undefined> {
      let url: URL;
      try {
        url = new URL(request, LOCAL_MODEL_SOURCE);
      } catch {
        return undefined;
      }
      if (url.origin !== LOCAL_MODEL_SOURCE) return undefined;
      let path: string;
      try {
        path = decodeURIComponent(url.pathname);
      } catch {
        return undefined;
      }
      if (!path.startsWith(prefix)) return undefined;
      const assetPath = path.slice(prefix.length);
      if (!assetByPath.has(assetPath)) return undefined;
      const file = await existingFile(directory, assetPath);
      return file
        ? new Response(file, { headers: { "content-length": String(file.size) } })
        : undefined;
    },
    async put(): Promise<void> {},
  };
}

export async function createLocalTextGenerator(model: LocalModelDefinition) {
  const { env, pipeline } = await import("@huggingface/transformers");
  env.allowRemoteModels = false;
  env.allowLocalModels = false;
  env.useBrowserCache = false;
  env.useFS = false;
  env.useFSCache = false;
  env.useWasmCache = false;
  env.useCustomCache = true;
  env.customCache = await createLocalModelCache(model);

  return pipeline("text-generation", model.repo, {
    revision: model.revision,
    device: "webgpu",
    dtype: "q4f16",
    local_files_only: true,
  });
}

export async function hasWebGpuF16Support(): Promise<boolean> {
  type Adapter = { features: { has(feature: string): boolean } };
  type Gpu = { requestAdapter(): Promise<Adapter | null> };
  const gpu = (navigator as Navigator & { gpu?: Gpu }).gpu;
  if (!gpu) return false;
  const adapter = await gpu.requestAdapter();
  return Boolean(adapter?.features.has("shader-f16"));
}
