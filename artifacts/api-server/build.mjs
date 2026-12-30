import crypto from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { rm, mkdir, readFile } from "node:fs/promises";

globalThis.require = createRequire(import.meta.url);
const artifactDir = path.dirname(fileURLToPath(import.meta.url));
const external = [
  "*.node", "sharp", "better-sqlite3", "sqlite3", "canvas", "bcrypt", "argon2",
  "fsevents", "re2", "farmhash", "xxhash-addon", "bufferutil", "utf-8-validate",
  "ssh2", "cpu-features", "dtrace-provider", "isolated-vm", "lightningcss",
  "pg-native", "oracledb", "mongodb-client-encryption", "nodemailer", "handlebars",
  "knex", "typeorm", "protobufjs", "onnxruntime-node", "@tensorflow/*", "@prisma/client",
  "@mikro-orm/*", "@grpc/*", "@swc/*", "@aws-sdk/*", "@azure/*", "@opentelemetry/*",
  "@google-cloud/*", "@google/*", "googleapis", "firebase-admin", "@parcel/watcher",
  "@sentry/profiling-node", "@tree-sitter/*", "aws-sdk", "classic-level", "dd-trace",
  "ffi-napi", "grpc", "hiredis", "kerberos", "leveldown", "miniflare", "mysql2",
  "newrelic", "odbc", "piscina", "realm", "ref-napi", "rocksdb", "sass-embedded",
  "sequelize", "serialport", "snappy", "tinypool", "usb", "workerd", "wrangler",
  "zeromq", "zeromq-prebuilt", "playwright", "playwright-core", "@vercel/sandbox", "puppeteer", "puppeteer-core", "electron",
];
const banner = {
  js: "import { createRequire as __bannerCrReq } from 'node:module';\n" +
    "import __bannerPath from 'node:path';\n" +
    "import __bannerUrl from 'node:url';\n\n" +
    "globalThis.require = __bannerCrReq(import.meta.url);\n" +
    "globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);\n" +
    "globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);\n",
};
function tanstackServerStubPlugin() {
  return {
    name: "tanstack-server-stub",
    setup(build) {
      build.onResolve({ filter: /^@tanstack\/react-router$/ }, () => ({
        path: "tanstack-server-stub",
        namespace: "server-stub",
      }));
      build.onLoad({ filter: /.*/, namespace: "server-stub" }, () => ({
        contents: "export function createFileRoute(){return options=>options}",
        loader: "js",
      }));
    },
  };
}

async function buildAll() {
  const vercelOnly = process.argv.includes("--vercel-only");
  // Embed only our trusted worker code in the function; Chromium/driver archives
  // are verified inside the disposable VM. No large binary or externally hosted
  // worker script to trace, and no operator-uploaded custom image to pay for.
  const worker = await esbuild({
    entryPoints: [path.resolve(artifactDir, "../igseek/src/lib/vercel-browser-worker.ts")],
    bundle: true, write: false, format: "esm", platform: "node", target: "node24",
    external: ["playwright-core"], metafile: true, minifySyntax: true,
  });
  const thirdPartyWorkerInputs = Object.keys(worker.metafile.inputs).filter(input => input.includes("node_modules/"));
  if (thirdPartyWorkerInputs.length || worker.outputFiles.length !== 1)
    throw new Error("Sandbox worker unexpectedly includes a third-party host dependency.");
  const define = {
    __FREEDOM_OPENING__: JSON.stringify((await readFile(path.join(artifactDir, "freedom-opening.txt"), "utf8")).trim()),
    __IGSEEK_SANDBOX_WORKER__: JSON.stringify(worker.outputFiles[0].text),
    __IGSEEK_SANDBOX_INSTALLER__: JSON.stringify(await readFile(path.resolve(artifactDir, "../igseek/sandbox/install-browser.mjs"), "utf8")),
  };
  if (!vercelOnly) {
  const distDir = path.resolve(artifactDir, "dist");
  await rm(distDir, { recursive: true, force: true });

  await esbuild({
    entryPoints: [path.resolve(artifactDir, "src/index.ts")],
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: distDir,
    outExtension: { ".js": ".mjs" },
    logLevel: "info",
    external, define,
    sourcemap: "linked",
    plugins: [
      {
        name: "imported-source-handlers",
        setup(build) {
          build.onResolve({ filter: /imported\/_handlers\.mjs$/ }, () => ({
            path: path.resolve(artifactDir, "../igseek/src/vercel-entry.ts"),
          }));
        },
      },
      tanstackServerStubPlugin(),
      esbuildPluginPino({ transports: ["pino-pretty"] }),
    ],
    banner,
  });

  }
  // Generate a plain-JS server entry before Vercel traces dependencies. Do not
  // import raw TS from the function (Vercel uses NodeNext, not Vite resolution).
  const liveHandlersPath = path.resolve(artifactDir, vercelOnly ? "../igseek/server/_handlers.mjs" : "src/imported/_handlers.mjs");
  await mkdir(path.dirname(liveHandlersPath), { recursive: true });
  await esbuild({
    entryPoints: [{
      in: path.resolve(artifactDir, "../igseek/src/vercel-entry.ts"),
      out: "_handlers",
    }],
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: path.dirname(liveHandlersPath),
    outExtension: { ".js": ".mjs" },
    entryNames: "[name]",
    logLevel: "info",
    external, define,
    sourcemap: false,
    plugins: [
      tanstackServerStubPlugin(),
      esbuildPluginPino({ transports: ["pino-pretty"] }),
    ],
    banner,
  });
  const generatedHandlers = await readFile(liveHandlersPath, "utf8");
  const requiredExports = ["handleDeviceConnectorRequest", "handleChatPost", "handleSubscriptionRequest", "handleVideoRequest", "verifyFirebaseIdToken", "searchWebImages", "buildSkillsPromptBlock", "handleCreatorMe", "handleCreatorConsent", "handleCreatorChatsRequest", "handleCreatorTelegram", "handleCreatorStatsRequest", "handleCreatorPollRequest", "handlePollParticipantRequest", "handleOwnerRequest", "guardOwnerRuntimeRequest"];
  for (const exp of requiredExports) {
    if (!generatedHandlers.includes(exp)) {
      throw new Error(`Generated Vercel handler bundle is missing required export: ${exp}`);
    }
  }
  const bundleHash = crypto.createHash("sha256").update(generatedHandlers).digest("hex").slice(0, 12);
  console.log(`[api-server] regenerated live Vercel handlers (sha256:${bundleHash})`);
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
