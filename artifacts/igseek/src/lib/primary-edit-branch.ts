import firebaseConfig from "../../firebase-applet-config.json";
import { getFirebaseProjectId } from "./auth-server";
import { fromFirestoreValue } from "./memory-server";
import { BranchFailure, branchRichFields } from "./chat-edit-branch";
import { validateBranchSource, type BranchSourceRow } from "./durable-edit-branch";
import type { SyncBranchRequest } from "./sync-contract";

// Verify an older, primary-only source with the already verified account's ID
// token and a strongly consistent Firestore batch read. No legacy write, no
// source repair, no private reasoning/alternate answers or unrelated rows.
export async function readPrimaryEditSource(uid:string,token:string,request:SyncBranchRequest,send:typeof fetch=fetch) {
  const project=getFirebaseProjectId();
  const database=(process.env.FIREBASE_DATABASE_ID||process.env.VITE_FIREBASE_DATABASE_ID||(firebaseConfig as any).firestoreDatabaseId||"(default)").trim();
  if(!project||!token)throw new BranchFailure("unavailable");
  const root=`projects/${project}/databases/${encodeURIComponent(database)}/documents`;
  const names=[`${root}/chats/${request.sourceId}`,...request.source.map(row=>`${root}/chat_messages/${row.id}`)];
  const response=await send(`https://firestore.googleapis.com/v1/${root}:batchGet`,{method:"POST",cache:"no-store",redirect:"error",
    signal:AbortSignal.timeout(8000),headers:{"content-type":"application/json",authorization:`Bearer ${token}`},
    body:JSON.stringify({documents:names,mask:{fieldPaths:["user_id","userId","ownerUid","chat_type","chatType","chat_id","chatId","role","content","position",...branchRichFields]}})});
  if(!response.ok)throw new BranchFailure("unavailable");
  const text=await response.text();let data:unknown;
  try{data=JSON.parse(text);}catch{try{data=text.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));}catch{throw new BranchFailure("unavailable");}}
  const found=new Map<string,BranchSourceRow>();
  for(const entry of (Array.isArray(data)?data:[data])) {
    const doc=entry?.found;
    if(!doc||typeof doc.name!=="string"||!names.includes(doc.name)||!doc.fields||typeof doc.updateTime!=="string"||found.has(doc.name))throw new BranchFailure("changed");
    found.set(doc.name,{doc_id:doc.name.split("/").at(-1)!,data:Object.fromEntries(Object.entries(doc.fields).map(([k,v])=>[k,fromFirestoreValue(v)]))});
  }
  if(found.size!==names.length)throw new BranchFailure("changed");
  const head=found.get(names[0])!,rows=names.slice(1).map(name=>found.get(name)!);
  // The primary-only branch cannot invent or reorder earlier messages.
  if(rows.some((row,i)=>row.data.position!==i))throw new BranchFailure("changed");
  validateBranchSource(uid,request,head,rows);
  return {head,rows};
}
