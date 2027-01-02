import type {OriginToolBadge} from "./origin14-tool-catalog";
import {creatorRequest} from "@/components/creator/creator-request";
import {origin14History, ORIGIN14_MODEL_ID} from "./origin-chat-history";
const path="/api/chat?purpose=origin14-milan";
export async function origin14Status(uid:string,signal:AbortSignal){
  const r=await creatorRequest(uid,path,{method:"POST",body:{action:"status"},signal}) as {ok?:boolean;model?:string;configured?:boolean};
  if(!r.ok||r.model!==ORIGIN14_MODEL_ID)throw Error("Origin 14B status unavailable");
  return {uid,configured:r.configured===true};
}
export function origin14Reply(uid:string,messages:Parameters<typeof origin14History>[0],signal:AbortSignal){
  return creatorRequest(uid,path,{method:"POST",body:{action:"chat",messages:origin14History(messages)},signal}) as Promise<{ok?:boolean;model?:string;text?:string;source?:"service_metadata"|"model";toolReceipt?:OriginToolBadge;truncated?:boolean}>;
}
