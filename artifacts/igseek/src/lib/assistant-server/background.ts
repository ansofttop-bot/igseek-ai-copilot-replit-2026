import { ownerBackgroundMayRun } from "../owner-operations-runtime";
import { tickDurableWatches } from "./dialog-watch";
import * as webpush from "web-push";
import { z } from "zod";
import type { AssistantSettings } from "../assistant-contract";
import { resolveEffectiveUserTier } from "../subscription-server";
import { getAiKeysApiKey } from "../deepseek-models";
import { getPostgresPool } from "../../db/postgres";
import { refreshAccessToken, oauthConfigured } from "./google";
import { briefing } from "./intelligence";
import { AssistantError, decrypt, encrypt, initStore, localClock, locked, read, remove, write } from "./store";

type PushKeys={publicKey:string;privateKey:string};
export const pushConfigured=()=>Boolean(process.env.SESSION_SECRET && /^(mailto:|https:\/\/)/.test(process.env.ASSISTANT_VAPID_SUBJECT||""));
export const backgroundEnabled = () => process.env.ASSISTANT_BACKGROUND_ENABLED === "true" &&
  (process.env.VERCEL !== "1" || Boolean(process.env.CRON_SECRET));
async function keys():Promise<PushKeys> {
  if(!pushConfigured()) throw new AssistantError(503,"Задайте ASSISTANT_VAPID_SUBJECT (контакт администратора) для Web Push.");
  const stored=await read<{value:string}>("system","vapid");
  if (stored) return decrypt<PushKeys>("system",stored.value);
  return locked("system","vapid",async()=>{
    const existing=await read<{value:string}>("system","vapid");
    if(existing) return decrypt<PushKeys>("system",existing.value);
    const value=webpush.generateVAPIDKeys();
    await write("system","vapid","system",{value:encrypt("system",value)});
    return value;
  });
}
export async function pushKey() { return {publicKey:(await keys()).publicKey,workerPath:process.env.ASSISTANT_SERVICE_WORKER_PATH||"/sw.js"}; }
const SubscriptionSchema=z.object({endpoint:z.string().url().max(2048),keys:z.object({p256dh:z.string().min(40).max(256),auth:z.string().min(10).max(256)})});
type DeviceSubscription = z.infer<typeof SubscriptionSchema>;

async function subscriptions(owner: string): Promise<DeviceSubscription[]> {
  const record = await read<{ value: string }>(owner, "push");
  if (!record) return [];
  // Legacy records contain one encrypted subscription.
  const stored = decrypt<DeviceSubscription | DeviceSubscription[]>(owner, record.value);
  return Array.isArray(stored) ? stored : [stored];
}

async function storeDevices(owner: string, devices: DeviceSubscription[]) {
  if (!devices.length) return remove(owner, "push");
  await write(owner, "push", "credential", { value: encrypt(owner, devices) });
}

export async function savePush(owner: string, subscription: unknown) {
  const sub = SubscriptionSchema.parse(subscription);
  const url = new URL(sub.endpoint);
  const vendors = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"];
  if (url.protocol !== "https:" || url.port || url.username || url.password || !vendors.includes(url.hostname)) {
    throw new AssistantError(400, "Этот адрес push-сервиса не поддерживается.");
  }
  await locked(owner, "push", async () => {
    const devices = await subscriptions(owner);
    // Refresh the keys for this endpoint without replacing the user's phone.
    const others = devices.filter(device => device.endpoint !== sub.endpoint);
    await storeDevices(owner, [sub, ...others].slice(0, 10));
  });
}

export async function deliverToDevices(owner: string, send: (device: DeviceSubscription) => Promise<unknown>) {
  const devices = await subscriptions(owner);
  if (!devices.length) throw new AssistantError(503, "Подключите уведомления на устройстве.");
  const results = await Promise.allSettled(devices.map(device => send(device)));
  const expired = devices.filter((_, index) => {
    const result = results[index];
    return result.status === "rejected" && [404, 410].includes(result.reason?.statusCode);
  });
  if (expired.length) {
    await locked(owner, "push", async () => {
      // A subscription can be refreshed or disconnected while the network requests run.
      const current = await subscriptions(owner);
      await storeDevices(owner, current.filter(device => !expired.some(old =>
        old.endpoint === device.endpoint && old.keys.auth === device.keys.auth && old.keys.p256dh === device.keys.p256dh)));
    });
  }
  if (!results.some(result => result.status === "fulfilled")) {
    throw new AssistantError(502, "Не удалось доставить Web Push. Переподключите уведомления.");
  }
}

async function sendPush(owner: string) {
  const vapid = await keys();
  const payload = JSON.stringify({
    title: "Утренний брифинг IGseek",
    body: "План дня готов. Откройте помощника, чтобы посмотреть приоритеты.",
    url: process.env.ASSISTANT_APP_PATH || "/app?assistant=1",
  });
  await deliverToDevices(owner, device => webpush.sendNotification(device, payload, {
    TTL: 3600, vapidDetails: { subject: process.env.ASSISTANT_VAPID_SUBJECT!, ...vapid }, timeout: 15000,
  }));
}
export async function backgroundTick() {
  if(!await ownerBackgroundMayRun())return;
  if(backgroundEnabled())await tickDurableWatches().catch(()=>{}); // never block independent briefings
  if(!backgroundEnabled() || !oauthConfigured() || !pushConfigured() || !getAiKeysApiKey()) return;
  await initStore();
  const schedules=(await getPostgresPool().query("SELECT owner_id,data FROM igseek_assistant_records WHERE kind='schedule' AND data->>'enabled'='true' ORDER BY owner_id")).rows;
  for(const row of schedules) {
    const owner=String(row.owner_id), settings=row.data as AssistantSettings & {proofEncrypted?:string};
    try {
      await locked(owner,"delivery",async()=>{
        // Settings may have been disabled while waiting for the lock.
        const current=await read<typeof settings>(owner,"settings");
        if(!current?.enabled) return;
        const clock=localClock(current.timezone);
        if(clock.time<current.time) return;
        const delivery=await read<{date?:string;lastDelivery?:string|null;attemptedAt?:string;attempts?:number;error?:string|null;phase?:string}>(owner,"delivery");
        const attempts=delivery?.date===clock.date?(delivery.attempts||1):0;
        if(delivery?.date===clock.date && (delivery.lastDelivery || delivery.phase==="sending" || !delivery.error || attempts>=3 || Date.now()-Date.parse(delivery.attemptedAt||"")<15*60000)) return;
        const proof=current.proofEncrypted?decrypt<string>(owner,current.proofEncrypted):undefined;
        const pro=await resolveEffectiveUserTier({id:owner,isJwt:true,client:null,token:""},proof);
        if(!pro.isPro) return;
        await write(owner,"delivery","delivery",{date:clock.date,lastDelivery:null,error:null,attemptedAt:new Date().toISOString(),attempts:attempts+1});
        let sending=false;
        try {
          const token=await refreshAccessToken(owner);
          await briefing(owner,token,current);
          await write(owner,"delivery","delivery",{date:clock.date,lastDelivery:null,error:null,phase:"sending",attemptedAt:new Date().toISOString(),attempts:attempts+1});
          sending=true;
          await sendPush(owner);
          await write(owner,"delivery","delivery",{date:clock.date,lastDelivery:new Date().toISOString(),error:null});
        } catch(err) {
          await write(owner,"delivery","delivery",{date:clock.date,lastDelivery:null,error:err instanceof AssistantError?err.message:"Брифинг не доставлен. Проверьте настройки.",phase:sending?"sending":"retryable",attemptedAt:new Date().toISOString(),attempts:attempts+1});
        }
      });
    } catch(err) {
      if(!(err instanceof AssistantError && err.status===409)) throw err;
    }
  }
}
let timer:ReturnType<typeof setInterval>|undefined;
export function startAssistantScheduler(onError:(err:unknown)=>void) {
  if(timer || !backgroundEnabled()) return;
  let busy=false;
  const run=async()=>{if(busy)return;busy=true;try{await backgroundTick();}catch(err){onError(err);}finally{busy=false;}};
  timer=setInterval(()=>void run(),60000); timer.unref(); void run();
}
