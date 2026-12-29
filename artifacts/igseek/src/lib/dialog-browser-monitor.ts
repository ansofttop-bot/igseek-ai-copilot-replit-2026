// Public document monitoring happens inside the dialog's disposable worker.
// Never visit with interactive browser cookies, run site scripts, follow
// redirects, or persist the page body.
import http from "node:http";
import https from "node:https";
import net from "node:net";
import {createHash} from "node:crypto";
import {publicWatchUrl, resolvePublicHost} from "./browser-public-network";

const EVERY=60_000, FOR=10*EVERY, MAX_BYTES=512*1024;
type Read=(url:URL,signal:AbortSignal)=>Promise<string>;
export async function readPublicRevision(url:URL,signal:AbortSignal){
  const target=publicWatchUrl(url.href);
  const host=target.hostname.replace(/^\[|\]$/g,""),ip=await resolvePublicHost(host);
  signal.throwIfAborted();
  const response=await new Promise<http.IncomingMessage>((resolve,reject)=>{
    const req=https.get({hostname:host,port:443,path:target.pathname,agent:false,
      servername:net.isIP(host)?undefined:host,family:net.isIP(ip),
      lookup:(_hostname,_options,cb)=>cb(null,ip,net.isIP(ip)),
      headers:{Accept:"text/html,text/plain,application/json,application/xml","Accept-Encoding":"identity"},signal},resolve);
    req.once("error",reject);
  });
  try {
    if(response.statusCode!==200||!/^(?:text\/(?:html|plain)|application\/(?:json|xml))(?:\s*;|$)/i.test(String(response.headers["content-type"])))throw Error();
    if(Number(response.headers["content-length"])>MAX_BYTES)throw Error();
    const hash=createHash("sha256");let bytes=0;
    for await(const chunk of response){bytes+=chunk.length;if(bytes>MAX_BYTES)throw Error();hash.update(chunk);}
    if(!response.complete)throw Error();
    return hash.digest("hex");
  }finally{response.destroy();}
}
export type WatchState="running"|"complete"|"stopped"|"failed";
export class DialogUrlWatch {
  private timer?:ReturnType<typeof setTimeout>;
  private abort=new AbortController();
  private until:number;
  private state:WatchState="running";
  private attempts=0;private checks=0;private changes=0;private errors=0;private lastCheck=0;
  private digest?:string;
  constructor(private url:URL,private read:Read=readPublicRevision,private now=Date.now,private interval=EVERY,private duration=FOR,private limit=10){this.until=now()+duration;}
  async start(){await this.tick();return this.summary();}
  summary(){return {state:this.state,host:this.url.hostname,checks:this.checks,changes:this.changes,errors:this.errors,lastCheck:this.lastCheck,expiresAt:this.until};}
  stop(){this.abort.abort();clearTimeout(this.timer);if(this.state==="running")this.state="stopped";}
  private async tick(){
    if(this.state!=="running")return;
    if(this.now()>=this.until||this.attempts>=this.limit){this.state="complete";return;}
    this.attempts++;
    try{
      const digest=await this.read(this.url,AbortSignal.any([this.abort.signal,AbortSignal.timeout(Math.max(1,Math.min(8000,this.until-this.now())))]));
      if(this.abort.signal.aborted)return;
      if(this.digest!==undefined&&digest!==this.digest)this.changes++;
      this.digest=digest;this.checks++;
    }catch{if(this.abort.signal.aborted)return;this.errors++;}
    this.lastCheck=this.now();
    if(!this.checks||this.errors>=2){this.state="failed";return;}
    if(this.now()+this.interval>=this.until||this.attempts>=this.limit){this.state="complete";return;}
    this.timer=setTimeout(()=>void this.tick(),this.interval);this.timer.unref?.();
  }
}
