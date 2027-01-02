import dns from "node:dns/promises";
import net from "node:net";
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19 || (b===51&&parts[2]===100))) return true;
  if(a===203&&b===0&&parts[2]===113)return true;
  if(a===192&&b===88&&parts[2]===99)return true; // benchmark
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function extractMappedIpv4(ipv6: string): string | null {
  const lower = ipv6.toLowerCase().replace(/^\[|\]$/g, "");
  // Dotted form: ::ffff:127.0.0.1
  const dotted = lower.match(/^(?:0*:){0,5}ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted) return dotted[1];
  // Hex form: ::ffff:7f00:1 or ::ffff:a9fe:a9fe
  const hexForm = lower.match(/^(?:0*:){0,5}ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexForm) {
    const hi = parseInt(hexForm[1], 16);
    const lo = parseInt(hexForm[2], 16);
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
  }
  return null;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = String(rawIp || "").trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  if (!ip) return true;

  const ipType = net.isIP(ip);
  if (ipType === 4) return isPrivateIpv4(ip);
  if (ipType === 6) {
    if (ip === "::" || ip === "::1") return true;
    const mapped = extractMappedIpv4(ip);
    if (mapped) return isPrivateIpv4(mapped);
    if (/^(fc|fd)[0-9a-f]{2}:/.test(ip)) return true; // fc00::/7 unique local
    if (/^fe[89ab][0-9a-f]:/.test(ip)) return true; // fe80::/10 link-local
    if (/^ff[0-9a-f]{2}:/.test(ip)) return true; // ff00::/8 multicast
    if (ip.startsWith("64:ff9b::") || ip.startsWith("2001:db8:") || ip.startsWith("2002:") || ip.startsWith("2001:0:") || !/^[23][0-9a-f]{3}:/i.test(ip)) return true; // NAT64
    return false;
  }
  return true;
}

export function isForbiddenHostname(hostname: string): boolean {
  const host = String(hostname || "").trim().toLowerCase().replace(/\.+$/, "").replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal" ||
    host === "metadata" ||
    host === "169.254.169.254"
  ) {
    return true;
  }
  if (net.isIP(host)) {
    return isPrivateOrReservedIp(host);
  }
  return false;
}

export async function resolveSafePublicUrl(rawUrl: string): Promise<{url:URL;address:string;family:4|6}> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are allowed");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Credentials in URL are not allowed");
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  if (isForbiddenHostname(hostname)) {
    throw new Error("Access to private or local hosts is blocked");
  }
  let address=hostname;
  if (!net.isIP(hostname)) {
    let records: Array<{ address: string }>;
    try {
      records = await dns.lookup(hostname, { all: true });
    } catch {
      throw new Error("Unable to resolve target hostname");
    }
    if (!records.length) {
      throw new Error("Hostname resolved to no addresses");
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error("Target host resolves to a private or reserved IP address");
      }
    }
    address=records.find(r=>net.isIP(r.address)===4)?.address||records[0].address;
  }
  return {url:parsed,address,family:net.isIP(address) as 4|6};
}
export async function assertSafePublicUrl(rawUrl:string):Promise<URL>{return (await resolveSafePublicUrl(rawUrl)).url;}

/** Connect directly to the vetted address while preserving Host and TLS SNI. */
async function pinnedFetch(target:Awaited<ReturnType<typeof resolveSafePublicUrl>>,init:RequestInit,headers:Headers,originPost=false,originIdleTimeoutMs=140_000):Promise<Response>{
  const method=(init.method||"GET").toUpperCase();
  if(!originPost&&(init.body || !["GET","HEAD"].includes(method)))throw new Error("Only GET/HEAD are supported for external fetches");
  if(originPost&&(method!=="POST"||typeof init.body!=="string"||Buffer.byteLength(init.body)>48_000))throw new Error("Invalid Origin request");
  if(originPost)headers.set("content-length",String(Buffer.byteLength(init.body as string)));
  const {url,address,family}=target;
  headers.delete("host");headers.set("accept-encoding","identity");
  return new Promise((resolve,reject)=>{
    const request=(url.protocol==="https:"?https:http).request(url,{method:init.method||"GET",headers:Object.fromEntries(headers),agent:false,family,signal:init.signal||undefined,lookup:(_host,options,callback)=>{if(options.all)(callback as any)(null,[{address,family}]);else callback(null,address,family);}},response=>{
      const h=new Headers();for(const [k,v] of Object.entries(response.headers)){if(Array.isArray(v))v.forEach(x=>h.append(k,x));else if(v!==undefined)h.set(k,String(v));}
      const status=response.statusCode||502;const empty=init.method==="HEAD"||[204,205,304].includes(status);
      if(empty)response.resume();
      try{resolve(new Response(empty?null:Readable.toWeb(response) as ReadableStream<Uint8Array>,{status,headers:h}));}catch(e){response.destroy();reject(e);}
    });
    request.setTimeout(originPost?originIdleTimeoutMs:15_000,()=>request.destroy(new Error("External request timed out")));
    request.on("error",reject);request.end(originPost?init.body as string:undefined);
  });
}

export async function safeFetchPublicUrl(
  rawUrl: string,
  init: RequestInit = {},
  options?: {
    maxRedirects?: number;
    allowedHosts?: string[];
    stripAuthOnCrossOrigin?: boolean;
  },
): Promise<Response> {
  const maxRedirects = options?.maxRedirects ?? 5;
  const stripAuth = options?.stripAuthOnCrossOrigin ?? true;
  let currentUrl = rawUrl;
  let initialOrigin: string | null = null;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const target = await resolveSafePublicUrl(currentUrl);
    const validated=target.url;
    if (options?.allowedHosts?.length) {
      const h = validated.hostname.toLowerCase();
      const ok = options.allowedHosts.some(
        (allowed) => h === allowed.toLowerCase() || h.endsWith(`.${allowed.toLowerCase()}`),
      );
      if (!ok) {
        throw new Error(`Host ${h} is not in the allowed host list`);
      }
    }
    if (!initialOrigin) initialOrigin = validated.origin;

    const headers = new Headers(init.headers);
    if (stripAuth && validated.origin !== initialOrigin) {
      headers.delete("authorization");
      headers.delete("cookie");
    }

    const res = await pinnedFetch(target,init,headers);

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) return res;
      if (hop === maxRedirects) {
        throw new Error("Too many redirects");
      }
      await res.body?.cancel().catch(()=>{});
      currentUrl = new URL(location, validated).toString();
      if(validated.protocol==="https:"&&new URL(currentUrl).protocol!=="https:")throw new Error("HTTPS downgrade denied");
      continue;
    }

    return res;
  }

  throw new Error("Too many redirects");
}

// This fixed first-party model endpoint is the only external POST permitted here.
// No URL is accepted from a chat or other caller; DNS is pinned and redirects are never followed.
export const ORIGIN_MODAL_URL="https://ansofttop-bot--igseek-origin-v5-private-origin-api.us-east.modal.run/v1/chat/completions";
export async function postToOriginModal(url:string,init:RequestInit):Promise<Response>{
  if(url!==ORIGIN_MODAL_URL||init.method!=="POST")throw new Error("Unexpected Origin endpoint");
  const target=await resolveSafePublicUrl(url);
  const response=await pinnedFetch(target,init,new Headers(init.headers),true);
  if(response.status>=300&&response.status<400){void response.body?.cancel().catch(()=>{});throw new Error("Unexpected Origin redirect");}
  return response;
}


// The Milan endpoint is independently configured by the operator. Canonical exact
// host + path matching is required, including for publicly routed IPv4 literals.
export function validateOrigin14Endpoint(raw:string,host:string):boolean{
  if(!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)||!host.includes(".")||host.includes("..")||isForbiddenHostname(host))return false;
  try {
    const u=new URL(raw);
    return u.hostname===host&&raw===`https://${host}/v1/chat/completions`;
  }catch{return false;}
}
export async function postToOrigin14Milan(url:string,init:RequestInit,allowedHost:string):Promise<Response>{
  if(!validateOrigin14Endpoint(url,allowedHost)||init.method!=="POST")throw Error("Unexpected Milan endpoint");
  const {bounded}=await import("./isolated-text-http");
  const target=await bounded(resolveSafePublicUrl(url),init.signal??AbortSignal.timeout(260_000));
  init.signal?.throwIfAborted();
  const response=await pinnedFetch(target,init,new Headers(init.headers),true,260_000);
  if(response.status>=300&&response.status<400){void response.body?.cancel().catch(()=>{});throw Error("Unexpected Milan redirect");}
  return response;
}
