import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { getPostgresPool } from "../../db/postgres";
import { AsyncLocalStorage } from "node:async_hooks";
import type { PoolClient } from "pg";
const lockedClient=new AsyncLocalStorage<PoolClient>();
export const getAssistantDb=()=>lockedClient.getStore()||getPostgresPool();
const db=getAssistantDb;
import type { AssistantSettings } from "../assistant-contract";

export class AssistantError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
let ready: Promise<unknown> | undefined;
export async function initStore() {
  ready ??= getPostgresPool().query(`
    CREATE TABLE IF NOT EXISTS igseek_assistant_records (
      owner_id text NOT NULL, id text NOT NULL, kind text NOT NULL,
      data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(owner_id,id)
    );
    CREATE INDEX IF NOT EXISTS igseek_assistant_kind ON igseek_assistant_records(kind);
  `).catch(e => { ready = undefined; throw e; });
  await ready;
}
export async function read<T>(owner: string, id: string): Promise<T | null> {
  await initStore();
  const r = await db().query("SELECT data FROM igseek_assistant_records WHERE owner_id=$1 AND id=$2", [owner,id]);
  return r.rows[0]?.data ?? null;
}
export async function write(owner: string, id: string, kind: string, data: unknown) {
  await initStore();
  await db().query("INSERT INTO igseek_assistant_records(owner_id,id,kind,data) VALUES($1,$2,$3,$4) ON CONFLICT(owner_id,id) DO UPDATE SET kind=$3,data=$4,updated_at=now()", [owner,id,kind,JSON.stringify(data)]);
}
export async function remove(owner: string, id: string) {
  await initStore();
  await db().query("DELETE FROM igseek_assistant_records WHERE owner_id=$1 AND id=$2", [owner,id]);
}
export async function list<T>(owner: string, kind: string): Promise<T[]> {
  await initStore();
  return (await db().query("SELECT data FROM igseek_assistant_records WHERE owner_id=$1 AND kind=$2 ORDER BY updated_at DESC LIMIT 20", [owner,kind])).rows.map(r=>r.data);
}
export async function locked<T>(owner: string, key: string, fn:()=>Promise<T>): Promise<T> {
  await initStore();
  const inherited=lockedClient.getStore();
  const client = inherited||await getPostgresPool().connect();
  const lock = `${owner}:${key}`;
  try {
    const result = await client.query("SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS acquired", [lock]);
    if (!result.rows[0].acquired) throw new AssistantError(409,"Действие уже выполняется. Обновите статус.");
    try { return await lockedClient.run(client,fn); } finally { await client.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [lock]); }
  } finally { if(!inherited)client.release(); }
}
function encryptionKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new AssistantError(503,"Не настроено безопасное хранение Google-доступа.");
  return createHash("sha256").update(`igseek-assistant-v1:${secret}`).digest();
}
export function encrypt(owner: string, value: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm",encryptionKey(),iv);
  cipher.setAAD(Buffer.from(owner));
  const body = Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
  return [iv,cipher.getAuthTag(),body].map(b=>b.toString("base64url")).join(".");
}
export function decrypt<T>(owner: string, value: string): T {
  const [iv,tag,body] = value.split(".").map(v=>Buffer.from(v,"base64url"));
  const cipher = createDecipheriv("aes-256-gcm",encryptionKey(),iv);
  cipher.setAAD(Buffer.from(owner)); cipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([cipher.update(body),cipher.final()]).toString("utf8"));
}
export const defaultSettings = (): AssistantSettings => ({enabled:false,time:"08:30",timezone:"Europe/Moscow",style:"Кратко, вежливо и по делу. Не обещать ничего от моего имени."});
export function localClock(timezone: string, date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(date);
  const get=(name:string)=>parts.find(p=>p.type===name)!.value;
  return { date:`${get("year")}-${get("month")}-${get("day")}`, time:`${get("hour")}:${get("minute")}` };
}
