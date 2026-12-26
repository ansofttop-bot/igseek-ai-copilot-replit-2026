import { BranchFailure, type EditBranch } from "./chat-edit-branch";
import type { SyncBranchRequest } from "./sync-contract";

export function branchSyncRequest(sourceId:string,branch:EditBranch):SyncBranchRequest {
  const {id,title,updated_at}=branch.header;
  return {action:"fork_chat",sourceId,source:branch.source,header:{id,title,updated_at},rowIds:branch.rows.map(row=>row.id)};
}

// A server-accepted idempotent fork receipt is scoped to the current account and
// exact generated IDs. A transport failure is NOT an invitation to fall back
// to the legacy store, which could create a second partial chat.
export async function sendDurableEditBranch(request:SyncBranchRequest,token:string,current:()=>boolean,
  send:typeof fetch=fetch):Promise<"durable"|"legacy"> {
  if(!token||!current())throw new BranchFailure("unavailable");
  const response=await send("/api/sync",{method:"POST",credentials:"same-origin",redirect:"error",cache:"no-store",
    signal:AbortSignal.timeout(20000),headers:{"content-type":"application/json",authorization:`Bearer ${token}`},body:JSON.stringify(request)});
  const receipt=await response.json().catch(()=>null);
  if(!current())throw new BranchFailure("changed");
  if(response.status===409&&receipt?.code==="branch_legacy_backend")return "legacy";
  if(response.status===409&&receipt?.code==="branch_source_changed")throw new BranchFailure("changed");
  if(!response.ok||receipt?.ok!==true||receipt.durable!==true||receipt.branchId!==request.header.id||
    !Array.isArray(receipt.rowIds)||receipt.rowIds.length!==request.rowIds.length||receipt.rowIds.some((id:unknown,i:number)=>id!==request.rowIds[i]))throw new BranchFailure("unavailable");
  return "durable";
}
