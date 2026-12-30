// Server-only. No model-supplied scripts, CDP endpoints, selectors, environment
// options, or host filesystem paths are passed to Chromium.
import type {
  Browser,
  BrowserContext,
  ElementHandle,
  Page,
} from "playwright-core";
import { uncertainBrowserEffect } from "./browser-effect-receipts";
import { attachUpload, type BrowserUpload } from "./workspace-browser-upload";
import { DialogTabs } from "./dialog-browser-tabs";
import { DialogUrlWatch } from "./dialog-browser-monitor";
import { reserveDownload } from "./browser-download";
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import {
  openEgressProxy,
  publicUrl, publicWatchUrl,
  resolvePublicHost,
} from "./browser-public-network";

export type DebianBrowserAction =
  | "open" | "new_tab" | "list_tabs" | "close_tab" | "switch_tab" | "watch_start" | "watch_status" | "watch_stop"
  | "click"
  | "fill"
  | "submit_form"
  | "extract"
  | "download"
  | "back"
  | "forward"
  | "reload"
  | "status"
  | "screenshot"
  | "scroll"
  | "close";
export const MANUAL_BROWSER_ACTIONS = ["manual_takeover", "manual_release", "manual_click", "manual_type", "manual_key", "manual_scroll", "manual_refresh", "manual_back", "manual_forward", "manual_reload", "manual_open", "manual_close", "manual_upload"] as const;
export type ManualBrowserAction = typeof MANUAL_BROWSER_ACTIONS[number];
export const isManualBrowserAction = (action: unknown): action is ManualBrowserAction => typeof action === "string" && (MANUAL_BROWSER_ACTIONS as readonly string[]).includes(action);
export interface ChromiumRequest {
  scope?: string | null;
  resourceTier?: "free"|"pro"|"ultra"; // set by server; never copied from tool arguments
  workspaceScope?: string;
  upload?: BrowserUpload; // trusted handoff prepared by the human-only control endpoint
  preview?: boolean;
  action: DebianBrowserAction | ManualBrowserAction;
  url?: string;
  tabId?: number;
  linkIndex?: number;
  linkText?: string;
  elementIndex?: number;
  value?: string;
  formIndex?: number;
  fields?: Record<string, string>;
  pattern?: string;
  filename?: string;
  direction?: "up" | "down" | "left" | "right";
  pixels?: number;
  x?: number; y?: number; deltaX?: number; deltaY?: number;
  key?: string; controlId?: string; frameId?: string;
  signal?: AbortSignal;
}
type Result = Record<string, unknown>;
type Handles = ElementHandle<HTMLElement>[];
interface Session {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  tabs: DialogTabs<Page>;
  watch?: DialogUrlWatch;
  proxy: Awaited<ReturnType<typeof openEgressProxy>>;
  home: string;
  elements: Handles;
  links: Handles;
  forms: Handles;
  idle?: NodeJS.Timeout;
  manual?: { id: string; frameId: string; expires: number };
}
const MAX_SESSIONS = 4,
  TTL = 15 * 60_000,
  MAX_FILE = 8 * 1024 * 1024;
const sessions = new Map<string, Session>();
const busy = new Set<string>();
const reserving = new Set<string>();
const fault = (code: string, error: string): Result => ({
  ok: false,
  engine: "chromium",
  code,
  error,
});
const bounded = (s: string, n: number) => s.slice(0, n);
function displayUrl(raw: string): string {
  try {
    const u = publicUrl(raw);
    return (u.origin + u.pathname).slice(0, 512);
  } catch {
    return "";
  }
}
function address(raw?: string) {
  const value = String(raw || "").trim();
  if (!value) throw new Error("Missing URL.");
  return publicUrl(
    /^[a-z][a-z\d+.-]*:/i.test(value) ? value : "https://" + value,
  );
}
async function disposeHandles(s: Session) {
  const old = [...s.elements, ...s.forms];
  s.elements = [];
  s.forms = [];
  s.links = [];
  await Promise.allSettled(old.map((h) => h.dispose()));
}
async function discard(s: Session) {
  clearTimeout(s.idle);
  s.watch?.stop();
  s.proxy.close();
  try {
    await s.browser.close();
  } catch {
  } finally {
    await fs.rm(s.home, { recursive: true, force: true }).catch(() => {});
  }
}
function release(key: string, s: Session) {
  if (sessions.get(key) === s) sessions.delete(key);
  return discard(s);
}
function idle(key: string, s: Session) {
  clearTimeout(s.idle);
  s.idle = setTimeout(() => {
    if (sessions.get(key) === s && !busy.has(key)) void release(key, s);
  }, TTL);
  s.idle.unref();
}
const actions = new Set([
  "open", "new_tab","list_tabs","close_tab","switch_tab","watch_start","watch_status","watch_stop",
  "click",
  "fill",
  "submit_form",
  "extract",
  "download",
  "back",
  "forward",
  "reload",
  "status",
  "screenshot",
  "scroll",
  "close",
  ...MANUAL_BROWSER_ACTIONS,
]);
async function start(key: string, tabLimit: number) {
  if (sessions.size + reserving.size >= MAX_SESSIONS)
    throw new Error("Browser capacity reached.");
  reserving.add(key);
  let browser: Browser | undefined;
  let proxy: Session["proxy"] | undefined;
  let home: string | undefined;
  try {
    const { chromium } = await import("playwright-core");
    home = await fs.mkdtemp(path.join(os.tmpdir(), "igseek-chromium-"));
    proxy = await openEgressProxy();
    browser = await chromium.launch({
      executablePath: process.env.IGSEEK_CHROMIUM_PATH || "/usr/bin/chromium",
      chromiumSandbox: true,
      headless: true,
      timeout: 15_000,
      env: { PATH: "/usr/bin:/bin", HOME: home, LANG: "C.UTF-8", TMPDIR: home },
      args: [
        "--disable-quic",
        "--disable-extensions",
        "--disable-background-networking",
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      ],
      proxy: { server: proxy.server, bypass: "<-loopback>" },
    });
    const context = await browser.newContext({
      viewport: { width: 960, height: 640 },
      deviceScaleFactor: 1,
      serviceWorkers: "block",
      acceptDownloads: false,
      permissions: [],
      ignoreHTTPSErrors: false,
    });
    context.setDefaultTimeout(5000);
    context.setDefaultNavigationTimeout(12_000);
    // Secondary URL guard. The proxy also validates and pins each actual
    // connection, including redirected requests, frames and subresources.
    await context.route("**/*", (route) => {
      try {
        publicUrl(route.request().url());
      } catch {
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    const tabs=new DialogTabs<Page>(tabLimit);tabs.attach(page);
    // Keep popups without switching behind the user. Context egress policy covers each tab.
    context.on("page", popup=>{if(!tabs.attach(popup))void popup.close().catch(()=>{});});
    const s: Session = {
      browser,
      proxy,
      home,
      context,
      page, tabs,
      elements: [],
      forms: [],
      links: [],
    };
    sessions.set(key, s);
    browser.on("disconnected", () => {
      if (sessions.get(key) === s) {
        sessions.delete(key);
        clearTimeout(s.idle);
        s.watch?.stop();
        s.proxy.close();
        void fs.rm(s.home, { recursive: true, force: true }).catch(() => {});
      }
    });
    return s;
  } catch (e) {
    proxy?.close();
    await browser?.close().catch(() => {});
    if (home)
      await fs.rm(home, { recursive: true, force: true }).catch(() => {});
    throw e;
  } finally {
    reserving.delete(key);
  }
}
function checkPage(s: Session) {
  if (!displayUrl(s.page.url())) throw new Error("No public page is open.");
}
async function snapshot(s: Session): Promise<Result> {
  checkPage(s);
  await disposeHandles(s);
  // Retain the actual displayed elements, not live positional selectors. If a
  // SPA replaces a button, the old handle fails instead of clicking a new one.
  const readList = async (
    selector: string,
    limit: number,
  ): Promise<Handles> => {
    const list = await s.page.evaluateHandle(
      ({ selector, limit }) =>
        Array.from(document.querySelectorAll<HTMLElement>(selector))
          .filter((el) => el.getClientRects().length > 0)
          .slice(0, limit),
      { selector, limit },
    );
    try {
      const props = await list.getProperties(),
        result: Handles = [];
      for (const [key, h] of props) {
        const el = h.asElement();
        if (/^\d+$/.test(key) && el)
          result.push(el as ElementHandle<HTMLElement>);
        else await h.dispose();
      }
      return result;
    } finally {
      await list.dispose();
    }
  };
  s.elements = await readList(
    "a[href],button,input:not([type=hidden]),textarea,select,[role=button]",
    60,
  );
  s.forms = await readList("form", 8);
  const elements = await Promise.all(
    s.elements.map((h, i) =>
      h.evaluate((el, index) => {
        const role = (el.getAttribute("role") || el.tagName)
          .toLowerCase()
          .slice(0, 30);
        const label = (
          el.getAttribute("aria-label") ||
          el.innerText ||
          el.getAttribute("placeholder") ||
          el.getAttribute("name") ||
          ""
        )
          .trim()
          .slice(0, 100);
        const bounds=el.getBoundingClientRect();
        // Coordinates of the visible portion, for a precise viewport target.
        const left=Math.max(0,bounds.left), right=Math.min(innerWidth,bounds.right);
        const top=Math.max(0,bounds.top), bottom=Math.min(innerHeight,bounds.bottom);
        const point=right>left&&bottom>top?{x:(left+right)/2/innerWidth,y:(top+bottom)/2/innerHeight}:undefined;
        return {
          index,
          role,
          label,
          point,
          href:
            el.tagName === "A"
              ? (el as HTMLAnchorElement).href.slice(0, 4096)
              : "",
        };
      }, i + 1),
    ),
  );
  const links: { index: number; text: string; href: string }[] = [];
  for (const [i, e] of elements.entries()) {
    const href = displayUrl(e.href);
    if (href) {
      s.links.push(s.elements[i]);
      links.push({ index: links.length + 1, text: e.label, href });
    }
  }
  const forms = await Promise.all(
    s.forms.map((h, i) =>
      h.evaluate(
        (form, index) => ({
          index,
          fields: Array.from(form.querySelectorAll("input,textarea,select"))
            .slice(0, 20)
            .filter(
              (el) =>
                !["hidden", "password", "file"].includes(
                  (el as HTMLInputElement).type,
                ),
            )
            .map((el) => ({
              name: (el.getAttribute("name") || "").slice(0, 90),
              type: (el.getAttribute("type") || el.tagName).slice(0, 30),
            })),
        }),
        i + 1,
      ),
    ),
  );
  return {
    ok: true,
    engine: "chromium",
    url: displayUrl(s.page.url()),
    title: bounded(await s.page.title(), 200),
    scroll: await s.page.evaluate(() => ({ x: Math.round(window.scrollX), y: Math.round(window.scrollY), height: document.documentElement.scrollHeight, width: document.documentElement.scrollWidth, viewportHeight: window.innerHeight, viewportWidth: window.innerWidth })),
    text: await s.page.evaluate(() =>
      String(document.body?.innerText || "").slice(0, 12000),
    ),
    linksCount: links.length,
    links,
    forms,
    elements: elements.map(({ index, role, label, point }) => ({
      index,
      role,
      label,
      ...(point ? {point} : {}),
    })),
  };
}

function at<T>(list: T[], idx: unknown) {
  if (
    typeof idx !== "number" ||
    !Number.isInteger(idx) ||
    idx < 1 ||
    idx > list.length
  )
    throw new Error("Invalid element index. Refresh the snapshot.");
  return list[idx - 1];
}
async function fillField(el: ElementHandle<HTMLElement>, value: string, beforeInput: () => void) {
  if (typeof value !== "string" || value.length > 2000)
    throw new Error("Invalid field value.");
  const tag = await el.evaluate((e) => {
    const type = (e.getAttribute("type") || "text").toLowerCase();
    if (
      /(?:^|\s)(?:one-time-code|current-password|new-password|cc-\S+)(?:$|\s)/i.test(
        e.getAttribute("autocomplete") || "",
      )
    )
      return "blocked";
    if (e.tagName === "TEXTAREA") return "text";
    if (e.tagName === "SELECT") return "select";
    return e.tagName === "INPUT" &&
      ["text", "email", "url", "search", "tel", "number"].includes(type)
      ? "text"
      : "blocked";
  });
  if (tag === "select" || tag === "text") beforeInput();
  if (tag === "select") await el.selectOption(value);
  else if (tag === "text") await el.fill(value);
  else throw new Error("This field type is not supported.");
}
type Workspace = (
  scope: string,
) => Promise<{ workspaceDir: string; downloadsDir: string }>;
async function downloadFile(
  s: Session | undefined,
  p: ChromiumRequest,
  workspace: Workspace,
  signal: AbortSignal,
): Promise<Result> {
  const scope = p.workspaceScope || p.scope!;
  // Existing workspace paths sanitize names; never store into a colliding scope.
  if (
    !/^[A-Za-z0-9._-]{1,64}$/.test(scope) ||
    /^_|_$/.test(scope) ||
    /^\.{1,2}$/.test(scope)
  )
    throw new Error("Invalid download scope.");
  if (p.url && p.linkIndex !== undefined)
    return fault("invalid_browser_arguments", "Provide a URL or one observed link_index, not both.");
  const link = s && p.linkIndex !== undefined
    ? await at(s.links, p.linkIndex).evaluate(el => (el as HTMLAnchorElement).href)
    : undefined;
  let target = address(p.url || link || s?.page.url());
  const { workspaceDir, downloadsDir } = await workspace(scope);
  const dir = await fs.open(
    downloadsDir,
    constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    const dest = "/proc/self/fd/" + dir.fd;
    if ((await fs.realpath(dest)) !== path.resolve(workspaceDir, "downloads"))
      throw new Error("Unsafe download directory.");
    for (let i = 0; i < 5; i++) {
      const ip = await resolvePublicHost(target.hostname);
      const tls = target.protocol === "https:";
      const host = target.hostname.replace(/^\[|\]$/g, "");
      const cookies = (s ? await s.context.cookies(target.href) : [])
        .map((c) => c.name + "=" + c.value)
        .join("; ");
      const response = await new Promise<http.IncomingMessage>(
        (resolve, reject) => {
          const req = (tls ? https : http).get(
            {
              hostname: ip,
              port: tls ? 443 : 80,
              servername: tls && !net.isIP(host) ? host : undefined,
              path: target.pathname + target.search,
              headers: {
                Host: target.host,
                ...(cookies ? { Cookie: cookies } : {}),
              },
              agent: false,
              signal,
              timeout: 12_000,
            },
            resolve,
          );
          req.on("error", reject);
          req.on("timeout", () =>
            req.destroy(new Error("Download timed out.")),
          );
        },
      );
      if (
        [301, 302, 303, 307, 308].includes(response.statusCode || 0) &&
        response.headers.location
      ) {
        response.destroy();
        target = publicUrl(new URL(response.headers.location, target).href);
        continue;
      }
      if (response.statusCode !== 200) {
        response.destroy();
        return fault("browser_download_http", "Download failed (HTTP " + response.statusCode + "). Check the public file URL.");
      }
      if (Number(response.headers["content-length"]) > MAX_FILE) {
        response.destroy();
        return fault("browser_download_limit", "File exceeds the 8 MiB download limit.");
      }
      const filename = (
        p.filename ||
        path.basename(target.pathname) ||
        "download.bin"
      )
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 100);
      if (!filename || filename.startsWith(".")) {
        response.destroy();
        throw new Error("Invalid filename.");
      }
      const {file, out, savedPath} = await reserveDownload(dest, filename).catch((e) => {
        response.destroy();
        throw e;
      });
      let bytes = 0,
        ok = false;
      try {
        for await (const chunk of response) {
          const b = Buffer.from(chunk);
          bytes += b.length;
          if (bytes > MAX_FILE) return fault("browser_download_limit", "File exceeds the 8 MiB download limit.");
          await file.writeFile(b);
        }
        signal.throwIfAborted();
        if (!response.complete) throw Error("Download interrupted.");
        ok = true;
      } finally {
        response.destroy();
        await file.close();
        if (!ok) await fs.unlink(out).catch(() => {});
      }
      return {
        ok: true,
        engine: "chromium",
        action: "download",
        savedPath,
        bytes,
        contentType: response.headers["content-type"]?.slice(0, 120),
      };
    }
    throw new Error("Too many redirects.");
  } finally {
    await dir.close();
  }
}

async function capture(s: Session) {
  checkPage(s);
  // User-only preview; never expose form values, including fields in frames.
  const mask = s.page
    .frames()
    .map((f) => f.locator("input:not([type=button]):not([type=submit]):not([type=reset]),textarea,select,[contenteditable=true]"));
  const bytes = await s.page.screenshot({
    type: "jpeg",
    quality: 55,
    fullPage: false,
    animations: "disabled",
    mask,
    maskColor: "#d1d5db",
    timeout: 3000,
  });
  if (bytes.length > 290_000) throw new Error("Preview too large.");
  return {
    imageBase64: bytes.toString("base64"),
    mimeType: "image/jpeg",
    width: 960,
    height: 640,
  };
}
async function perform(
  s: Session,
  p: ChromiumRequest,
  workspace: Workspace,
  signal: AbortSignal,
  beforeInput: () => void,
): Promise<Result> {
  const action=p.action;
  if(action==="watch_start") {
    const target=publicWatchUrl(p.url!);
    if(s.watch?.summary().state==="running")return fault("browser_watch_busy","Stop the current watch before starting another.");
    const watch=new DialogUrlWatch(target);s.watch=watch;
    const result=await watch.start();
    if(result.state!=="running"&&result.state!=="complete")return fault("browser_watch_failed","Could not read the public document. No watch is active.");
    return {ok:true,engine:"chromium",action,watch:result};
  }
  if(action==="watch_stop")s.watch?.stop();
  if(action==="watch_stop"||action==="watch_status")return {ok:true,engine:"chromium",action,watch:s.watch?.summary()??{state:"none"}};
  if(action==="list_tabs") {
    const tabs=await Promise.all(s.tabs.entries().map(async ([id,t])=>{
      const url=displayUrl(t.url());
      return {id,active:t===s.page,origin:url?new URL(url).origin:"",title:url?bounded(await t.title().catch(()=>""),120):""};
    }));return {ok:true,engine:"chromium",action,tabs};
  }
  if(action==="close_tab"){
    const target=s.tabs.find(p.tabId);if(!target)return fault("browser_tab_missing","Tab no longer exists.");
    const remaining=s.tabs.entries().find(([,t])=>t!==target)?.[1];if(!remaining)return fault("browser_last_tab","Use close browser to close the last tab.");
    if(s.page===target){await disposeHandles(s);s.page=remaining;}
    await target.close();return {ok:true,engine:"chromium",action};
  }
  if(action==="switch_tab") {
    const target=s.tabs.find(p.tabId); if(!target||!displayUrl(target.url()))return fault("browser_tab_missing","List public tabs and choose a current tab number.");
    await disposeHandles(s);s.page=target;await target.bringToFront();
  }
  if(action==="new_tab"&&s.page.url()!=="about:blank"){
    if(!s.tabs.room())return fault("browser_tab_limit","This dialog has reached its plan’s tab limit.");
    const t=await s.context.newPage();
    try{
      if(!s.tabs.attach(t))throw Error();
      await t.goto(address(p.url).href,{waitUntil:"domcontentloaded"});
      await disposeHandles(s);s.page=t;
    } catch {await t.close().catch(()=>{});throw Error("Could not open tab.");}
  }else if(action==="new_tab"||action==="open"){
    await s.page.goto(address(p.url).href, { waitUntil: "domcontentloaded" });
  }
  const page=s.page;
  if(action==="open"||action==="new_tab"||action==="switch_tab"){
    // New active snapshot below.
  } else if (action === "download")
    return downloadFile(s, p, workspace, signal);
  else {
    checkPage(s);
    if (action === "back") await page.goBack({ waitUntil: "domcontentloaded" });
    else if (action === "forward")
      await page.goForward({ waitUntil: "domcontentloaded" });
    else if (action === "reload")
      await page.reload({ waitUntil: "domcontentloaded" });
    else if (action === "scroll") {
      // Wheel input reaches nested scroll containers and JS scroll handlers.
      const distance = Math.max(100, Math.min(1800, p.pixels ?? 500));
      let point = { x: 480, y: 320 };
      if (p.elementIndex !== undefined) {
        const box = await at(s.elements, p.elementIndex).boundingBox();
        if (box) point = { x: Math.max(1, Math.min(959, box.x + box.width / 2)), y: Math.max(1, Math.min(639, box.y + box.height / 2)) };
      }
      await page.mouse.move(point.x, point.y);
      await page.mouse.wheel(p.direction === "left" ? -distance : p.direction === "right" ? distance : 0,
        p.direction === "up" ? -distance : p.direction === "down" || !p.direction ? distance : 0);
      await page.waitForTimeout(180);
    }
    else if (action === "click") {
      let el: ElementHandle<HTMLElement> | undefined;
      if (p.elementIndex !== undefined) el = at(s.elements, p.elementIndex);
      else if (p.linkIndex !== undefined) el = at(s.links, p.linkIndex);
      else if (p.linkText) {
        for (const link of s.links) {
          if ((await link.innerText()).trim() === p.linkText) {
            if (el) throw new Error("Ambiguous link.");
            el = link;
          }
        }
      }
      if (!el) throw new Error("Choose an observed element.");
      const allowed = await el.evaluate(
        (e) =>
          !e.matches("input[type=file],input[type=password]") &&
          (!e.matches("a[href]") ||
            /^https?:$/.test((e as HTMLAnchorElement).protocol)),
      );
      if (!allowed) throw new Error("Unsupported control.");
      beforeInput();
      await el.click();
    } else if (action === "fill")
      await fillField(at(s.elements, p.elementIndex), p.value!, beforeInput);
    else if (action === "submit_form") {
      const form = at(s.forms, p.formIndex ?? 1);
      const fields = Object.entries(p.fields ?? {});
      if (fields.length > 20) throw new Error("Too many form fields.");
      for (const [name, value] of fields) {
        const field = await form.evaluateHandle(
          (f, n) =>
            Array.from(
              f.querySelectorAll<HTMLElement>("input,textarea,select"),
            ).find((el) => el.getAttribute("name") === n) ?? null,
          name,
        );
        try {
          const el = field.asElement();
          if (!el) throw new Error("Field unavailable.");
          await fillField(el as ElementHandle<HTMLElement>, value, beforeInput);
        } finally {
          await field.dispose();
        }
      }
      beforeInput();
      await form.evaluate((f) => (f as HTMLFormElement).requestSubmit());
      await page.waitForLoadState("domcontentloaded");
    } else if (action === "screenshot") {
      return {
        ok: true,
        engine: "chromium",
        action,
        url: displayUrl(page.url()),
        title: bounded(await page.title(), 200),
        ...(await capture(s)),
      };
    }
  }
  signal.throwIfAborted();
  const result = await snapshot(s);
  if (action === "extract" && p.pattern) {
    const lower = p.pattern.toLowerCase();
    result.text = String(result.text)
      .split(/\r?\n/)
      .filter((l) => l.toLowerCase().includes(lower))
      .join("\n");
  } else if (action !== "extract" && p.preview === true) {
    Object.assign(result, await capture(s).catch(() => ({})));
  }
  return { ...result, action };
}

const manualLeaseMs = 5 * 60_000;
const manualKeys = new Set(["Enter", "Tab", "Shift+Tab", "Backspace", "Delete", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);
function safeManualNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
async function allowManualText(page: Page) {
  // Passwords, one-time codes and payment fields are not transported through the assistant.
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active || active.tagName === "IFRAME") return false;
    const type = (active.getAttribute("type") || "text").toLowerCase();
    const autocomplete = active.getAttribute("autocomplete") || "";
    return (active.isContentEditable || active.tagName === "TEXTAREA" || (active.tagName === "INPUT" && ["text","email","url","search","tel","number"].includes(type))) &&
      !/(?:^|\s)(?:one-time-code|current-password|new-password|cc-\S+)(?:$|\s)/i.test(autocomplete);
  });
}
async function manualFrame(s: Session, p: ChromiumRequest, signal: AbortSignal, beforeInput:()=>void): Promise<Result> {
  const page = s.page, action = p.action;
  if (action !== "manual_release" && action !== "manual_open") checkPage(s);
  if (s.manual && s.manual.expires < Date.now()) s.manual = undefined;
  if (action === "manual_takeover") {
    // A user may deliberately retake from a stale/reloaded UI; older controls are immediately revoked.
    s.manual = { id: randomUUID(), frameId: randomUUID(), expires: Date.now() + manualLeaseMs };
  } else {
    if (!s.manual || s.manual.id !== p.controlId)
      return fault("browser_manual_expired", "Manual control expired. Take control again.");
    if (action !== "manual_refresh" && action !== "manual_release" && s.manual.frameId !== p.frameId)
      return fault("browser_stale_frame", "Page changed. Refresh the preview before acting.");
    if (action === "manual_release") {
      s.manual = undefined;
      // Refresh handles so the assistant reads the current page rather than stale DOM nodes.
      await snapshot(s).catch(() => {});
      return { ok: true, engine: "chromium", action, url: displayUrl(page.url()), title: bounded(await page.title().catch(() => ""), 200), ...(await capture(s).catch(() => ({}))) };
    }
    const coordinate = () => {
      if (!safeManualNumber(p.x, 0, 1) || !safeManualNumber(p.y, 0, 1)) throw new Error("Invalid page coordinates.");
      return { x: Math.min(959, Math.floor(p.x * 960)), y: Math.min(639, Math.floor(p.y * 640)) };
    };
    if (action === "manual_upload") {
      const attached=await attachUpload(page,p.upload,()=>{
        s.manual!.frameId=randomUUID(); beforeInput();
      });
      if(!attached)return fault("browser_upload_target_unavailable","The approved HTTPS page must have one visible file input with a same-origin form.");
    } else if (action === "manual_click") {
      const pt = coordinate(); await page.mouse.click(pt.x, pt.y);
    } else if (action === "manual_scroll") {
      const pt = coordinate();
      if (!safeManualNumber(p.deltaX, -1800, 1800) || !safeManualNumber(p.deltaY, -1800, 1800)) throw new Error("Invalid wheel delta.");
      await page.mouse.move(pt.x, pt.y); await page.mouse.wheel(p.deltaX, p.deltaY);
    } else if (action === "manual_type") {
      if (typeof p.value !== "string" || !p.value || p.value.length > 2000 || !(await allowManualText(page)))
        return fault("browser_manual_input_blocked", "Select a non-sensitive text input before typing.");
      await page.keyboard.insertText(p.value);
    } else if (action === "manual_key") {
      if (!p.key || !manualKeys.has(p.key)) throw new Error("Unsupported key.");
      await page.keyboard.press(p.key);
    } else if (action === "manual_open") {
      await page.goto(address(p.url).href, { waitUntil: "domcontentloaded" });
    } else if (action === "manual_back") await page.goBack({ waitUntil: "domcontentloaded" });
    else if (action === "manual_forward") await page.goForward({ waitUntil: "domcontentloaded" });
    else if (action === "manual_reload") await page.reload({ waitUntil: "domcontentloaded" });
    if (action !== "manual_refresh") {
      await page.waitForLoadState("domcontentloaded", { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(180);
    }
    s.manual.expires = Date.now() + manualLeaseMs;
    s.manual.frameId = randomUUID();
  }
  signal.throwIfAborted();
  const result = await capture(s);
  return { ok: true, engine: "chromium", action, url: displayUrl(page.url()), title: bounded(await page.title(), 200), controlId: s.manual!.id, frameId: s.manual!.frameId, ...result };
}
export async function runChromiumBrowser(
  p: ChromiumRequest,
  workspace: Workspace,
): Promise<Result> {
  const key = p.scope;
  if (!key || key.length > 512 || /^(guest(?:_workspace)?|default)$/i.test(key))
    return fault(
      "browser_auth_required",
      "A signed-in, isolated browser workspace is required.",
    );
  if (!actions.has(p.action))
    return fault("browser_invalid_action", "Unsupported browser action.");
  if (busy.has(key))
    return fault("browser_busy", "Another browser action is in progress.");
  busy.add(key);
  let s = sessions.get(key);
  const tabLimit = p.resourceTier === "ultra" ? 6 : 3;
  // Preserve already open tabs on downgrade; block new tabs and popups until below the limit.
  if (s) s.tabs.setLimit(tabLimit);
  if (s) clearTimeout(s.idle);
  try {
    if (s?.manual && s.manual.expires < Date.now()) s.manual = undefined;
    if(s?.page.isClosed()){
      const remaining=s.tabs.entries()[0]?.[1];
      if(remaining){s.page=remaining;s.manual=undefined;await disposeHandles(s);}
      else {await release(key,s);s=undefined;}
    }
    if (p.action === "manual_close") {
      if (s) await release(key, s);
      return {ok:true, engine:"chromium", action:p.action, active:false};
    }
    // Status can recover the handle during a human lease, never the page content.
    if (s?.manual && p.action === "status") return {ok:true,engine:"chromium",action:"status",active:true};
    if (s?.manual && !isManualBrowserAction(p.action) && p.action!=="watch_stop" && p.action!=="watch_status")
      return fault("browser_manual_control", "The user is controlling this page. Wait for them to return control.");
    if (isManualBrowserAction(p.action) && !s)
      return fault("browser_no_session", "Open a page with the assistant first; this browser has expired.");
    if (p.action === "close") {
      if (s) await release(key, s);
      return { ok: true, engine: "chromium", action: "close", active: false };
    }
    const executable = process.env.IGSEEK_CHROMIUM_PATH || "/usr/bin/chromium";
    if (
      process.env.IGSEEK_BROWSER_ENABLED !== "1" ||
      process.env.VERCEL ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.platform !== "linux" ||
      process.getuid?.() === 0 ||
      !path.isAbsolute(executable) ||
      !(await fs.access(executable, constants.X_OK).then(
        () => true,
        () => false,
      ))
    )
      return fault(
        "browser_unavailable",
        "A sandboxed Chromium worker is not configured.",
      );
    if (p.action === "status")
      return {
        ok: true,
        engine: "chromium",
        action: "status",
        active: !!s,
        url: s ? displayUrl(s.page.url()) : "",
      };
    if (p.signal?.aborted)
      return fault("browser_cancelled", "Browser action cancelled.");
    if(p.action==="watch_start"){try{publicWatchUrl(p.url!);}catch{return fault("browser_watch_target","Use one public HTTPS document URL without query or fragment.");}}
    const directDownload = p.action === "download" && Boolean(p.url);
    if (p.action === "open" || p.action==="new_tab" ||p.action==="watch_start"|| directDownload) {
      try {
        address(p.url);
      } catch {
        return fault(
          "browser_blocked_url",
          "Use a public HTTP(S) URL on its standard port.",
        );
      }
    }
    // A standalone file URL can be an attachment that page.goto cannot open.
    // Keep the worker's public-network policy and re-use cookies only when a page exists.
    if (!s && directDownload) {
      const deadline = AbortSignal.timeout(25_000);
      const signal = p.signal ? AbortSignal.any([p.signal, deadline]) : deadline;
      try {
        return await downloadFile(undefined, p, workspace, signal);
      } catch {
        return signal.aborted ? fault("browser_cancelled", "Download cancelled or timed out.")
          : fault("browser_download_failed", "Could not save this public file. Check the URL and filename.");
      }
    }
    if (!s) {
      if (p.action !== "open" && p.action!=="new_tab"&&p.action!=="watch_start")
        return fault("browser_no_session", "Open a public page first.");
      try {
        s = await start(key,tabLimit);
      } catch {
        return fault(
          "browser_unavailable",
          "A sandboxed Chromium session could not be started or capacity is full.",
        );
      }
    }
    const session = s;
    const signal = p.signal
      ? AbortSignal.any([p.signal, AbortSignal.timeout(25_000)])
      : AbortSignal.timeout(25_000);
    let inputAttempted = false;
    const stop = () => {
      if (sessions.get(key) === session) void release(key, session);
    };
    signal.addEventListener("abort", stop, { once: true });
    try {
      signal.throwIfAborted();
      return isManualBrowserAction(p.action) ? await manualFrame(session, p, signal, () => { inputAttempted = true; }) : await perform(session, p, workspace, signal, () => { inputAttempted = true; });
    } catch (err) {
      if (inputAttempted) {
        if (signal.aborted) stop();
        return uncertainBrowserEffect();
      }
      if (signal.aborted) {
        stop();
        return fault(
          "browser_cancelled",
          "Browser action cancelled or timed out.",
        );
      }
      // Never pass Playwright exceptions (paths, selectors, field values, or
      // request URLs with tokens) to the model, logs or UI.
      const diagnostic = err instanceof Error ? err.message.match(/net::(ERR_[A-Z_]{1,60})\b/)?.[1] : undefined;
      return { ...fault(
        "browser_action_failed",
        p.action === "open"
          ? "Could not load a public page. Check its URL and the worker's public DNS, HTTPS and egress access."
          : "Could not complete the browser action. Refresh the snapshot or open a public URL.",
      ), ...(diagnostic ? { diagnostic } : {}) };
    } finally {
      signal.removeEventListener("abort", stop);
    }
  } finally {
    busy.delete(key);
    if (s && sessions.get(key) === s) idle(key, s);
  }
}
