import assert from "node:assert/strict";
import test from "node:test";
import {
  getLocalModelDownloadUrl,
  getLocalModelSize,
  LOCAL_MODEL_CHUNK_SIZE,
  LOCAL_MODELS,
  parseContentRange,
  validateRangeResponse,
} from "../src/lib/local-models.ts";
import {
  downloadLocalModel,
  isLocalModelDownloaded,
  verifyLocalModel,
} from "../src/lib/local-model-storage.ts";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

test("curated model assets are pinned, safe paths with expected SHA-256 digests", () => {
  for (const model of LOCAL_MODELS) {
    assert.match(model.revision, /^[a-f0-9]{40}$/);
    assert.ok(model.assets.length >= 2);
    assert.ok(getLocalModelSize(model) > 0);
    assert.equal(new Set(model.assets.map((asset) => asset.path)).size, model.assets.length);
    for (const asset of model.assets) {
      assert.ok(asset.path.length > 0 && !asset.path.startsWith("/"));
      assert.ok(asset.path.split("/").every((part) => part && part !== "." && part !== ".."));
      assert.ok(Number.isSafeInteger(asset.size) && asset.size > 0);
      assert.match(asset.sha256, /^[a-f0-9]{64}$/);
      assert.equal(
        getLocalModelDownloadUrl(model, asset),
        `https://huggingface.co/${model.repo}/resolve/${model.revision}/${asset.path}`,
      );
    }
  }
});

test("byte range parsing rejects malformed and incomplete responses", () => {
  assert.deepEqual(parseContentRange("bytes 8-15/24"), { start: 8, end: 15, total: 24 });
  assert.equal(parseContentRange("bytes 8-15/*"), null);
  assert.equal(parseContentRange("8-15/24"), null);

  assert.equal(validateRangeResponse(206, "bytes 8-15/24", 8, 8, 15, 24), true);
  assert.equal(validateRangeResponse(200, "bytes 8-15/24", 8, 8, 15, 24), false);
  assert.equal(validateRangeResponse(206, "bytes 8-15/25", 8, 8, 15, 24), false);
  assert.equal(validateRangeResponse(206, "bytes 8-15/24", 7, 8, 15, 24), false);
});

test("Local download resumes saved byte ranges after cancellation and verifies the assembled model", async () => {
  class MemoryFileHandle {
    constructor(name) {
      this.name = name;
      this.blob = new Blob();
    }

    async getFile() {
      return new File([this.blob], this.name);
    }

    async createWritable() {
      const parts = [];
      return {
        write: async (part) => { parts.push(part); },
        close: async () => { this.blob = new Blob(parts); },
        abort: async () => { parts.length = 0; },
      };
    }
  }

  class MemoryDirectory {
    constructor() {
      this.directories = new Map();
      this.files = new Map();
    }

    async getDirectoryHandle(name, options = {}) {
      let directory = this.directories.get(name);
      if (!directory && options.create) {
        directory = new MemoryDirectory();
        this.directories.set(name, directory);
      }
      if (!directory) throw new DOMException("Directory does not exist.", "NotFoundError");
      return directory;
    }

    async getFileHandle(name, options = {}) {
      let file = this.files.get(name);
      if (!file && options.create) {
        file = new MemoryFileHandle(name);
        this.files.set(name, file);
      }
      if (!file) throw new DOMException("File does not exist.", "NotFoundError");
      return file;
    }

    async removeEntry(name) {
      if (!this.files.delete(name) && !this.directories.delete(name)) {
        throw new DOMException("Entry does not exist.", "NotFoundError");
      }
    }
  }

  const originalFetch = globalThis.fetch;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const originalSecureContext = Object.getOwnPropertyDescriptor(globalThis, "isSecureContext");
  const root = new MemoryDirectory();
  const modelBytes = new Uint8Array(LOCAL_MODEL_CHUNK_SIZE + 17);
  for (let index = 0; index < modelBytes.length; index += 1) modelBytes[index] = index % 251;
  const asset = {
    path: "onnx/model_q4f16.onnx",
    size: modelBytes.byteLength,
    sha256: bytesToHex(sha256(modelBytes)),
  };
  const model = {
    ...LOCAL_MODELS[0],
    id: "resume-fixture",
    assets: [asset],
  };
  const requestedRanges = [];
  let cancelSecondRange = true;

  Object.defineProperty(globalThis, "isSecureContext", { configurable: true, value: true });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { storage: { getDirectory: async () => root, estimate: async () => ({ quota: 1_000_000_000, usage: 0 }) } },
  });
  globalThis.fetch = async (_url, init) => {
    const header = new Headers(init?.headers).get("Range");
    const [, startValue, endValue] = header.match(/^bytes=(\d+)-(\d+)$/);
    const start = Number(startValue);
    const end = Number(endValue);
    requestedRanges.push([start, end]);
    if (cancelSecondRange && requestedRanges.length === 2) {
      throw new DOMException("Download cancelled.", "AbortError");
    }
    const body = modelBytes.slice(start, end + 1);
    return new Response(body, {
      status: 206,
      headers: { "content-range": `bytes ${start}-${end}/${asset.size}` },
    });
  };

  try {
    await assert.rejects(
      downloadLocalModel(model, new AbortController().signal, () => undefined),
      { name: "AbortError" },
    );
    assert.deepEqual(requestedRanges[0], [0, LOCAL_MODEL_CHUNK_SIZE - 1]);
    assert.equal(await isLocalModelDownloaded(model), false);

    cancelSecondRange = false;
    await downloadLocalModel(model, new AbortController().signal, () => undefined);
    assert.deepEqual(requestedRanges[2], [LOCAL_MODEL_CHUNK_SIZE, asset.size - 1]);
    assert.equal(await isLocalModelDownloaded(model), true);
    await verifyLocalModel(model, () => undefined);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
    if (originalSecureContext) Object.defineProperty(globalThis, "isSecureContext", originalSecureContext);
    else delete globalThis.isSecureContext;
  }
});
