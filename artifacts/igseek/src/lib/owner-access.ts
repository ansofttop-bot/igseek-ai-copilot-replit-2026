// Server-only owner authority. No cofounder, plan, email, model, UI or
// Firebase claim substitutes for the operator-provisioned singleton UID.
import { getUserFromToken, type AuthedUser } from "./memory-server";
import { getActiveOwnerUid, readOwnerAudit } from "./owner-store";
import { OwnerAccessError, ownerJson, ownerError, validOwnerUid } from "./owner-common";
export { OwnerAccessError, ownerJson, ownerError } from "./owner-common";
type OwnerAccessDeps = {
  verify(token:string):Promise<AuthedUser|null>;
  activeOwner():Promise<string|null>;
};
const defaults:OwnerAccessDeps={verify:getUserFromToken,activeOwner:getActiveOwnerUid};
const verified=(user:AuthedUser|null):user is AuthedUser=>!!(
  user?.isJwt===true && validOwnerUid(user.id) && typeof user.signInProvider==="string" &&
  !!user.signInProvider && user.signInProvider!=="anonymous"
);
export async function inspectOwnerRequest(request:Request,deps:OwnerAccessDeps=defaults):Promise<{user:AuthedUser;isOwner:boolean}>{
  const header=request.headers.get("authorization")??"";
  if(header.length>16384||!/^Bearer [^\s]+$/i.test(header))throw new OwnerAccessError(401,"owner_auth_required");
  let user:AuthedUser|null;
  try { user=await deps.verify(header.slice(7)); } catch { throw new OwnerAccessError(401,"owner_auth_required"); }
  if(!verified(user))throw new OwnerAccessError(401,"owner_auth_required");
  let active:string|null;
  try { active=await deps.activeOwner(); } catch { throw new OwnerAccessError(503,"owner_storage_unavailable"); }
  if(active!==null&&!validOwnerUid(active))throw new OwnerAccessError(503,"owner_storage_unavailable");
  return {user,isOwner:active!==null&&active===user.id};
}
export async function requireOwner(request:Request,deps:OwnerAccessDeps=defaults):Promise<{user:AuthedUser;uid:string;ownerId:string}> {
  const {user,isOwner}=await inspectOwnerRequest(request,deps);
  if(!isOwner)throw new OwnerAccessError(403,"owner_forbidden");
  return {user,uid:user.id,ownerId:user.id};
}
export async function handleOwnerMe(request:Request,deps:OwnerAccessDeps=defaults):Promise<Response>{
  if(request.method!=="GET")return ownerJson({ok:false,code:"owner_method_not_allowed"},405);
  try {
    const {user,isOwner}=await inspectOwnerRequest(request,deps);
    return ownerJson(isOwner?{ok:true,role:"owner",ownerId:user.id}:{ok:true,role:"member"});
  } catch(error) { return ownerError(error); }
}
export async function handleOwnerAudit(request:Request,deps:OwnerAccessDeps=defaults,
    read:(uid:string)=>Promise<unknown>=readOwnerAudit):Promise<Response>{
  if(request.method!=="GET")return ownerJson({ok:false,code:"owner_method_not_allowed"},405);
  try {
    const {uid}=await requireOwner(request,deps);
    return ownerJson({ok:true,items:await read(uid)});
  } catch(error) { return ownerError(error); }
}
