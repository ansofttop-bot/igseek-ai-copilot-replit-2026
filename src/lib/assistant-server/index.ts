import { z } from "zod";
import { getUserFromToken } from "../memory-server";
import { verifyFirebaseIdToken } from "../auth-server";
import { resolveEffectiveUserTier } from "../subscription-server";
import { getAiKeysApiKey } from "../deepseek-models";
import type { AssistantPlan, AssistantSettings, AssistantSource, AssistantStatus, Briefing } from "../assistant-contract";
import { AssistantError, defaultSettings, encrypt, initStore, list, localClock, read, write } from "./store";
import { accessToken, assertGoogleIdentity, beginGoogle, disconnectGoogle, finishGoogle, oauthConfigured } from "./google";
import { briefing, buildPlan, draft, inbox } from "./intelligence";
import { executePlan, savePlan } from "./execution";
import { backgroundEnabled, pushConfigured, pushKey, savePush } from "./background";

const Input=z.object({action:z.enum(["status","briefing","inbox","draft","plan","savePlan","execute","settings","connect","disconnect","push"]),data:z.record(z.string(),z.unknown()).default({})});
const Settings=z.object({
  enabled:z.boolean(),time:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timezone:z.string().max(80).refine(v=>{try{localClock(v);return true;}catch{return false;}},"Неизвестный часовой пояс"),
  style:z.string().max(2000),
});
const limit=new Map<string,{count:number;reset:number}>();
function rateLimit(owner:string) {
  const now=Date.now();
  if(limit.size>10000) for(const [key,value] of limit) if(value.reset<now) limit.delete(key);
  let state=limit.get(owner);
  if(!state || state.reset<now) {state={count:0,reset:now+60000};limit.set(owner,state);}
  if(++state.count>40) throw new AssistantError(429,"Слишком много запросов. Подождите минуту.");
}
const json=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export async function handleAssistantRequest(request:Request):Promise<Response> {
  try {
    const url=new URL(request.url);
    if (url.pathname.endsWith("/oauth/callback")) {
      if(request.method!=="GET") return json(405,{error:"Method not allowed"});
      await finishGoogle(url);
      return new Response('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Google подключён</title><body><h1>Google подключён</h1><p>Закройте эту вкладку и вернитесь в помощник IGseek.</p></body></html>',{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'","referrer-policy":"no-referrer"}});
    }
    if(request.method!=="POST") return json(405,{error:"Method not allowed"});
    const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
    const user=await getUserFromToken(token);
    if(!user?.isJwt) throw new AssistantError(401,"Войдите в аккаунт IGseek.");
    rateLimit(user.id);
    const input=Input.parse(await request.json()), data=input.data, owner=user.id;
    await initStore();
    const tier=await resolveEffectiveUserTier(user,request.headers.get("x-igseek-sub-proof"));
    const storedSettings=await read<AssistantSettings & {proofEncrypted?:string}>(owner,"settings");
    const settings:AssistantSettings=storedSettings?Settings.parse(storedSettings):defaultSettings();
    const online=request.headers.get("x-google-access-token")||undefined;
    async function status():Promise<AssistantStatus> {
      const offline=Boolean(await read(owner,"google")), subscribed=Boolean(await read(owner,"push"));
      const hasAiKey=Boolean(getAiKeysApiKey()||process.env.APIMIRA_API_KEY);
      const reason=!tier.isPro?"Для помощника нужна подписка Pro.":!hasAiKey?"Не добавлен API-ключ ИИ (AIKEYS_API_KEY / KEYVAULT24_API_KEY).":!oauthConfigured()?"Не настроен серверный Google OAuth для фонового доступа.":!offline?"Подключите Google с фоновым доступом.":!pushConfigured()?"Не настроен контакт Web Push.":!subscribed?"Разрешите и подключите уведомления на устройстве.":!backgroundEnabled()?"Серверная доставка не включена администратором.":"Серверная доставка настроена; браузер и ОС управляют показом уведомлений.";
      const delivery=await read<{lastDelivery:string|null;error:string|null}>(owner,"delivery");
      return {isPro:tier.isPro,aiConfigured:hasAiKey,googleConnected:Boolean(online||offline),offlineConnected:offline,oauthConfigured:oauthConfigured(),pushConfigured:pushConfigured(),pushSubscribed:subscribed,backgroundReady:tier.isPro&&hasAiKey&&oauthConfigured()&&offline&&pushConfigured()&&subscribed&&backgroundEnabled(),backgroundReason:reason,settings,latestBriefing:await read<Briefing>(owner,"briefing"),plans:await list<AssistantPlan>(owner,"plan"),lastDelivery:delivery?.lastDelivery||null,deliveryError:delivery?.error||null};
    }
    if(input.action==="status") return json(200,{ok:true,data:await status()});
    if(input.action==="disconnect") {
      await disconnectGoogle(owner);
      await write(owner,"settings","schedule",{...settings,enabled:false});
      return json(200,{ok:true,data:{...await status(),googleConnected:false,offlineConnected:false,backgroundReady:false,settings:{...settings,enabled:false}}});
    }
    if(!tier.isPro) throw new AssistantError(403,"Эта функция доступна в IGseek Pro. Синхронизируйте подписку в профиле.");
    let result:unknown;
    const text=(key:string,max=10000)=>z.string().min(1).max(max).parse(data[key]);
    async function googleToken() {
      if(online) {
        const identity=await verifyFirebaseIdToken(token);
        if(!identity?.email || !identity.emailVerified) throw new AssistantError(403,"Подтвердите email аккаунта.");
        await assertGoogleIdentity(online,identity.email);
      }
      return accessToken(owner,online);
    }
    switch(input.action) {
      case "settings": {
        const next=Settings.parse(data);
        // Enabling delivery is explicit. Keep the submitted preference while exposing missing prerequisites.
        const proof=request.headers.get("x-igseek-sub-proof");
        await write(owner,"settings","schedule",{...next,proofEncrypted:proof?encrypt(owner,proof):storedSettings?.proofEncrypted});
        result={...await status(),settings:next}; break;
      }
      case "connect": result=await beginGoogle(owner,token); break;
      case "push":
        if(data.operation==="key") result=await pushKey();
        else if(data.operation==="subscribe") {await savePush(owner,data.subscription);result={subscribed:true};}
        else throw new AssistantError(400,"Неизвестная операция уведомлений.");
        break;
      case "briefing": result=await briefing(owner,await googleToken(),settings); break;
      case "inbox": result=await inbox(owner,await googleToken(),settings.timezone); break;
      case "draft": result=await draft(owner,text("sourceId",600),z.string().max(2000).parse(data.style??settings.style)); break;
      case "plan": {
        const timezone=z.string().max(80).parse(data.timezone??settings.timezone); localClock(timezone);
        result=await buildPlan(owner,typeof data.prompt==="string"?data.prompt.slice(0,10000):"",timezone,typeof data.sourceId==="string"?data.sourceId:undefined,typeof data.kind==="string"?data.kind:undefined,typeof data.start==="string"?data.start:undefined,typeof data.end==="string"?data.end:undefined);
        break;
      }
      case "savePlan": result=await savePlan(owner,text("planId",80),text("title",300),data.steps); break;
      case "execute":
        if(data.confirmed!==true) throw new AssistantError(409,"Сначала подтвердите выполнение плана.");
        result=await executePlan(owner,await googleToken(),text("planId",80)); break;
    }
    return json(200,{ok:true,data:result});
  } catch(err) {
    if(err instanceof AssistantError) return json(err.status,{error:err.message});
    if(err instanceof z.ZodError || err instanceof SyntaxError) return json(400,{error:"Проверьте поля запроса, даты и часовой пояс."});
    return json(503,{error:"Помощник временно недоступен. Никакое действие не следует считать выполненным без результата шага."});
  }
}
