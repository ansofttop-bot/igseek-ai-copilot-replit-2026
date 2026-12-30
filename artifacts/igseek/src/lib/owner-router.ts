// Shared owner entry point for Vercel and the standalone API server.
// The only public section has an intentionally separate handler and no UID
// from the request. Every private feature gets an independent owner check.
import { requireOwner, handleOwnerMe, handleOwnerAudit, ownerError, ownerJson } from "./owner-access";
import { handleOwnerCommand } from "./owner-command";
import { handleOwnerOrigin, handlePublicOwnerOrigin } from "./owner-origin";
import { handleOwnerAccessManagement } from "./owner-management";
import { handleOwnerOperations } from "./owner-operations";
import { handleOwnerCommunity } from "./owner-community";

type Handler = (request:Request)=>Promise<Response>;
type RouterDeps = {
  authorize:(request:Request)=>Promise<unknown>;
  me:Handler; audit:Handler; publicOrigin:Handler;
  sections:Readonly<Record<string,Handler>>;
};
export function createOwnerRouter(deps:RouterDeps):Handler {
  return async request=>{
    try {
      const params=new URL(request.url).searchParams;
      const section=params.get("section");
      if(!section||params.getAll("section").length!==1)return ownerJson({ok:false,code:"owner_invalid_section"},400);
      if(section==="public-origin"){
        if(request.method!=="GET")return ownerJson({ok:false,code:"owner_method_not_allowed"},405);
        if([...params.keys()].some(k=>k!=="section"&&k!=="authorId")||params.getAll("authorId").length>1)return ownerJson({ok:false,code:"owner_invalid_section"},400);
        return await deps.publicOrigin(request);
      }
      if(section==="me"||section==="audit"){
        if(request.method!=="GET")return ownerJson({ok:false,code:"owner_method_not_allowed"},405);
        if([...params.keys()].some(k=>k!=="section"))return ownerJson({ok:false,code:"owner_invalid_section"},400);
        return await (section==="me"?deps.me:deps.audit)(request);
      }
      const handler=Object.prototype.hasOwnProperty.call(deps.sections,section)?deps.sections[section]:undefined;
      if(typeof handler!=="function")return ownerJson({ok:false,code:"owner_unknown_section"},404);
      if(request.method!=="GET"&&request.method!=="POST")return ownerJson({ok:false,code:"owner_method_not_allowed"},405);
      await deps.authorize(request);
      return await handler(request);
    } catch(error) { return ownerError(error); }
  };
}
export const handleOwnerRequest = createOwnerRouter({
  authorize:requireOwner,me:handleOwnerMe,audit:handleOwnerAudit,publicOrigin:handlePublicOwnerOrigin,
  sections:{command:handleOwnerCommand,origin:handleOwnerOrigin,access:handleOwnerAccessManagement,
    operations:handleOwnerOperations,community:handleOwnerCommunity}
});
