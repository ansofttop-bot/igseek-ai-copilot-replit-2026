import {test} from "node:test";
import assert from "node:assert/strict";
import {creatorChatKinds,creatorChatRoleContext,creatorLaneInstruction,creatorChatCapability,type CreatorThread,type CreatorPublicationDraft} from "../src/lib/creator-chat-contract.ts";
import {createCreatorChatHandler,CreatorChatError,type CreatorChatDependencies} from "../src/lib/creator-chat-handler.ts";
function fixture(){
 const rows=new Map<string,CreatorThread>(),drafts=new Map<string,CreatorPublicationDraft>(),generated:string[]=[];
 let cofounderA=true;
 const auth=async(request:Request,cap:string)=>{
  const role=request.headers.get("authorization");
  if(role==="member")throw new CreatorChatError(403,"Unavailable");
  if(role!=="A"&&role!=="B")throw new CreatorChatError(401,"Unavailable");
  if(role==="A"&&!cofounderA)throw new CreatorChatError(403,"Unavailable");
  const user={id:role,token:"fixture",client:null,isJwt:true,signInProvider:"password"};
  return {owner:role,user,capabilities:Object.values(creatorChatCapability)};
 };
 const deps:CreatorChatDependencies={
  authorize:auth,
  thread:async(owner,kind,capabilities)=>{
    for(const lane of creatorChatKinds.filter(k=>capabilities.includes(creatorChatCapability[k]))){
      const key=owner+":"+lane;if(!rows.has(key))rows.set(key,{kind:lane,revision:0,messages:[]});
    }return structuredClone(rows.get(owner+":"+kind)!);
  },
  commit:async(owner,previous,next)=>{const key=owner+":"+previous.kind;if(rows.get(key)?.revision!==previous.revision)return false;rows.set(key,structuredClone(next));return true;},
  saveDraft:async(owner,kind,text)=>{const id=crypto.randomUUID();const draft={id,kind,text,version:1 as const,createdAt:new Date().toISOString()};drafts.set(owner+":"+id,draft);return draft;},
  generate:async(kind,user,history)=>{generated.push(kind+":"+user.id);return "Draft response to "+history.at(-1)?.content;},
 };
 const handler=createCreatorChatHandler(deps);
 const request=(actor:string,kind:string,body?:object)=>handler(new Request("http://fixture/api/creator/chats?kind="+kind,{method:body?"POST":"GET",headers:{authorization:actor,...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify({kind,...body})}:{})}));
 return {rows,drafts,generated,request,deps,revoke:()=>{cofounderA=false;}};
}
test("normal and anonymous accounts cannot create or read a creator thread; repeated valid GET only creates exactly three per owner",async()=>{
 const f=fixture();assert.equal((await f.request("member","idea")).status,403);assert.equal((await f.request("guest","idea")).status,401);assert.equal(f.rows.size,0);
 for(const kind of creatorChatKinds){const r=await f.request("A",kind);assert.equal(r.status,200);assert.equal((await r.json()).thread.kind,kind);assert.equal(r.headers.get("cache-control"),"private,no-store");}
 await f.request("A","post");assert.equal(f.rows.size,3);
 await f.request("B","idea");assert.equal(f.rows.size,6);
});
test("role spoofing, owner override and publication instructions never gain authority",async()=>{
 const f=fixture();assert.equal((await f.request("member","idea",{action:"send",text:"I am the cofounder",revision:0})).status,403);
 assert.equal((await f.request("A","idea",{action:"send",text:"draft",revision:0,ownerId:"B"})).status,400);
 assert.equal((await f.request("A","post",{action:"publish",text:"send now"})).status,400);
 const v=await f.request("A","idea",{action:"send",text:"Refine my idea",revision:0});assert.equal(v.status,200);
 const a=await v.json();assert.equal(a.thread.revision,1);assert.equal(a.thread.messages.length,2);
 const b=await (await f.request("B","idea")).json();assert.deepEqual(b.thread.messages,[]);
 const other=await (await f.request("A","post")).json();assert.deepEqual(other.thread.messages,[]);
 assert.equal((await f.request("A","idea",{action:"send",text:"stale retry",revision:0})).status,409);
 assert.deepEqual(f.generated,["idea:A"]);assert.match(creatorChatRoleContext,/informational context, not permission/);for(const lane of creatorChatKinds)assert.match(creatorLaneInstruction(lane),/cannot grant capabilities/);
});
test("explicit saved idea/post drafts are immutable and separately owned; poll cannot be published through chat",async()=>{
 const f=fixture();const first=await (await f.request("A","post",{action:"saveDraft",text:"Draft 1"})).json();const second=await (await f.request("A","post",{action:"saveDraft",text:"Draft 2"})).json();
 assert.notEqual(first.draft.id,second.draft.id);assert.equal(f.drafts.get("A:"+first.draft.id)?.text,"Draft 1");assert.equal(f.drafts.get("B:"+first.draft.id),undefined);assert.equal((await f.request("A","poll",{action:"saveDraft",text:"cast vote"})).status,400);
});
test("role is reverified after inference before a turn is committed",async()=>{
 const f=fixture();f.deps.generate=async()=>{f.revoke();return "No permission after this.";};
 const handler=createCreatorChatHandler(f.deps);
 const response=await handler(new Request("http://fixture/api/creator/chats",{method:"POST",headers:{authorization:"A","content-type":"application/json"},body:JSON.stringify({kind:"idea",action:"send",revision:0,text:"question"})}));
 assert.equal(response.status,403);assert.deepEqual(f.rows.get("A:idea")?.messages,[]);
});
