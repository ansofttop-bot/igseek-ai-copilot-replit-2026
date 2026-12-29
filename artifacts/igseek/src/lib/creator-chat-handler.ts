import {randomUUID} from "node:crypto";
import type {AuthedUser} from "./memory-server";
import {appendCreatorTurn,creatorChatCapability,creatorMessageLimit,isCreatorChatKind,type CreatorChatKind,type CreatorPublicationDraft,type CreatorThread,type CreatorMessage} from "./creator-chat-contract.ts";
export class CreatorChatError extends Error{constructor(public status:number,message:string){super(message);}}
type LaneCapability=typeof creatorChatCapability[CreatorChatKind];
type Access={owner:string;user:AuthedUser;capabilities:readonly string[]};
export type CreatorChatDependencies={
 authorize:(request:Request,capability:LaneCapability)=>Promise<Access>;
 thread:(owner:string,kind:CreatorChatKind,capabilities:readonly string[])=>Promise<CreatorThread>;
 commit:(owner:string,previous:CreatorThread,next:CreatorThread)=>Promise<boolean>;
 saveDraft:(owner:string,kind:"idea"|"post",text:string)=>Promise<CreatorPublicationDraft>;
 generate:(kind:CreatorChatKind,user:AuthedUser,history:CreatorMessage[],request:Request)=>Promise<string>;
};
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"cache-control":"private,no-store","vary":"Authorization"}});
const validText=(v:unknown):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=creatorMessageLimit&&!/\x00/u.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const onlyKeys=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(key=>keys.includes(key));
export function createCreatorChatHandler(deps:CreatorChatDependencies){
 return async function handler(request:Request):Promise<Response>{
  try{
   const method=request.method.toUpperCase();let body:Record<string,unknown>={};
   if(method==="GET"){const q=new URL(request.url).searchParams;if([...q.keys()].some(k=>k!=="kind")||q.getAll("kind").length!==1)throw new CreatorChatError(400,"Invalid conversation");body={kind:q.get("kind")};}
   else if(method==="POST"){
    if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json"||Number(request.headers.get("content-length")||0)>24000)throw new CreatorChatError(400,"Invalid request");
    const text=await request.text();if(text.length>24000)throw new CreatorChatError(400,"Invalid request");
    try{const parsed=JSON.parse(text);if(!object(parsed))throw Error();body=parsed;}catch{throw new CreatorChatError(400,"Invalid request");}
   }else return json({ok:false,error:"Method not allowed"},405);
   if(!isCreatorChatKind(body.kind))throw new CreatorChatError(400,"Invalid conversation");
   const kind=body.kind,capability=creatorChatCapability[kind],access=await deps.authorize(request,capability);
   if(method==="GET")return json({ok:true,thread:await deps.thread(access.owner,kind,access.capabilities)});
   if(body.action==="saveDraft"){
    if((kind!=="idea"&&kind!=="post")||!onlyKeys(body,["action","kind","text"])||!validText(body.text))throw new CreatorChatError(400,"Invalid draft");
    return json({ok:true,draft:await deps.saveDraft(access.owner,kind,body.text.trim())});
   }
   if(body.action!=="send"||!onlyKeys(body,["action","kind","revision","text"])||!validText(body.text)||typeof body.revision!=="number"||!Number.isSafeInteger(body.revision)||body.revision<0)throw new CreatorChatError(400,"Invalid message");
   const previous=await deps.thread(access.owner,kind,access.capabilities);
   if(previous.revision!==body.revision)throw new CreatorChatError(409,"Refresh conversation");
   const user:CreatorMessage={id:randomUUID(),role:"user",content:body.text.trim()};
   const answer=await deps.generate(kind,access.user,[...previous.messages.slice(-12),user],request);
   if(!validText(answer))throw new CreatorChatError(502,"Draft response unavailable");
   request.signal.throwIfAborted();
   const current=await deps.authorize(request,capability);
   if(current.owner!==access.owner)throw new CreatorChatError(403,"Unavailable");
   const next=appendCreatorTurn(previous,user,{id:randomUUID(),role:"assistant",content:answer.trim()});
   if(!await deps.commit(access.owner,previous,next))throw new CreatorChatError(409,"Refresh conversation");
   return json({ok:true,thread:next});
  }catch(error){const status=error instanceof CreatorChatError?error.status:503;return json({ok:false,error:status===409?"Refresh conversation":status===400?"Invalid request":status===401?"Sign in required":status===403?"Unavailable":status===502?"Draft response unavailable":"Service temporarily unavailable"},status);}
 };
}
