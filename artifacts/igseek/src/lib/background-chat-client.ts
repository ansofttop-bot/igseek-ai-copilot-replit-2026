import { auth } from "./firebase";
import { watchRecovery } from "./background-recovery-watch";
import { BG_CHANGED, registerJob, forgetJobs, saveLocalBackground, type BackgroundMeta, type RecoveredBackground, type BackgroundState } from "./background-recovery";
export type { BackgroundState, RecoveredBackground } from "./background-recovery";
export function saveBackgroundLocalResult(meta:BackgroundMeta,result:Record<string,unknown>,status:BackgroundState,deadline?:string):boolean{
  if(auth.currentUser?.uid!==meta.owner)return false;
  try{
    const saved=saveLocalBackground(window.localStorage,meta,{status,deadline:deadline||new Date(Date.now()+240000).toISOString(),
      result:{...result,id:meta.id,chatId:meta.chatId,role:"assistant"}});
    if(saved)emitChange();
    return saved;
  }catch{return false;}
}
export type BackgroundJob=BackgroundMeta & {onDispatch?:()=>void;onRejected?:()=>void};
const emitChange=()=>{try{window.dispatchEvent(new Event(BG_CHANGED));}catch{}};
export function forgetBackgroundJob(owner:string,selector:{id?:string;chatId?:string}){
  try{forgetJobs(window.localStorage,owner,selector);emitChange();}catch{}
}
export function watchBackgroundRecovery(owner:string,chatId:string,receive:(result:RecoveredBackground)=>void,skip?:(id:string)=>boolean){
  return watchRecovery({currentUser:()=>auth.currentUser,storage:window.localStorage,events:window,
    fetch:(path,init)=>fetch(path,init),now:Date.now,later:(fn,delay)=>setTimeout(fn,delay),clear:id=>clearTimeout(id)},owner,chatId,receive,skip);
}
export function backgroundStatus(value:unknown):BackgroundState|undefined {
  return value==="running"||value==="complete"||value==="failed"||value==="cancelled"?value:undefined;
}
export function backgroundRunning(status:unknown,deadline?:string):boolean {
  return status==="running"&&typeof deadline==="string"&&Date.parse(deadline)>Date.now();
}
export async function cancelBackgroundChat(owner:string,id:string):Promise<boolean>{
  const current=auth.currentUser;
  if(!current||current.uid!==owner)return false;
  try{
    const token=await current.getIdToken();
    if(auth.currentUser?.uid!==owner)return false;
    // A user may tap Stop while the job's first durable write is in flight.
    // Retry an initial not-found once, not the generation itself.
    for(let i=0;i<2;i++){
      const response=await fetch("/api/background-chat?id="+encodeURIComponent(id),{method:"DELETE",headers:{authorization:"Bearer "+token},keepalive:true});
      if(response.ok)return true;
      if(response.status!==404||i===1)return false;
      await new Promise(resolve=>setTimeout(resolve,700));
      if(auth.currentUser?.uid!==owner)return false;
    }
    return false;
  }catch{return false;}
}

// Foreground fallback is permitted only for an explicitly rejected
// pre-inference durable-store initialization, never for a lost network reply.
export async function fetchChat(init:RequestInit,job?:BackgroundJob):Promise<Response>{
  if(!job||auth.currentUser?.uid!==job.owner||!init.body)return fetch("/api/chat",init);
  const headers=new Headers(init.headers);
  const token=await auth.currentUser.getIdToken();
  if(auth.currentUser?.uid!==job.owner)throw Error("Account changed");
  init.signal?.throwIfAborted();
  headers.set("authorization","Bearer "+token);
  const payload=JSON.parse(String(init.body));
  const {owner,id,chatId,position,createdAt}=job;
  try{registerJob(window.localStorage,{owner,id,chatId,position,createdAt});emitChange();}catch{}
  job.onDispatch?.();
  const response=await fetch("/api/background-chat",{...init,headers,body:JSON.stringify({job:{id,chatId,position,createdAt},payload})});
  if(response.status===503){
    const failure=await response.clone().json().catch(()=>null);
    if(failure?.code==="background_unavailable"){
      forgetBackgroundJob(owner,{id});
      job.onRejected?.();
      const foreground=await fetch("/api/chat",{...init,headers});
      const report=new Headers(foreground.headers);
      report.set("x-igseek-background-unavailable","1");
      return new Response(foreground.body,{status:foreground.status,headers:report});
    }
  }
  if([400,401,403,405].includes(response.status)){forgetBackgroundJob(owner,{id});job.onRejected?.();}
  return response;
}
