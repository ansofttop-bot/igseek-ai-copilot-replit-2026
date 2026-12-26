import { verifyFirebaseIdToken } from "./auth-server";
import { bounded, readJson } from "./isolated-text-http";
import {
  SPACE_KINDS, SPACE_PAGE_MAX, SPACE_REQUEST_BYTES_MAX, spaceIdSchema,
  spaceMutationSchema, spaceSnapshotSchema,
  type SpaceKind, type SpacePost, type SpaceSummary,
} from "./space-contract";
import { PostgresSpaceStore, type SpaceCursor, type SpaceListRecord, type SpaceRecord, type SpaceStore } from "./space-store";
import { prepareSpacePublication, SpaceInputError } from "./space-validation";

type Actor={uid:string;signInProvider?:string;email?:string;emailVerified?:boolean};
type Dependencies={store:SpaceStore; verify:(token:string)=>Promise<Actor|null>; moderators:()=>Set<string>; moderatorEmails?:()=>Set<string>};
const HEADERS={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:HEADERS});
function failure(status:number,code:string,error:string){return json({ok:false,code,error},status);}
const notFound=()=>failure(404,"not_found","Публикация не найдена.");
const signIn=()=>failure(401,"auth_required","Войдите в аккаунт, чтобы выполнить это действие.");
const forbidden=()=>failure(403,"forbidden","Недостаточно прав для этого действия.");
function moderatorUids(){return new Set((process.env.IGSEEK_SPACE_MODERATOR_UIDS||"").split(/[\s,]+/).filter(s=>!!s&&s.length<=128));}
function moderatorEmails(){return new Set((process.env.IGSEEK_SPACE_MODERATOR_EMAILS||"").split(/[\s,]+/).map(s=>s.trim().toLowerCase()).filter(s=>s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)));}
function summary(p:SpaceListRecord|SpaceRecord, actor?:Actor):SpaceSummary {
  // Never send the owner UID, account details, publication raw DB row,
  // moderation reports, or any private source object to a client.
  return {
    id:p.id,kind:p.kind,title:p.title,description:p.description,authorName:p.authorName,
    createdAt:p.createdAt,excerpt:p.excerpt,mine:!!actor&&p.ownerId===actor.uid,status:p.status,
  };
}
function publicPost(p:SpaceRecord,actor?:Actor):SpacePost{
  const snapshot=spaceSnapshotSchema.parse(p.snapshot);
  if(snapshot.kind!==p.kind) throw Error("Invalid stored snapshot");
  return {...summary(p,actor),snapshot};
}
function encodeCursor(p:SpaceListRecord):string {
  return Buffer.from(p.createdAt+"|"+p.id,"utf8").toString("base64url");
}
function decodeCursor(value:string):SpaceCursor {
  if(value.length>128||!/^[A-Za-z0-9_-]+$/.test(value)) throw new SpaceInputError("invalid_cursor","Неверный указатель страницы.");
  const buffer=Buffer.from(value,"base64url");
  if(buffer.toString("base64url")!==value) throw new SpaceInputError("invalid_cursor","Неверный указатель страницы.");
  const parts=buffer.toString("utf8").split("|");
  const [createdAt,id]=parts, parsed=spaceIdSchema.safeParse(id);
  if(parts.length!==2||!parsed.success||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(createdAt)||!Number.isFinite(Date.parse(createdAt))||new Date(createdAt).toISOString()!==createdAt)
    throw new SpaceInputError("invalid_cursor","Неверный указатель страницы.");
  return {createdAt,id:parsed.data};
}
async function authenticate(req:Request,verify:Dependencies["verify"]):Promise<Actor|undefined> {
  const value=req.headers.get("Authorization");
  if(!value||value.length>8192) return undefined;
  const match=/^Bearer ([A-Za-z0-9_.-]+)$/i.exec(value);
  if(!match) return undefined;
  try {
    const actor=await bounded(verify(match[1]),AbortSignal.any([req.signal,AbortSignal.timeout(6000)]));
    if(!actor||!actor.uid||actor.uid.length>128||!actor.signInProvider||actor.signInProvider==="anonymous") return undefined;
    return actor;
  } catch{return undefined;}
}
export function createSpaceHandler(deps:Dependencies){
  return async(req:Request):Promise<Response>=>{
    try {
      if(req.method==="OPTIONS") return new Response(null,{status:204,headers:{Allow:"GET, POST, DELETE, OPTIONS","Cache-Control":"no-store"}});
      if(!["GET","POST","DELETE"].includes(req.method)) return failure(405,"method_not_allowed","Метод не поддерживается.");
      const params=new URL(req.url).searchParams;
      const seen=new Set<string>();
      for(const [key] of params) {
        if(!["id","kind","cursor","limit","mine","review","health"].includes(key)||seen.has(key)) return failure(400,"invalid_query","Неверный запрос Space.");
        seen.add(key);
      }
      if(req.method==="GET"&&params.get("health")==="1"&&params.size===1){
        await deps.store.health();return json({ok:true,durable:true});
      }
      const actor=await authenticate(req,deps.verify);
      const moderator=!!actor&&(deps.moderators().has(actor.uid)||(actor.emailVerified===true&&typeof actor.email==="string"&&deps.moderatorEmails?.().has(actor.email.trim().toLowerCase())===true));
      if(req.method==="GET"){
        if(params.has("id")) {
          if(params.size!==1) return failure(400,"invalid_query","Неверный запрос Space.");
          const parsed=spaceIdSchema.safeParse(params.get("id"));
          if(!parsed.success) return notFound();
          const item=await deps.store.get(parsed.data,actor?.uid,moderator);
          if(!item||item.status!=="public"&&item.ownerId!==actor?.uid&&!moderator) return notFound();
          return json({ok:true,post:publicPost(item,actor)});
        }
        if(params.has("health")||params.has("mine")&&params.get("mine")!=="1"||params.has("review")&&params.get("review")!=="1"||params.has("mine")&&params.has("review")) return failure(400,"invalid_query","Неверный запрос Space.");
        const mine=params.get("mine")==="1",review=params.get("review")==="1";
        if((mine||review)&&!actor)return signIn();
        if(review&&!moderator)return forbidden();
        const rawKind=params.get("kind"),rawLimit=params.get("limit"),rawCursor=params.get("cursor");
        if(rawKind!==null&&!SPACE_KINDS.includes(rawKind as SpaceKind))return failure(400,"invalid_kind","Неизвестный тип публикации.");
        const limit=rawLimit===null?12:/^\d{1,2}$/.test(rawLimit)?Number(rawLimit):0;
        if(!limit||limit>SPACE_PAGE_MAX)return failure(400,"invalid_limit","Неверный размер страницы.");
        const cursor=rawCursor===null?undefined:decodeCursor(rawCursor);
        const records=await deps.store.list({kind:rawKind as SpaceKind||undefined,cursor,limit:limit+1,...(mine?{owner:actor!.uid}:{}),...(review?{review:true as const}:{})});
        const eligible=records.filter(r=>mine?r.ownerId===actor!.uid:review?r.status!=="public":r.status==="public");
        const page=eligible.slice(0,limit);
        return json({ok:true,items:page.map(p=>summary(p,actor)),nextCursor:eligible.length>limit?encodeCursor(page[page.length-1]):null,canModerate:moderator});
      }
      if(!actor)return signIn();
      if(req.method==="DELETE"){
        if(params.size!==1||!params.has("id"))return failure(400,"invalid_query","Неверный запрос Space.");
        const parsed=spaceIdSchema.safeParse(params.get("id"));
        if(!parsed.success||!await deps.store.remove(parsed.data,actor.uid))return notFound();
        return json({ok:true});
      }
      if(params.size||!/^application\/json(?:\s*;|$)/i.test(req.headers.get("Content-Type")||""))return failure(400,"invalid_payload","Ожидался JSON-запрос Space.");
      let raw:unknown;
      try{raw=await readJson(req,SPACE_REQUEST_BYTES_MAX,AbortSignal.any([req.signal,AbortSignal.timeout(10000)]));}
      catch(e){return failure(e instanceof Error&&e.message==="Oversize"?413:400,"invalid_payload","Публикация слишком большая или запрос повреждён.");}
      const parsed=spaceMutationSchema.safeParse(raw);
      if(!parsed.success)return failure(400,"invalid_payload","Проверьте содержимое публикации и согласие на публичный доступ.");
      const body=parsed.data;
      if(body.action==="publish"){
        const draft=prepareSpacePublication(body,actor.uid);
        const record=await deps.store.publish(actor.uid,draft);
        if(record.ownerId!==actor.uid) throw Error("Invalid publication owner");
        return json({ok:true,post:publicPost(record,actor)},201);
      }
      if(body.action==="report"){
        if(!await deps.store.report(body.id,actor.uid,body.reason))return notFound();
        return json({ok:true});
      }
      if(body.action==="moderate"){
        if(!moderator)return forbidden();
        if(!await deps.store.moderate(body.id,body.decision))return notFound();
        return json({ok:true});
      }
      return failure(400,"invalid_payload","Неверный запрос.");
    } catch(e) {
      if(e instanceof SpaceInputError)return failure(e.status,e.code,e.message);
      // Fixed diagnostic categories only; no URL, SQL, exception text or user data.
      const safeCodes=new Set(['SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE','CERT_HAS_EXPIRED','ENOTFOUND','ECONNREFUSED','ETIMEDOUT','28P01','42501','42601','3F000','57014','53300','XX000']);
      const code=typeof e==='object'&&e!==null&&'code' in e?String(e.code):'';
      if(process.env.VERCEL_ENV==='preview') console.warn('[space] storage failure',safeCodes.has(code)?code:e instanceof Error&&e.message==='Space durable storage is not configured'?'not_configured':'other');
      // Do not leak credentials, owner IDs, SQL text, or the user's snapshot.
      // No successful publication is fabricated when the database is absent.
      return failure(503,"storage_unavailable","Хранилище Space временно недоступно. Проверьте раздел «Мои публикации» перед повтором.");
    }
  };
}
const handle=createSpaceHandler({store:new PostgresSpaceStore(),verify:verifyFirebaseIdToken,moderators:moderatorUids,moderatorEmails});
export const handleSpaceRequest=(request:Request)=>handle(request);
