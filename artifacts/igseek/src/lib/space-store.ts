import * as market from "./space-market-store";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import type { SpaceKind, SpaceModerationDecision, SpaceReportReason, SpaceSnapshot, SpaceStatus, SpaceOfferView, SpaceSimilarityView, SpaceCopySummary, SpaceCopy } from "./space-contract";
import type { PreparedSpacePublication } from "./space-validation";
import { SpaceInputError } from "./space-validation";

export type SpaceCursor={createdAt:string; id:string};
export type SpaceRecord=PreparedSpacePublication & {openCase?:boolean;id:string; ownerId:string; createdAt:string; kind:SpaceKind;offer?:SpaceOfferView};
export type SpaceListRecord=Omit<SpaceRecord,"snapshot"> & {kind:SpaceKind};
export type SpaceListOptions={kind?:SpaceKind; cursor?:SpaceCursor; limit:number; owner?:string; review?:true};
export interface SpaceStore {
  readonly requiresOffer?:boolean;
  matchBudget?(actor:string):Promise<void>;
  health():Promise<void>;
  list(options:SpaceListOptions):Promise<SpaceListRecord[]>;
  get(id:string, actor?:string, moderator?:boolean):Promise<SpaceRecord|null>;
  publish(owner:string, draft:PreparedSpacePublication, matches?:SpaceSimilarityView[]):Promise<SpaceRecord>;
  remove(id:string, owner:string):Promise<boolean>;
  report(id:string, owner:string, reason:SpaceReportReason,evidence?:string):Promise<boolean>;
  priorClaim?(owner:string,id:string,requestId:string,quantity:number):Promise<SpaceCopySummary|null>;
  acquire?(owner:string,id:string,requestId:string,quantity:number):Promise<SpaceCopySummary>;
  library?(owner:string):Promise<SpaceCopySummary[]>;
  copy?(owner:string,id:string):Promise<SpaceCopy|null>;
  editCopy?(owner:string,id:string,note:{title:string,snapshot:SpaceSnapshot}):Promise<void>;
  candidates?(owner:string,kind:SpaceKind,offset?:number):ReturnType<typeof market.ownCandidates>;
  cases?(id:string):Promise<Array<{reason:string;evidence:string;createdAt:string}>>;
  moderate(id:string, decision:SpaceModerationDecision):Promise<boolean>;
}
// Public Supabase Root 2021 CA, obtained via the provider's HTTPS certificate
// download. SHA256: 807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA.
// Scoped to Supabase PostgreSQL only; normal hostname verification remains on.
const SUPABASE_ROOT_CA=`-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----`;
const SCHEMA="igseek_space";
let spacePool:Pool|undefined;
export function getSpacePool():Pool {
  if(spacePool) return spacePool;
  const direct=(process.env.SPACE_POSTGRES_URL||process.env.SPACE_POSTGRES_PRISMA_URL||
    process.env.SPACE_DATABASE_URL||process.env.SPACE_POSTGRES_URL_NON_POOLING||
    process.env.SPACE_SUPABASE_DB_URL||process.env.SPACE_SUPABASE_POSTGRES_URL||"").trim();
  if(direct) {
    // Dedicated Space resource: never rewire the private account/chat database.
    const host=new URL(direct).hostname;
    const supabase=/\.supabase\.(?:co|com)$/i.test(host);
    const hosted=supabase||/\.neon\.tech$/i.test(host);
    const normalized=hosted ? direct.replace(/([?&])sslmode=[^&]+(&|$)/ig,(_m,p1,p2)=>p2==="&"?p1:"") : direct;
    spacePool=new Pool({connectionString:normalized,max:4,connectionTimeoutMillis:8000,idleTimeoutMillis:20_000,
      ...(hosted||process.env.SPACE_POSTGRES_SSL==="require" ? {ssl:{rejectUnauthorized:true,...(supabase?{ca:SUPABASE_ROOT_CA}:{})}} : {})});
    spacePool.on("error",()=>{}); // never log private connection strings
    return spacePool;
  }
  // Public Supabase anon credentials (or even a service role by itself) cannot
  // create a safe private schema. A real direct SQL connection is mandatory.
  throw new Error("Space durable storage is not configured");
}
const COLUMNS="id::text, owner_id, kind, title, description, author_name, excerpt, status, created_at";
type Row={open_case?:boolean;market?:Parameters<typeof market.offerView>[0];source_left?:number;id:string;owner_id:string;kind:SpaceKind;title:string;description:string;author_name:string;excerpt:string;status:SpaceStatus;created_at:Date|string;snapshot:SpaceSnapshot};
function fromRow(row:Row):SpaceRecord {
  return {...summaryRow(row),snapshot:row.snapshot};
}
function summaryRow(row:Row):SpaceListRecord {
  return {...(row.open_case?{openCase:true}:{}),...(row.market?{offer:market.offerView(row.market,row.source_left)}:{}),id:row.id,ownerId:row.owner_id,kind:row.kind,title:row.title,description:row.description,
    authorName:row.author_name,excerpt:row.excerpt,status:row.status,createdAt:new Date(row.created_at).toISOString()};
}

async function transaction<T>(pool:Pool, fn:(client:PoolClient)=>Promise<T>):Promise<T> {
  const c=await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL statement_timeout = '8000ms'; SET LOCAL lock_timeout = '5000ms'; SET LOCAL search_path=pg_catalog,pg_temp;");
    const result=await fn(c);
    await c.query("COMMIT");
    return result;
  } catch(e) { try{await c.query("ROLLBACK");}catch{} throw e; } finally { c.release(); }
}
async function initialize(pool:Pool):Promise<void> {
  await transaction(pool,async c=>{
    await c.query("SELECT pg_advisory_xact_lock(733821420,1)");
    const user=(await c.query<{role:string}>("SELECT current_user AS role")).rows[0]?.role;
    if(!user||["anon","authenticated","service_role"].includes(user)) throw new Error("Invalid Space database role");
    // Tightly scoped, idempotent migration: no other product data or roles are
    // changed. Only the server DB role may own/read/write these tables.
    await c.query("CREATE SCHEMA IF NOT EXISTS igseek_space");
    const owner=await c.query("SELECT 1 FROM pg_namespace n WHERE n.nspname=$1 AND n.nspowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)",[SCHEMA]);
    if(owner.rowCount!==1) throw Error("Unexpected Space schema ownership");
    await c.query(`
      CREATE TABLE IF NOT EXISTS igseek_space.posts (
        id uuid PRIMARY KEY,
        owner_id text NOT NULL CHECK (char_length(owner_id) BETWEEN 1 AND 128),
        kind text NOT NULL CHECK (kind IN ('chat','app','image')),
        title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
        description text NOT NULL CHECK (char_length(description) <=500),
        author_name text NOT NULL CHECK (char_length(author_name) BETWEEN 1 AND 48),
        excerpt text NOT NULL CHECK (char_length(excerpt)<=180),
        snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object' AND snapshot->>'kind'=kind),
        status text NOT NULL CHECK (status IN ('public','pending','quarantined')),
        size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 1500000),
        created_at timestamptz NOT NULL DEFAULT date_trunc('milliseconds',clock_timestamp())
      );
      CREATE TABLE IF NOT EXISTS igseek_space.reports (
        post_id uuid NOT NULL REFERENCES igseek_space.posts(id) ON DELETE CASCADE,
        reporter_id text NOT NULL CHECK (char_length(reporter_id) BETWEEN 1 AND 128),
        reason text NOT NULL CHECK (reason IN ('privacy','harm','spam','other')),
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(post_id,reporter_id)
      );
      CREATE TABLE IF NOT EXISTS igseek_space.limits (
        scope text PRIMARY KEY, expires_at timestamptz NOT NULL,
        hits integer NOT NULL CHECK (hits>0)
      );
      CREATE INDEX IF NOT EXISTS space_public_time_idx ON igseek_space.posts(created_at DESC,id DESC) WHERE status='public';
      CREATE INDEX IF NOT EXISTS space_public_kind_idx ON igseek_space.posts(kind,created_at DESC,id DESC) WHERE status='public';
      CREATE INDEX IF NOT EXISTS space_owner_idx ON igseek_space.posts(owner_id,created_at DESC,id DESC);
      CREATE INDEX IF NOT EXISTS space_review_idx ON igseek_space.posts(created_at DESC,id DESC) WHERE status<>'public';
      CREATE INDEX IF NOT EXISTS space_limits_expiry_idx ON igseek_space.limits(expires_at);
    `);
    await c.query(market.marketMigration);
    const tables=["posts","reports","limits",...market.marketTables];
    const qualified=tables.map(t=>"igseek_space."+t);
    const owned=await c.query("SELECT relname FROM pg_class WHERE relnamespace=(SELECT oid FROM pg_namespace WHERE nspname=$1) AND relkind='r' AND relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) AND relname=ANY($2::text[])",[SCHEMA,tables]);
    if(owned.rowCount!==tables.length) throw Error("Unexpected Space table ownership");
    await c.query(`
      ${market.marketTables.map(t=>'ALTER TABLE igseek_space.'+t+' ENABLE ROW LEVEL SECURITY;').join(' ')}
      ALTER TABLE igseek_space.posts ENABLE ROW LEVEL SECURITY;
      ALTER TABLE igseek_space.reports ENABLE ROW LEVEL SECURITY;
      ALTER TABLE igseek_space.limits ENABLE ROW LEVEL SECURITY;
      REVOKE ALL ON SCHEMA igseek_space FROM PUBLIC;
      REVOKE ALL ON ${qualified.join(",")} FROM PUBLIC;
    `);
    const policies=await c.query("SELECT 1 FROM pg_policies WHERE schemaname=$1 AND tablename=ANY($2::text[]) LIMIT 1",[SCHEMA,tables]);
    if(policies.rowCount) throw Error("Unexpected Space schema row policies");
    for(const role of ["anon","authenticated","service_role"]) {
      // Only fixed role names; never interpolate caller input.
      if((await c.query("SELECT 1 FROM pg_roles WHERE rolname=$1",[role])).rowCount) {
        await c.query(`REVOKE ALL ON SCHEMA igseek_space FROM ${role}; REVOKE ALL ON ${qualified.join(",")} FROM ${role};`);
        const {rows}=await c.query("SELECT has_schema_privilege($1::name,$2::text,'USAGE') OR EXISTS(SELECT 1 FROM unnest($3::text[]) AS t(name) WHERE has_table_privilege($1::name,t.name,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) AS exposed",[role,SCHEMA,qualified]);
        if(rows[0]?.exposed) throw Error("Space private schema role grants remain exposed");
      }
    }
  });
}

async function consume(c:PoolClient, scope:string, ceiling:number):Promise<void> {
  const result=await c.query(`
    INSERT INTO igseek_space.limits AS l(scope,expires_at,hits) VALUES($1,now()+interval '1 day',1)
    ON CONFLICT(scope) DO UPDATE SET hits=CASE WHEN l.expires_at<=now() THEN 1 ELSE l.hits+1 END,
      expires_at=CASE WHEN l.expires_at<=now() THEN excluded.expires_at ELSE l.expires_at END
    WHERE l.expires_at<=now() OR l.hits<$2 RETURNING hits`,[scope,ceiling]);
  if(!result.rowCount) throw new SpaceInputError("rate_limit","Сегодня достигнут лимит действий. Попробуйте позже.",429);
  await c.query("DELETE FROM igseek_space.limits WHERE scope IN (SELECT scope FROM igseek_space.limits WHERE expires_at<now() LIMIT 30)");
}

export class PostgresSpaceStore implements SpaceStore {
  readonly requiresOffer=true;
  private ready?:Promise<void>;
  constructor(private readonly poolProvider:()=>Pool=getSpacePool){}
  private async pool():Promise<Pool>{
    const pool=this.poolProvider();
    if(!this.ready) {
      this.ready=initialize(pool).catch(e=>{this.ready=undefined;throw e;});
    }
    await this.ready;
    return pool;
  }
  async health(){const p=await this.pool(); await transaction(p,async c=>{await c.query("SELECT 1 FROM igseek_space.posts LIMIT 1");});}
  async matchBudget(owner:string){return transaction(await this.pool(),async c=>{await consume(c,"similar:user:"+owner,100);await consume(c,"similar:all",3000);});}
  async priorClaim(owner:string,id:string,requestId:string,quantity:number){return transaction(await this.pool(),c=>market.priorClaim(c,owner,id,requestId,quantity));}
  async acquire(owner:string,id:string,requestId:string,quantity:number){return transaction(await this.pool(),c=>market.claim(c,owner,id,requestId,quantity,consume));}
  async library(owner:string){return transaction(await this.pool(),c=>market.getLibrary(c,owner));}
  async copy(owner:string,id:string){return transaction(await this.pool(),c=>market.getCopy(c,owner,id));}
  async editCopy(owner:string,id:string,note:{title:string;snapshot:SpaceSnapshot}){return transaction(await this.pool(),c=>market.editCopy(c,owner,id,note));}
  async candidates(owner:string,kind:SpaceKind,offset=0){return transaction(await this.pool(),c=>market.ownCandidates(c,owner,kind,offset));}
  async cases(id:string){return transaction(await this.pool(),async c=>(await c.query("SELECT reason,evidence,created_at FROM igseek_space.cases WHERE post_id=$1 AND NOT resolved ORDER BY created_at DESC LIMIT 50",[id])).rows.map(r=>({reason:r.reason,evidence:r.evidence,createdAt:new Date(r.created_at).toISOString()})));}
  async list(options:SpaceListOptions){
    return transaction(await this.pool(),async c=>{
      const values:unknown[]=[];
      const param=(v:unknown)=>{values.push(v);return "$"+values.length;};
      const conditions=["NOT p.withdrawn",options.owner ? "p.owner_id="+param(options.owner) : options.review ? "(p.status<>'public' OR EXISTS(SELECT 1 FROM igseek_space.cases q WHERE q.post_id=p.id AND NOT q.resolved))" : "p.status='public' AND "+market.availableSql+" AND "+market.lineagePublicSql];
      if(options.kind) conditions.push("p.kind="+param(options.kind));
      if(options.cursor) conditions.push(`(p.created_at,p.id)<(${param(options.cursor.createdAt)}::timestamptz,${param(options.cursor.id)}::uuid)`);
      const result=await c.query<Row>(`SELECT p.id,p.owner_id,p.kind,p.title,p.description,p.author_name,p.excerpt,p.status,p.created_at,${options.review?'EXISTS(SELECT 1 FROM igseek_space.cases z WHERE z.post_id=p.id AND NOT z.resolved)':'false'} AS open_case,${market.offerColumns} FROM igseek_space.posts p ${market.offerJoin} WHERE ${conditions.join(" AND ")} ORDER BY p.created_at DESC,p.id DESC LIMIT ${param(options.limit)}`,values);
      return result.rows.map(summaryRow);
    });
  }
  async get(id:string, actor?:string, moderator?:boolean){
    return transaction(await this.pool(),async c=>{
      const r=await c.query<Row>(`SELECT p.id,p.owner_id,p.kind,p.title,p.description,p.author_name,p.excerpt,p.status,p.created_at,p.snapshot,${market.offerColumns} FROM igseek_space.posts p ${market.offerJoin} WHERE p.id=$1::uuid AND NOT p.withdrawn AND ((p.status='public' AND ${market.lineagePublicSql}) OR p.owner_id=$2 OR $3::boolean)`,[id,actor||"",!!moderator]);
      return r.rows[0]?fromRow(r.rows[0]):null;
    });
  }
  async publish(owner:string, draft:PreparedSpacePublication,matches:SpaceSimilarityView[]=[]){
    if(!draft.offerTerms)throw new SpaceInputError("offer_required","Обновите Space и укажите условия публикации.");
    const snapshot=JSON.stringify(draft.snapshot);
    const size=Buffer.byteLength(snapshot)+Buffer.byteLength(draft.title+draft.description+draft.authorName+draft.excerpt);
    if(size>1_500_000) throw new SpaceInputError("invalid_payload","Публикация слишком большая.");
    return transaction(await this.pool(),async c=>{
      // Serialize quota check and insert globally; concurrent serverless
      // instances cannot race limits or fill a free database indefinitely.
      await c.query("SELECT pg_advisory_xact_lock(733821420,2)");
      await consume(c,"publish:user:"+owner,5);
      await consume(c,"publish:global",100);
      const quota=await c.query("SELECT count(*)::int AS total,coalesce(sum(size_bytes),0)::bigint AS bytes,count(*) FILTER(WHERE owner_id=$1 AND NOT withdrawn)::int AS own FROM igseek_space.posts",[owner]);
      const row=quota.rows[0];
      if(row.total>=500 || Number(row.bytes)+size>100*1024*1024 || row.own>=30) throw new SpaceInputError("storage_limit","Достигнут лимит публикаций или объём архива Space. Неиспользованные публикации можно удалить.",429);
      const note={title:draft.title,kind:draft.snapshot.kind,snapshot:draft.snapshot,authorName:draft.authorName};
      const checkId=await market.assertOrigin(c,owner,note,draft.sourceCopyId);
      const r=await c.query<Row>(`INSERT INTO igseek_space.posts(id,owner_id,kind,title,description,author_name,excerpt,snapshot,status,size_bytes)
        VALUES($1::uuid,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10) RETURNING ${COLUMNS},snapshot`,
        [randomUUID(),owner,draft.snapshot.kind,draft.title,draft.description,draft.authorName,draft.excerpt,snapshot,checkId?"pending":draft.status,size]);
      const record=fromRow(r.rows[0]);
      if(draft.offerTerms) record.offer=await market.addOffer(c,record.id,owner,note,record.createdAt,draft.offerTerms,draft.sourceCopyId,matches);
      if(checkId)await c.query("INSERT INTO igseek_space.cases(post_id,reporter_id,reason,evidence) VALUES($1,$2,'authorship',$3)",[record.id,owner,"Точное совпадение с ранее полученной копией "+checkId+". Требуется проверка происхождения. Это не решение о нарушении."]);
      return record;
    });
  }
  async remove(id:string,owner:string){
    return transaction(await this.pool(),async c=>{
      await market.lockLineage(c,id);
      const r=await c.query("SELECT id FROM igseek_space.posts WHERE id=$1 AND owner_id=$2 AND NOT withdrawn FOR UPDATE",[id,owner]);if(!r.rowCount)return false;
      const archived=await c.query("SELECT 1 FROM igseek_space.acquisitions WHERE post_id=$1 LIMIT 1",[id]);
      if(archived.rowCount)await c.query("UPDATE igseek_space.posts SET withdrawn=true WHERE id=$1",[id]);
      else {
        await c.query("DELETE FROM igseek_space.offers WHERE post_id=$1",[id]);
        await c.query("DELETE FROM igseek_space.posts WHERE id=$1",[id]);
      }return true;
    });
  }
  async report(id:string,owner:string,reason:SpaceReportReason,evidence?:string){
    return transaction(await this.pool(),async c=>{
      await market.lockLineage(c,id);
      const post=await c.query<{owner_id:string;status:SpaceStatus}>("SELECT owner_id,status FROM igseek_space.posts WHERE id=$1::uuid AND NOT withdrawn FOR UPDATE",[id]);
      if(!post.rows[0])return false;
      if(reason==="authorship"||reason==="appeal"){
        if(!evidence?.trim())throw new SpaceInputError("evidence_required","Опишите, что должен проверить модератор.");
        if(post.rows[0].status!=="public"&&post.rows[0].owner_id!==owner)return false;
        await consume(c,"case:user:"+owner,10);await consume(c,"case:all",300);
        await c.query(`INSERT INTO igseek_space.cases(post_id,reporter_id,reason,evidence) VALUES($1,$2,$3,$4)
         ON CONFLICT(post_id,reporter_id,reason) DO UPDATE SET evidence=excluded.evidence,created_at=now(),resolved=false`,[id,owner,reason,evidence]);return true;
      }
      if(post.rows[0].owner_id===owner) return false;
      const previous=await c.query("SELECT 1 FROM igseek_space.reports WHERE post_id=$1::uuid AND reporter_id=$2",[id,owner]);
      if(previous.rowCount) return true;
      if(post.rows[0].status!=="public") return false;
      await consume(c,"report:user:"+owner,10);
      await consume(c,"report:global",300);
      await c.query("INSERT INTO igseek_space.reports(post_id,reporter_id,reason) VALUES($1::uuid,$2,$3)",[id,owner,reason]);
      const n=(await c.query<{count:number}>("SELECT count(*)::int AS count FROM igseek_space.reports WHERE post_id=$1::uuid",[id])).rows[0].count;
      if(reason==="privacy"||reason==="harm"||n>=2) await c.query("UPDATE igseek_space.posts SET status='quarantined' WHERE id=$1::uuid",[id]);
      return true;
    });
  }
  async moderate(id:string,decision:SpaceModerationDecision){
    return transaction(await this.pool(),async c=>{
      await market.lockLineage(c,id);
      const locked=await c.query("SELECT id FROM igseek_space.posts WHERE id=$1 FOR UPDATE",[id]);if(!locked.rowCount)return false;
      await c.query("UPDATE igseek_space.cases SET resolved=true WHERE post_id=$1",[id]);
      if(decision==="reject"){
        await c.query("UPDATE igseek_space.posts SET status='quarantined' WHERE id=$1",[id]);return true;
      }
      const result=await c.query("UPDATE igseek_space.posts SET status=$2 WHERE id=$1::uuid RETURNING id",[id,decision==="approve"?"public":"quarantined"]);
      if(result.rowCount&&decision==="approve") await c.query("DELETE FROM igseek_space.reports WHERE post_id=$1::uuid",[id]);
      return !!result.rowCount;
    });
  }
}
