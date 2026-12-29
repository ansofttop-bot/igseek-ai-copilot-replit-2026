// Server-only. Uploads are user actions, not browser tool/model arguments.
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { Page, ElementHandle } from "playwright-core";
import { uploadSource, secureOrigin } from "./browser-upload-path";
export { uploadSource, secureOrigin } from "./browser-upload-path";

export const MAX_BROWSER_UPLOAD_BYTES = 2 * 1024 * 1024;
export type BrowserUpload = { name:string; mime:string; base64:string; origin:string };
export async function readUpload(workspaceDir:string,raw:unknown,origin:string,signal:AbortSignal):Promise<BrowserUpload>{
  const source=uploadSource(raw);
  if(!source || !secureOrigin(origin))throw Error("invalid upload");
  const target=path.resolve(workspaceDir,source.rel);
  if(await fs.realpath(workspaceDir)!==workspaceDir || await fs.realpath(target)!==target)throw Error("invalid upload");
  const handle=await fs.open(target,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW);
  try{
    if(await fs.realpath("/proc/self/fd/"+handle.fd)!==target)throw Error("source changed");
    const a=await handle.stat({bigint:true});
    if(!a.isFile()||a.nlink!==1n||a.size<=0n||a.size>BigInt(MAX_BROWSER_UPLOAD_BYTES))throw Error("invalid source");
    const out=Buffer.alloc(Number(a.size));
    let offset=0;
    while(offset<out.length){signal.throwIfAborted();const n=await handle.read(out,offset,out.length-offset,offset);if(!n.bytesRead)throw Error();offset+=n.bytesRead;}
    const b=await handle.stat({bigint:true});
    signal.throwIfAborted();
    if(a.size!==b.size||a.ctimeNs!==b.ctimeNs||b.nlink!==1n)throw Error("source changed");
    return {name:source.name,mime:source.mime,origin,base64:out.toString("base64")};
  }finally{await handle.close();}
}
// Exactly one visible file control in the authorized top-level HTTPS document.
// Do not click a form's submit button. JS on that site can read the file immediately.
export async function attachUpload(page:Page,upload:BrowserUpload|undefined,beforeDispatch:()=>void):Promise<boolean>{
  if(!upload || !secureOrigin(upload.origin) || new URL(page.url()).origin!==upload.origin || !uploadSource(upload.name) ||
    uploadSource(upload.name)?.name!==upload.name || uploadSource(upload.name)?.mime!==upload.mime || typeof upload.base64!=="string" ||
    !upload.base64 || upload.base64.length>Math.ceil(MAX_BROWSER_UPLOAD_BYTES/3)*4)return false;
  const data=Buffer.from(upload.base64,"base64");
  if(!data.length||data.length>MAX_BROWSER_UPLOAD_BYTES||data.toString("base64")!==upload.base64)return false;
  const handles=await page.locator("input[type=file]:visible").elementHandles();
  try{
    if(handles.length!==1)return false;
    const field=handles[0] as ElementHandle<HTMLInputElement>;
    const allowed=await field.evaluate((el,origin)=>el.isConnected&&el.ownerDocument===document&&window===window.top&&location.origin===origin&&
      el.type==="file"&&!el.disabled&&!el.hasAttribute("webkitdirectory")&&(!el.form || new URL(el.form.action||document.URL,document.baseURI).origin===origin),upload.origin);
    if(!allowed)return false;
    beforeDispatch();
    await field.setInputFiles({name:upload.name,mimeType:upload.mime,buffer:data},{timeout:5000});
    return true;
  }finally{await Promise.allSettled(handles.map(h=>h.dispose()));}
}
