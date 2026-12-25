// Uploaded as build-owned source to a NEW ephemeral x86_64 Linux VM. No model
// arguments, sudo, credentials, install scripts, external shells or mutable tags.
// Update these two pins and their digests together after a native smoke test.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { createBrotliDecompress } from "node:zlib";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
const run = promisify(execFile);
const root = "/tmp/igseek-browser";
const archives = [
  ["chrome", "https://registry.npmjs.org/@sparticuz/chromium/-/chromium-158.0.1.tgz", "Dke+49EVhHZTFiaNV65V7+U0WCQMvQp1cDSs14zy5lSPu5hQgkv0Z13L9JOCfTKMGImHEhN9R/BlOugLE+G5Vw==", 82_000_000],
  ["driver", "https://registry.npmjs.org/playwright-core/-/playwright-core-1.66.1.tgz", "lP5efAl+gYWinAxY57w9Nmrx84KG5xTxwNkMp+wygEFVXHLLjSIoVqRqW0DgJlLcTdr4qOKjyiyMb3tLHxJBAg==", 5_000_000],
];

export async function fetchVerified(file, url, expected, max) {
  const signal = AbortSignal.timeout(36_000);
  const response = await fetch(url, { signal, redirect: "error", credentials: "omit" });
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > max)
    throw new Error("Pinned browser distribution unavailable.");
  const hash = createHash("sha512");
  let length = 0;
  const verify = new Transform({ transform(buf, encoding, done) {
    length += buf.length;
    if (length > max) return done(new Error("Archive too large."));
    hash.update(buf);
    done(null, buf);
  } });
  await pipeline(response.body, verify, createWriteStream(file, { flags: "wx", mode: 0o600 }), { signal });
  if (hash.digest("base64") !== expected) throw new Error("Pinned archive integrity mismatch.");
}

const inflate = (src, dest, mode = 0o600) => pipeline(createReadStream(src),
  createBrotliDecompress(), createWriteStream(dest, { flags: "wx", mode }));

export async function provision() {
  if (process.platform !== "linux" || process.arch !== "x64" || process.getuid?.() === 0)
    throw new Error("Non-root x86_64 Linux worker required.");
  process.umask(0o077);
  const tmp = await mkdtemp(join(root, "install-"));
  try {
    await Promise.all(archives.map(([name,url,digest,max]) => fetchVerified(join(tmp, name+".tgz"),url,digest,max)));
    const unpack = (args) => run("/usr/bin/tar", args, {timeout: 20_000});
    const driver = root+"/node_modules/playwright-core";
    const compat = root+"/compat", fonts = root+"/fonts";
    await Promise.all([mkdir(driver,{recursive:true}),mkdir(compat),mkdir(fonts)]);
    await Promise.all([
      unpack(["--extract","--gzip","--file",tmp+"/chrome.tgz","--directory",tmp,"--no-same-owner","--no-same-permissions",
        "package/bin/chromium.br","package/bin/al2023.tar.br","package/bin/fonts.tar.br"]),
      unpack(["--extract","--gzip","--file",tmp+"/driver.tgz","--directory",driver,"--strip-components=1","--no-same-owner","--no-same-permissions"])
    ]);
    const bin = tmp+"/package/bin/";
    await Promise.all([inflate(bin+"chromium.br",root+"/headless-shell",0o700),
      inflate(bin+"al2023.tar.br",tmp+"/compat.tar"),inflate(bin+"fonts.tar.br",tmp+"/fonts.tar")]);
    await Promise.all([unpack(["--extract","--file",tmp+"/compat.tar","--directory",compat,"--no-same-owner","--no-same-permissions"]),
      unpack(["--extract","--file",tmp+"/fonts.tar","--directory",fonts,"--no-same-owner","--no-same-permissions"])]);
    await writeFile(fonts+"/fonts.conf",'<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>/tmp/igseek-browser/fonts/fonts</dir><dir>/usr/share/fonts</dir><cachedir>/tmp/igseek-browser/fonts-cache</cachedir></fontconfig>');
    // Only the pinned build's compatible shared libraries, not its Lambda flags.
    await writeFile(root+"/chromium", '#!/bin/sh\nexport LD_LIBRARY_PATH=/tmp/igseek-browser/compat/lib FONTCONFIG_PATH=/tmp/igseek-browser/fonts\nexec /tmp/igseek-browser/headless-shell "$@"\n', {flag:"wx",mode:0o700});
    await chmod(root+"/chromium",0o700);
    // Fail during provisioning (not only on first customer interaction) if the
    // kernel can't start an actual sandboxed renderer. No outward requests.
    const {chromium} = await import(root+"/node_modules/playwright-core/index.mjs");
    const browser = await chromium.launch({executablePath:root+"/chromium",chromiumSandbox:true,headless:true,
      timeout:8000,env:{PATH:"/usr/bin:/bin",HOME:root,LANG:"C.UTF-8"},args:["--disable-background-networking"]});
    try {
      const ctx = await browser.newContext({offline:true,serviceWorkers:"block",acceptDownloads:false});
      const page = await ctx.newPage();
      await page.setContent('<button onclick="this.textContent=42">Compute</button>');
      await page.getByRole("button",{name:"Compute"}).click({timeout:3000});
      if (await page.getByRole("button").textContent() !== "42") throw new Error("Browser DOM check failed.");
    } finally { await browser.close(); }
  } finally { await rm(tmp,{recursive:true,force:true}); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await provision();
