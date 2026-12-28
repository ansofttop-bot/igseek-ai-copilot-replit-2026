import fs from "node:fs/promises";
import path from "node:path";

// Both the browser VM and the destination workspace can contain an older file.
// Claim a fresh name atomically, and only pass the name actually written onward.
export async function reserveDownload(directory: string, name: string) {
  if (!/^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,99}$/.test(name)) throw Error("Invalid download name.");
  const ext = path.extname(name).slice(0, 32);
  const stem = path.basename(name, ext);
  for (let i = 0; i < 100; i++) {
    const suffix = i ? "-" + i : "";
    const filename = !i ? name : stem.slice(0, 100 - suffix.length - ext.length) + suffix + ext;
    const out = path.join(directory, filename);
    try {
      const file = await fs.open(out, "wx", 0o600);
      return { file, out, savedPath: "/workspace/downloads/" + filename };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw Error("Too many downloads with this name.");
}
