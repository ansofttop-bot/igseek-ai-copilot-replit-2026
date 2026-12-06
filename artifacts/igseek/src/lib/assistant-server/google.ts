import { createHash, randomBytes } from "node:crypto";
import { verifyFirebaseIdToken } from "../auth-server";
import { AssistantError, decrypt, encrypt, initStore, read, remove, write } from "./store";
import { getPostgresPool } from "../../db/postgres";

type Credentials = { access_token: string; refresh_token: string; expires_at: number };
const scopes = ["openid","email","https://www.googleapis.com/auth/gmail.modify","https://www.googleapis.com/auth/gmail.send","https://www.googleapis.com/auth/calendar.events","https://www.googleapis.com/auth/tasks"];
export const oauthConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.ASSISTANT_GOOGLE_REDIRECT_URI && process.env.SESSION_SECRET);
export async function googleFetch(token:string,path:string,init:RequestInit={}) {
  // Paths are constructed by server operations, never by an AI response.
  if (!/^\/(calendar\/v3|tasks\/v1|gmail\/v1|oauth2\/v2\/userinfo)(\/|\?|$)/.test(path)) throw new AssistantError(400,"Недопустимая операция Google.");
  let res: Response;
  try { res = await fetch(`https://www.googleapis.com${path}`,{...init,headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json",...init.headers},signal:AbortSignal.timeout(25000)}); }
  catch { throw new AssistantError(502,"Google не ответил. Результат изменения нужно проверить перед повтором."); }
  if (res.status===401) throw new AssistantError(401,"Сессия Google истекла. Подключите Google повторно.");
  if (res.status===403) throw new AssistantError(403,"Google отклонил доступ. Проверьте разрешения Gmail, Calendar и Tasks.");
  if (!res.ok) throw new AssistantError(res.status===429?429:502,`Google вернул ошибку ${res.status}. Проверьте исходный объект.`);
  return res.status===204 ? {} : res.json();
}
export async function assertGoogleIdentity(token:string,email:string) {
  const info = await googleFetch(token,"/oauth2/v2/userinfo");
  if (!info.verified_email || String(info.email).toLowerCase()!==email.toLowerCase()) throw new AssistantError(403,"Подключите тот же Google-аккаунт, что используется для входа в IGseek.");
}
export async function accessToken(owner:string,online?:string) {
  if (online) return online;
  return refreshAccessToken(owner);
}
export async function refreshAccessToken(owner:string) {
  const encrypted = await read<{value:string}>(owner,"google");
  if (!encrypted) throw new AssistantError(401,"Подключите Google для доступа к почте, календарю и задачам.");
  const creds=decrypt<Credentials>(owner,encrypted.value);
  if (creds.expires_at>Date.now()+60000) return creds.access_token;
  const res=await fetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({client_id:process.env.GOOGLE_CLIENT_ID!,client_secret:process.env.GOOGLE_CLIENT_SECRET!,grant_type:"refresh_token",refresh_token:creds.refresh_token}),signal:AbortSignal.timeout(15000)});
  if (!res.ok) {
    if (res.status===400 || res.status===401) await remove(owner,"google");
    throw new AssistantError(401,"Фоновый доступ Google истёк. Подключите Google повторно.");
  }
  const result=await res.json();
  creds.access_token=result.access_token; creds.expires_at=Date.now()+Number(result.expires_in||3600)*1000;
  await write(owner,"google","credential",{value:encrypt(owner,creds)});
  return creds.access_token;
}
export async function beginGoogle(owner:string,firebaseToken:string) {
  if (!oauthConfigured()) throw new AssistantError(503,"Для фонового доступа настройте Google OAuth: Client ID, Client Secret и адрес возврата.");
  const user=await verifyFirebaseIdToken(firebaseToken);
  if (!user?.emailVerified || !user.email) throw new AssistantError(403,"Подтвердите email аккаунта IGseek перед подключением Google.");
  const redirect=process.env.ASSISTANT_GOOGLE_REDIRECT_URI!;
  if (!redirect.startsWith("https://")) throw new AssistantError(503,"Адрес возврата Google должен использовать HTTPS.");
  const state=randomBytes(32).toString("base64url"),verifier=randomBytes(32).toString("base64url");
  const stateHash=createHash("sha256").update(state).digest("hex");
  await write("oauth",stateHash,"oauth",{owner,email:user.email,verifier,expires:Date.now()+600000});
  const url=new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search=new URLSearchParams({client_id:process.env.GOOGLE_CLIENT_ID!,redirect_uri:redirect,response_type:"code",scope:scopes.join(" "),access_type:"offline",prompt:"consent",state,code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256"}).toString();
  return {url:url.toString()};
}
export async function finishGoogle(url:URL) {
  const hash=createHash("sha256").update(url.searchParams.get("state")||"").digest("hex");
  await initStore();
  const deleted=await getPostgresPool().query("DELETE FROM igseek_assistant_records WHERE owner_id='oauth' AND id=$1 RETURNING data",[hash]);
  const state=deleted.rows[0]?.data;
  if (!state || state.expires<Date.now()) throw new AssistantError(400,"Ссылка подключения истекла. Начните заново.");
  if (url.searchParams.has("error") || !url.searchParams.has("code")) throw new AssistantError(400,"Подключение Google отменено.");
  const res=await fetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({client_id:process.env.GOOGLE_CLIENT_ID!,client_secret:process.env.GOOGLE_CLIENT_SECRET!,redirect_uri:process.env.ASSISTANT_GOOGLE_REDIRECT_URI!,code:url.searchParams.get("code")!,code_verifier:state.verifier,grant_type:"authorization_code"}),signal:AbortSignal.timeout(15000)});
  if (!res.ok) throw new AssistantError(400,"Google не подтвердил подключение. Попробуйте заново.");
  const result=await res.json();
  await assertGoogleIdentity(result.access_token,state.email);
  if (!result.refresh_token || !scopes.filter(s=>s.startsWith("https:")).every(s=>String(result.scope).split(" ").includes(s))) throw new AssistantError(403,"Предоставьте все разрешения Google и доступ в фоновом режиме.");
  await write(state.owner,"google","credential",{value:encrypt(state.owner,{access_token:result.access_token,refresh_token:result.refresh_token,expires_at:Date.now()+Number(result.expires_in||3600)*1000})});
}
export async function disconnectGoogle(owner:string) {
  const record=await read<{value:string}>(owner,"google");
  await remove(owner,"google");
  await remove(owner,"push");
  if (record) {
    const creds=decrypt<Credentials>(owner,record.value);
    await fetch("https://oauth2.googleapis.com/revoke",{method:"POST",body:new URLSearchParams({token:creds.refresh_token}),signal:AbortSignal.timeout(10000)}).catch(()=>undefined);
  }
}
