import { requireDirectTool } from "./direct-tool-access";
// Authenticated human-only controls. This endpoint never invokes an AI provider,
// creates a browser session, exposes DevTools, or returns page text/form values.
import { createHash } from "node:crypto";
import { getUserFromToken } from "./memory-server";
import { verifiedBrowserOwner, verifiedBrowserScope, browserPreviewFor } from "./assistant-browser-tool";
import { runDebianBrowser } from "./debian-agent-runtime";
import { isManualBrowserAction, type ChromiumRequest } from "./chromium-workspace-browser";
import { debianWorkspacePaths } from "./debian-agent-runtime";
import { readUpload, uploadSource, secureOrigin } from "./workspace-browser-upload";
import { publicUrl } from "./browser-public-network";

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const keys = new Set(["Enter","Tab","Shift+Tab","Backspace","Delete","Escape","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Home","End"]);
const numeric = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const json = (status: number, value: unknown) => Response.json(value, {status, headers:{"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
const labels: Record<string,string> = {status:"status",screenshot:"screenshot",manual_close:"close",manual_takeover:"screenshot",manual_upload:"screenshot",manual_release:"screenshot",manual_click:"click",manual_type:"fill",manual_key:"click",manual_scroll:"scroll",manual_refresh:"screenshot",manual_back:"back",manual_forward:"forward",manual_reload:"reload",manual_open:"open"};

export function parseBrowserControl(raw: unknown): { threadId: string; input: ChromiumRequest; upload?:{path:string;origin:string;digest?:string} } | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const b = raw as Record<string,unknown>, action=b.action;
  if (typeof b.threadId !== "string" || b.threadId.length > 256 || !b.threadId) return;
  if (action === "status" || action === "screenshot" || action === "close")
    return {threadId:b.threadId,input:{action:action === "close" ? "manual_close" : action}};
  if(action==="review_workspace_upload"){
    const source=uploadSource(b.path),origin=secureOrigin(b.destinationOrigin);
    if(!source || !origin || typeof b.controlId!=="string" || !UUID.test(b.controlId) || typeof b.frameId!=="string" || !UUID.test(b.frameId))return;
    return {threadId:b.threadId,input:{action:"manual_refresh",controlId:b.controlId,frameId:b.frameId},upload:{path:source.rel,origin}};
  }
  if (!isManualBrowserAction(action) || action === "manual_close") return;
  const input: ChromiumRequest = {action};
  if (action !== "manual_takeover") {
    if (typeof b.controlId !== "string" || !UUID.test(b.controlId)) return;
    input.controlId = b.controlId;
    if (action !== "manual_refresh" && action !== "manual_release") {
      if (typeof b.frameId !== "string" || !UUID.test(b.frameId)) return;
      input.frameId=b.frameId;
    }
  }
  if (action === "manual_click" || action === "manual_scroll") {
    if (!numeric(b.x,0,1) || !numeric(b.y,0,1)) return;
    input.x=b.x;input.y=b.y;
  }
  if (action === "manual_scroll") {
    if (!numeric(b.deltaX,-1800,1800) || !numeric(b.deltaY,-1800,1800)) return;
    input.deltaX=b.deltaX;input.deltaY=b.deltaY;
  }
  if (action === "manual_type") {
    if (typeof b.value !== "string" || !b.value || b.value.length > 2000) return;
    input.value=b.value;
  }
  if (action === "manual_key") {
    if (typeof b.key !== "string" || !keys.has(b.key)) return;
    input.key=b.key;
  }
  if (action === "manual_open") {
    if (typeof b.url !== "string" || !b.url || b.url.length > 4096) return;
    try { input.url=publicUrl(/^[a-z][a-z\d+.-]*:/i.test(b.url.trim()) ? b.url.trim() : "https://"+b.url.trim()).href; } catch { return; }
  }
  if (action==="manual_upload") {
    const source=uploadSource(b.path), origin=secureOrigin(b.destinationOrigin);
    if (!source || !origin || b.confirmShare!==true || typeof b.digest!=="string" || !/^[a-f0-9]{64}$/.test(b.digest)) return;
    return {threadId:b.threadId,input,upload:{path:source.rel,origin,digest:b.digest}};
  }
  return {threadId:b.threadId,input};
}
export async function handleAssistantBrowserControl(request: Request, dependencies = {verify:getUserFromToken,run:runDebianBrowser,authorize:requireDirectTool}): Promise<Response> {
  if (request.method !== "POST") return json(405,{ok:false,code:"method_not_allowed"});
  try {
    const auth = request.headers.get("authorization") || "";
    if (!/^Bearer [^\s]+$/i.test(auth) || auth.length > 12000) return json(401,{ok:false,code:"browser_auth_required"});
    const user = await dependencies.verify(auth.slice(7));
    const owner = verifiedBrowserOwner(user);
    if (!owner) return json(401,{ok:false,code:"browser_auth_required"});
    if (Number(request.headers.get("content-length")) > 16_384) return json(413,{ok:false,code:"invalid_browser_arguments"});
    const body=await request.text();
    if (body.length > 16_384) return json(413,{ok:false,code:"invalid_browser_arguments"});
    const parsed=parseBrowserControl(JSON.parse(body));
    if (!parsed) return json(400,{ok:false,code:"invalid_browser_arguments"});
    const scope = verifiedBrowserScope(owner,parsed.threadId);
    if (!scope) return json(403,{ok:false,code:"browser_auth_required"});
    // A downgrade must never trap an existing browser session or control lease.
    let resourceTier:"free"|"pro"|"ultra"="free";
    if (!["manual_close","manual_release"].includes(parsed.input.action)) {
      const {denied,plan} = await dependencies.authorize(request, "debian_browser", user);
      if (denied) return denied;
      resourceTier=plan;
    }
    let reviewed:{digest:string;size:number}|undefined;
    if (parsed.upload) {
      // Only this verified assistant dialog. Never trust a client-supplied scope.
      if (verifiedBrowserScope(owner,parsed.threadId)!==scope) return json(403,{ok:false,code:"browser_auth_required"});
      try {
        const file=await readUpload(debianWorkspacePaths(scope).workspaceDir,parsed.upload.path,parsed.upload.origin,request.signal);
        const bytes=Buffer.from(file.base64,"base64"), digest=createHash("sha256").update(bytes).digest("hex");
        if(parsed.input.action==="manual_upload"){
          if(parsed.upload.digest!==digest) return json(409,{ok:false,code:"browser_upload_source_changed"});
          parsed.input.upload=file;
        }else reviewed={digest,size:bytes.length};
      }catch {return json(422,{ok:false,code:"browser_upload_source_unavailable"});}
    }
    const result=await dependencies.run({...parsed.input,scope,resourceTier,preview:true,signal:request.signal});
    if (result.ok!==true) {
      const code=typeof result.code==="string" && /^browser_[a-z_]+$/.test(result.code) ? result.code : "browser_action_failed";
      return json(code==="browser_busy"?409:422,{ok:false,code});
    }
    const preview=browserPreviewFor(labels[parsed.input.action] || "screenshot",result);
    const controlId=typeof result.controlId==="string"&&UUID.test(result.controlId)?result.controlId:undefined;
    const frameId=typeof result.frameId==="string"&&UUID.test(result.frameId)?result.frameId:undefined;
    if(reviewed && preview.url!==parsed.upload?.origin) return json(409,{ok:false,code:"browser_upload_target_unavailable"});
    return json(200,{ok:true,preview,...(reviewed?{reviewed}:{}),...(parsed.input.action==="status"?{active:result.active===true}:{}),...(controlId&&frameId?{controlId,frameId}:{})});
  } catch { return json(400,{ok:false,code:"browser_action_failed"}); }
}
