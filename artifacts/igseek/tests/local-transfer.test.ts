import test from "node:test";
import assert from "node:assert/strict";
import { buildTransferContext, collectTransferEntries, commitTransfer, openTransfer, previewTransfer, sealTransfer, transferReadable, TRANSFER_MAX_TEXT } from "../src/lib/local-transfer.ts";
import { guidedSlot, rootTree, registerGuidedRoot, forgetGuided, GUIDED_LOCK_NAME } from "../src/lib/guided-tree.ts";
import { castStorageKey, newCastSession, prepareCastRound, saveCastSession } from "../src/lib/cast-client.ts";
import { assistantNameKey } from "../src/lib/assistant-display-name.ts";
import { assistantAppearanceKey } from "../src/lib/assistant-appearance.ts";
import { legacyThreadId, transcriptKey } from "../src/lib/assistant-threads.ts";
const owner="fixture-owner",other="other-owner",thread=legacyThreadId(owner),pass="separate fixture passphrase 39";
const step={version:1 as const,goal:"Plan a fair",decisions:[],draft:"A private draft",question:"Where?",options:[{label:"Inside",impact:"Less weather risk"},{label:"Outside",impact:"More room"}],final:false};
const proposal={version:1 as const,topic:"Balance choices",suggested:false,personas:[{id:"a",name:"Anna",role:"Planner"},{id:"b",name:"Bob",role:"Reviewer"}]};
const chats={c1:{id:"c1",user_id:owner},c2:{id:"c2",user_id:other},c3:{id:"c3"}};
const guided={id:"g1",kind:"guided_choices",language:"igseek_guided_choices",title:"Rewind",content:JSON.stringify(step)};
const cast={id:"k1",language:"igseek_cast",title:"Cast",content:JSON.stringify(proposal)};
const messages={
 m1:{id:"m1",role:"assistant",user_id:owner,chat_id:"c1",artifacts:[guided,cast]},
 m2:{id:"m2",role:"assistant",user_id:other,chat_id:"c2",artifacts:[{...guided,id:"otherCard"}]},
 m3:{id:"m3",role:"assistant",chat_id:"c3",artifacts:[{...guided,id:"guestCard"}]}
};
function store(seed:Record<string,string>={}){
 const map=new Map(Object.entries(seed)),reads:string[]=[];
 return{map,reads,get length(){return map.size;},key:i=>[...map.keys()][i]??null,getItem(k){reads.push(k);return map.get(k)??null;},setItem(k,v){map.set(k,v);}};
}
const gkey=guidedSlot({ownerId:owner,scopeId:"c1",workspace:"chat"},"m1","g1")!.key;
const ckey=castStorageKey({ownerId:owner,scopeId:"c1",workspace:"chat"},"k1")!;
const dkey=transcriptKey(owner,thread)+":draft";
const fixture=()=>{const s=store({
 [gkey]:JSON.stringify(rootTree(step)),[dkey]:"PRIVATE DRAFT",
 [assistantNameKey(owner)]:"Kitsun custom",[assistantAppearanceKey(owner)]:"kitsun",
 [transcriptKey(other,legacyThreadId(other))+":draft"]:"other draft",
 ["igseek:local_user"]:"TOKEN_DO_NOT_READ",["firebase:authUser"]:"AUTH_DO_NOT_READ",["igseek:guest-store"]:"GUEST_DO_NOT_READ",
 [guidedSlot({ownerId:other,scopeId:"c2",workspace:"chat"},"m2","otherCard")!.key]:JSON.stringify(rootTree(step))
 });
 const session=prepareCastRound(newCastSession(proposal),"Question",["a"])!;
 assert.ok(saveCastSession(s,ckey,cast.content,session));return s;};
const make=(s,uid=owner,data=messages,active=()=>true)=>buildTransferContext(uid,s,active,{chats,messages:data,threads:[legacyThreadId(uid)]});
Object.defineProperty(globalThis,"navigator",{configurable:true,value:{locks:{request:async(_name,_opts,fn)=>fn()}}});
test("only owner-bound typed entries; no auth/session/guest/other reads",()=>{
 const s=fixture(), before=[...s.map]; const collected=collectTransferEntries(make(s));
 assert.equal(collected.entries.length,5,JSON.stringify(collected));assert.deepEqual([...s.map],before);
 assert.ok(!s.reads.some(k=>k.includes(other)||/local_user|firebase:|guest-store/.test(k)),s.reads.join("\n"));
 assert.equal(collected.skipped,0);
 assert.throws(()=>collectTransferEntries(make(s,owner,messages,()=>false)),/owner/);
});
test("encrypted package shows 5 records, restores only Rewind on isolated client",async()=>{
 const source=fixture(),from=make(source),entries=collectTransferEntries(from).entries;
 const text=await sealTransfer(from,entries,pass);
 assert.ok(text.startsWith("IGSEEK1."));assert.ok(text.length<=TRANSFER_MAX_TEXT);assert.ok(!text.includes("PRIVATE DRAFT")&&!text.includes(owner));
 const dest=store(),to=make(dest),received=await openTransfer(to,text,pass);
 assert.equal(dest.length,0);const previews=previewTransfer(to,received);
 assert.equal(previews.filter(x=>x.status==="ready").length,1);
 assert.equal(previews.filter(x=>x.status==="portable").length,4);
 assert.equal(transferReadable(received.find(e=>e.type==="assistant-draft")!),"PRIVATE DRAFT");
 const castCopy=transferReadable(received.find(e=>e.type==="cast")!);
 assert.match(castCopy,/Question/);assert.match(castCopy,/"source"/);assert.match(castCopy,/"savedState"/);
 const res=await commitTransfer(to,received);assert.deepEqual(res,{added:1,present:0,skipped:4,failed:0});
 assert.equal(dest.map.get(dkey),undefined);assert.equal(dest.map.get(ckey),undefined);assert.equal(dest.map.get(assistantNameKey(owner)),undefined);assert.equal(dest.map.get(assistantAppearanceKey(owner)),undefined);
 assert.ok([...dest.map.keys()].every(k=>!k.includes(other)));
 assert.deepEqual(await commitTransfer(to,received),{added:0,present:1,skipped:4,failed:0});
 assert.equal(source.map.get(dkey),"PRIVATE DRAFT");
 assert.deepEqual(collectTransferEntries(to).entries,entries.filter(e=>e.type==="rewind"));
});
test("wrong password, modified ciphertext, wrong account, oversized input and stale auth reject",async()=>{
 const source=fixture(),from=make(source),entries=collectTransferEntries(from).entries;
 const text=await sealTransfer(from,entries,pass), dest=store();
 await assert.rejects(openTransfer(make(dest),text,"wrong password 12345"),/decrypt/);
 const j=text.length-10,tampered=text.slice(0,j)+(text[j]==="A"?"B":"A")+text.slice(j+1);
 await assert.rejects(openTransfer(make(dest),tampered,pass),/decrypt|format/);
 await assert.rejects(openTransfer(make(dest,other),text,pass),/owner/);
 await assert.rejects(openTransfer(make(dest),"a".repeat(TRANSFER_MAX_TEXT+1),pass),/format/);
 await assert.rejects(openTransfer(make(dest,owner,messages,()=>false),text,pass),/owner/);
 assert.equal(dest.length,0);
});
test("conflicts, missing source and destination changes never overwritten",async()=>{
 const source=fixture(),from=make(source),entries=collectTransferEntries(from).entries;
 const text=await sealTransfer(from,entries,pass),dest=store({[dkey]:"TARGET VERSION"}),to=make(dest,owner,{});
 const received=await openTransfer(to,text,pass),p=previewTransfer(to,received);
 assert.equal(p.filter(x=>x.status==="conflict").length,1);assert.equal(p.filter(x=>x.status==="missing").length,2);
 const status=await commitTransfer(to,received);assert.deepEqual(status,{added:0,present:0,skipped:5,failed:0});
 assert.equal(dest.map.get(dkey),"TARGET VERSION");assert.equal(dest.map.has(gkey),false);
});
test("late account change and storage quota are not claimed as imported",async()=>{
 const source=fixture(),from=make(source),entries=collectTransferEntries(from).entries;
 const text=await sealTransfer(from,entries,pass),dest=store(),to=make(dest);
 const decoded=await openTransfer(to,text,pass);
 await assert.rejects(commitTransfer(to,decoded,()=>make(dest,other)),/owner/);assert.equal(dest.length,0);
 dest.setItem=()=>{throw Error("quota");};
 assert.deepEqual(await commitTransfer(to,decoded),{added:0,present:0,skipped:4,failed:1});
});

test("obvious private credentials in otherwise selected user text are excluded",()=>{
 const s=fixture();s.map.set(dkey,"example Authorization: Bearer abcdefghijklmnopqrstuvwxyz");
 const data=collectTransferEntries(make(s));assert.equal(data.entries.length,4);assert.equal(data.skipped,1);
});

test("missing source remains readable but cannot enable a tool; deleted source excluded",()=>{
 const source=fixture(),entries=collectTransferEntries(make(source)).entries,dest=store();
 const absent=previewTransfer(make(dest,owner,{}),entries).find(p=>p.entry.type==="rewind")!;
 assert.equal(absent.status,"missing");assert.match(transferReadable(absent.entry),/A private draft/);
 const deleted=buildTransferContext(owner,source,()=>true,{chats,messages,deletedMessages:new Set(["m1"]),threads:[thread]});
 assert.ok(!collectTransferEntries(deleted).entries.some(e=>e.type==="rewind"||e.type==="cast"));
});
test("Rewind-only commit shares its writer lock and rechecks conflicts before write",async()=>{
 const source=fixture(),entries=collectTransferEntries(make(source)).entries,dest=store(),before=make(dest),names:string[]=[];
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{locks:{request:async(name,_opts,fn)=>{names.push(name);return fn();}}}});
 assert.equal(previewTransfer(before,entries).find(p=>p.entry.type==="rewind")?.status,"ready");
 const result=await commitTransfer(before,entries,()=>{dest.map.set(gkey,"NEWER TARGET");return make(dest);});
 assert.deepEqual(result,{added:0,present:0,skipped:5,failed:0});assert.equal(dest.map.get(gkey),"NEWER TARGET");assert.ok(names.includes(GUIDED_LOCK_NAME));
});
test("Rewind memory-only receipt remains a conflict; no disk write",async()=>{
 const uniqueOwner="fixture-memory-owner",scope="memory-chat",msg="memory-message",artifact="memory-artifact";
 const uniqueSlot=guidedSlot({ownerId:uniqueOwner,workspace:"chat",scopeId:scope},msg,artifact)!;
 const local=store({[uniqueSlot.key]:JSON.stringify(rootTree(step))});
 const info={chats:{[scope]:{id:scope,user_id:uniqueOwner}},messages:{[msg]:{id:msg,user_id:uniqueOwner,chat_id:scope,role:"assistant",artifacts:[{...guided,id:artifact}]}},threads:[]};
 const context=buildTransferContext(uniqueOwner,local,()=>true,info);
 const entries=collectTransferEntries(context).entries;assert.equal(entries.length,1);
 assert.ok(await registerGuidedRoot(uniqueSlot,step)); // Node has no DOM storage -> memory-only
 const dest=store(),target=buildTransferContext(uniqueOwner,dest,()=>true,info);
 assert.equal(previewTransfer(target,entries)[0].status,"conflict");
 assert.deepEqual(await commitTransfer(target,entries),{added:0,present:0,skipped:1,failed:0});
 assert.equal(dest.length,0);await forgetGuided(uniqueOwner,"chat",scope,msg);
});
