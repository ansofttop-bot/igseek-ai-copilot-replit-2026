import {auth} from "@/lib/firebase";

export class CreatorRequestError extends Error {
  constructor(public readonly status: number, public readonly code: string) {super("Creator request failed");}
}
export const isCurrentCreatorOwner = (ownerId: string): boolean =>
  !!ownerId && auth.currentUser?.uid === ownerId && !auth.currentUser.isAnonymous;

/** No cached/fixture/email role, no local tokens and no cross-owner requests. */
export async function creatorRequest(ownerId:string,path:string,options:{method?:"GET"|"POST";body?:unknown;signal?:AbortSignal} = {}):Promise<unknown> {
  const account=auth.currentUser;
  if(!account||!isCurrentCreatorOwner(ownerId)||options.signal?.aborted)throw new CreatorRequestError(401,"not_signed_in");
  const token=await account.getIdToken();
  if(!token||!isCurrentCreatorOwner(ownerId)||options.signal?.aborted)throw new CreatorRequestError(401,"not_signed_in");
  const response=await fetch(path,{method:options.method??"GET",cache:"no-store",credentials:"same-origin",signal:options.signal,
    headers:{"Authorization":"Bearer "+token,...(options.method==="POST"?{"Content-Type":"application/json"}:{})},
    ...(options.method==="POST"?{body:JSON.stringify(options.body)}:{})});
  const data=await response.json().catch(()=>null);
  if(!isCurrentCreatorOwner(ownerId)||options.signal?.aborted)throw new CreatorRequestError(401,"not_signed_in");
  if(!response.ok||!data||data.ok===false)throw new CreatorRequestError(response.status,typeof data?.code==="string"?data.code:"unavailable");
  return data;
}
