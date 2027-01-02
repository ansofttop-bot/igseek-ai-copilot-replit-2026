import type {OriginToolBadge} from "./origin14-tool-catalog";
import {creatorRequest} from "@/components/creator/creator-request";
import {origin9MilanHistory, ORIGIN9_MILAN_MODEL_ID} from "./origin-chat-history";
const path="/api/chat?purpose=origin9-milan-preview";
export async function origin9MilanStatus(uid:string,signal:AbortSignal){
  const r=await creatorRequest(uid,path,{method:"POST",body:{action:"status"},signal}) as {ok?:boolean;model?:string;configured?:boolean};
  if(!r.ok||r.model!==ORIGIN9_MILAN_MODEL_ID)throw Error("Origin 9B V5 status unavailable");
  return {uid,configured:r.configured===true};
}
export function origin9MilanReply(uid:string,messages:Parameters<typeof origin9MilanHistory>[0],signal:AbortSignal){
  return creatorRequest(uid,path,{method:"POST",body:{action:"chat",messages:origin9MilanHistory(messages)},signal}) as Promise<{ok?:boolean;model?:string;text?:string;source?:"service_metadata"|"model";toolReceipt?:OriginToolBadge;truncated?:boolean}>;
}
