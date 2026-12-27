import { z } from 'zod';
import { spaceIdSchema } from './space-contract';

const uuidPart='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const acquiredId=new RegExp(`^space-(${uuidPart})(?:--${uuidPart})?$`);
// IDs carry only an opaque acquisition key, never seller/buyer account IDs.
// This hint is not authorization: Space checks the holder on each publication.
export function acquisitionOfThread(id:string){return acquiredId.exec(id)?.[1]??null;}
const plainChatId=new RegExp(`^${uuidPart}$`,"i");
export function isBrowserChatId(id:unknown):id is string {
  return typeof id==="string" && id.length<=80 && (plainChatId.test(id) || acquisitionOfThread(id)!==null);
}
export function acquisitionBranchId(parent:string,unique:string){const acquisition=acquisitionOfThread(parent);return acquisition?`space-${acquisition}--${unique}`:unique;}
// The caller chooses only an acquisition. Source text, ownership, receipt IDs,
// prices and message roles are never accepted from the browser.
export const spaceChatImportRequest=z.object({action:z.literal('import_space_chat'),copyId:spaceIdSchema}).strict();
const receiptSchema=z.object({ok:z.literal(true),durable:z.literal(true),copyId:spaceIdSchema,chatId:z.string().regex(acquiredId)}).strict();
export async function openAcquiredChat(copyId:string,getToken:()=>Promise<string>,current:()=>boolean,send:typeof fetch=fetch){
  const request=spaceChatImportRequest.parse({action:'import_space_chat',copyId});
  if(!current())throw Error('space_import_account_changed');
  const token=await getToken();
  if(!token||!current())throw Error('space_import_account_changed');
  const response=await send('/api/sync',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000),headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify(request)});
  const body=await response.json().catch(()=>null);
  if(!current())throw Error('space_import_account_changed');
  if(response.status===410)throw Error('space_import_deleted');
  const result=receiptSchema.safeParse(body);
  if(!response.ok||!result.success||result.data.copyId!==request.copyId||result.data.chatId!==`space-${request.copyId}`)throw Error('space_import_unconfirmed');
  return result.data.chatId;
}
