import {randomUUID} from "node:crypto";
import type {PoolClient} from "pg";
import type {SpaceOfferView,SpaceHistoryEntry,SpaceOfferTerms,SpaceCopySummary,SpaceCopy,SpaceSnapshot,SpaceKind,SpaceCurrency,SpaceSimilarityView} from "./space-contract";
import { SpaceInputError } from "./space-validation";
export const marketTables=["offers","acquisitions","cases"] as const;
export const marketMigration=`
 ALTER TABLE igseek_space.posts ADD COLUMN IF NOT EXISTS withdrawn boolean NOT NULL DEFAULT false;
 CREATE TABLE IF NOT EXISTS igseek_space.offers(
   post_id uuid PRIMARY KEY REFERENCES igseek_space.posts(id) ON DELETE RESTRICT,
   root_id uuid NOT NULL REFERENCES igseek_space.posts(id) ON DELETE RESTRICT,
   source_id uuid REFERENCES igseek_space.posts(id) ON DELETE RESTRICT, source_copy_id uuid,
   price_minor integer NOT NULL CHECK(price_minor BETWEEN 0 AND 1000000000),
   currency text CHECK(currency IN ('RUB','USD','EUR')), CHECK(price_minor=0 OR currency IS NOT NULL),
   buyer_limit int NOT NULL CHECK(buyer_limit BETWEEN 1 AND 10000),copy_limit int NOT NULL CHECK(copy_limit BETWEEN 1 AND 10000),
   terms text NOT NULL CHECK(char_length(terms)<=600),
   buyers int NOT NULL DEFAULT 0 CHECK(buyers BETWEEN 0 AND buyer_limit),sold int NOT NULL DEFAULT 0 CHECK(sold BETWEEN 0 AND copy_limit),
   history jsonb NOT NULL CHECK(jsonb_typeof(history)='array' AND jsonb_array_length(history) BETWEEN 1 AND 64),
   matches jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(matches)='array' AND jsonb_array_length(matches)<=3),
   CHECK((post_id=root_id AND source_id IS NULL AND source_copy_id IS NULL) OR (post_id<>root_id AND source_id IS NOT NULL AND source_copy_id IS NOT NULL))
 );
 CREATE TABLE IF NOT EXISTS igseek_space.acquisitions(
   id uuid PRIMARY KEY, post_id uuid NOT NULL REFERENCES igseek_space.offers(post_id) ON DELETE RESTRICT,
   root_id uuid NOT NULL REFERENCES igseek_space.posts(id), holder text NOT NULL CHECK(char_length(holder) BETWEEN 1 AND 128),
   request_id uuid NOT NULL, quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 10000),
   left_qty int NOT NULL CHECK(left_qty BETWEEN 0 AND quantity), receipt jsonb NOT NULL CHECK(jsonb_typeof(receipt)='object'),
   acquired_at timestamptz NOT NULL DEFAULT date_trunc('milliseconds',clock_timestamp()),
   edit_title text CHECK(char_length(edit_title) BETWEEN 1 AND 120),edit_snapshot jsonb CHECK(jsonb_typeof(edit_snapshot)='object'),
   UNIQUE(holder,request_id),UNIQUE(holder,post_id)
 );
 CREATE INDEX IF NOT EXISTS space_acq_holder ON igseek_space.acquisitions(holder,acquired_at DESC,id DESC);
 CREATE INDEX IF NOT EXISTS space_acq_root_active ON igseek_space.acquisitions(root_id,holder) WHERE left_qty>0;
 CREATE INDEX IF NOT EXISTS space_offer_source ON igseek_space.offers(source_copy_id);
 CREATE TABLE IF NOT EXISTS igseek_space.cases(
  post_id uuid NOT NULL REFERENCES igseek_space.posts(id) ON DELETE CASCADE,
  reporter_id text NOT NULL CHECK(char_length(reporter_id) BETWEEN 1 AND 128), reason text NOT NULL CHECK(reason IN ('authorship','appeal')),
  evidence text NOT NULL CHECK(char_length(evidence) BETWEEN 1 AND 1500),
  created_at timestamptz NOT NULL DEFAULT now(), resolved boolean NOT NULL DEFAULT false,
  PRIMARY KEY(post_id,reporter_id,reason)
 );
 CREATE INDEX IF NOT EXISTS space_cases_open ON igseek_space.cases(post_id) WHERE NOT resolved;
`;
export const offerJoin=" LEFT JOIN igseek_space.offers m ON m.post_id=p.id LEFT JOIN igseek_space.acquisitions entitlement ON entitlement.id=m.source_copy_id ";
// Withdrawn means the author delisted; previous holders may still transfer rights.
// Quarantined/pending are different: no ancestor under moderation is marketable.
export const lineagePublicSql="(m.post_id IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(m.history) AS h(entry) JOIN igseek_space.posts ancestor ON ancestor.id=(h.entry->>'id')::uuid WHERE ancestor.status<>'public'))";
export const availableSql="(m.post_id IS NULL OR (m.buyers<m.buyer_limit AND m.sold<m.copy_limit AND (m.source_copy_id IS NULL OR entitlement.left_qty>0)))";
export const offerColumns=`CASE WHEN m.post_id IS NULL THEN NULL ELSE to_jsonb(m)||jsonb_build_object('matches',
 coalesce((SELECT jsonb_agg(hit.match) FROM jsonb_array_elements(m.matches) AS hit(match)
 JOIN igseek_space.posts live ON live.id=(hit.match->>'id')::uuid AND live.status='public' AND NOT live.withdrawn
 JOIN igseek_space.offers matched ON matched.post_id=live.id WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(matched.history) h(entry) JOIN igseek_space.posts anc ON anc.id=(h.entry->>'id')::uuid WHERE anc.status<>'public')),'[]'::jsonb)) END AS market,
 entitlement.left_qty AS source_left`;
export async function lockLineage(c:PoolClient,id:string){
 const src=await c.query("SELECT root_id FROM igseek_space.offers WHERE post_id=$1",[id]);
 if(src.rowCount)await c.query("SELECT id FROM igseek_space.posts WHERE id=$1 FOR UPDATE",[src.rows[0].root_id]);
}
type OfferRow={post_id:string;root_id:string;source_id:string|null;source_copy_id:string|null;price_minor:number;currency:SpaceCurrency|null;buyer_limit:number;copy_limit:number;terms:string;buyers:number;sold:number;history:SpaceHistoryEntry[];matches:SpaceSimilarityView[]};
export function offerView(m:OfferRow|null|undefined,sourceLeft:number|null=null):SpaceOfferView|undefined{
 if(!m)return;
 const root=m.history[0]; const remaining=Math.max(0,Math.min(m.copy_limit-m.sold,sourceLeft??m.copy_limit));
 return {priceMinor:m.price_minor,currency:m.currency,buyerLimit:m.buyer_limit,copyLimit:m.copy_limit,terms:m.terms,
  buyers:m.buyers,sold:m.sold,remaining,soldOut:remaining===0||m.buyers>=m.buyer_limit,checkoutAvailable:false,
  rootId:m.root_id,rootTitle:root.title,rootAuthor:root.authorName,rootCreatedAt:root.createdAt,rootPriceMinor:root.priceMinor,
  rootCurrency:root.currency,sourceId:m.source_id,history:m.history,...(m.matches?.length?{similarities:m.matches}:{})};
}
const deny=(code:string,message:string,status=409):never=>{throw new SpaceInputError(code,message,status);};
const missing=()=>deny("not_found","Проект или копия не найдены.",404);
type Note={kind:SpaceKind;title:string;authorName:string;snapshot:SpaceSnapshot};
export async function assertOrigin(c:PoolClient,owner:string,note:Note,sourceCopyId?:string){
 // An exact copy already received by THIS account has proven acquisition provenance.
 // This check is not a classification of copyright or guilt; appeals remain available.
 if(!sourceCopyId)return (await c.query(`SELECT p.id FROM igseek_space.acquisitions a JOIN igseek_space.posts p ON p.id=a.post_id
 WHERE a.holder=$1 AND p.kind=$2 AND p.owner_id<>$1 AND (p.snapshot=$3::jsonb OR a.edit_snapshot=$3::jsonb) LIMIT 1`,[owner,note.kind,JSON.stringify(note.snapshot)])).rows[0]?.id as string|undefined;
 return undefined;
}
export async function addOffer(c:PoolClient,id:string,owner:string,note:Note,createdAt:string,o:SpaceOfferTerms,sourceCopyId?:string,similarities:SpaceSimilarityView[]=[]){
 let root=id,source:string|null=null,history:SpaceHistoryEntry[]=[],transfer:SpaceHistoryEntry["transfer"];
 if(sourceCopyId){
  const found=await c.query(`SELECT a.post_id,a.root_id,a.left_qty,a.acquired_at,a.quantity,m.price_minor,m.currency,m.buyer_limit,m.copy_limit,m.history,p.kind,p.status,p.withdrawn
  FROM igseek_space.acquisitions a JOIN igseek_space.offers m ON m.post_id=a.post_id JOIN igseek_space.posts p ON p.id=a.post_id WHERE a.id=$1 AND a.holder=$2`,[sourceCopyId,owner]);
  const s=found.rows[0]; if(!s) return missing();
  await c.query("SELECT id FROM igseek_space.posts WHERE id=$1 FOR UPDATE",[s.root_id]);
  const sourceRow=(await c.query("SELECT left_qty FROM igseek_space.acquisitions WHERE id=$1 FOR UPDATE",[sourceCopyId])).rows[0];
  const ancestorBlocked=await c.query("SELECT 1 FROM igseek_space.posts WHERE id=ANY($1::uuid[]) AND status<>'public' LIMIT 1",[s.history.map((a:SpaceHistoryEntry)=>a.id)]);
  if(ancestorBlocked.rowCount||s.status!=="public"||s.kind!==note.kind||sourceRow.left_qty===0)deny("rights_unavailable","Нет доступных прав для распространения этого проекта.");
  if(s.price_minor>0&&(o.currency!==s.currency||o.priceMinor<s.price_minor))deny("price_floor","Цена перепродажи не может быть ниже цены приобретения или в другой валюте.");
  if(o.buyerLimit>s.buyer_limit||o.copyLimit>Math.min(s.copy_limit,sourceRow.left_qty))deny("rights_limit","Лимиты превышают права полученной копии.");
  if(s.history.length>=64)deny("lineage_limit","Достигнут предел длины истории проекта.");
  root=s.root_id;source=s.post_id;history=s.history;transfer={acquiredAt:new Date(s.acquired_at).toISOString(),quantity:s.quantity,priceMinor:s.price_minor,currency:s.currency};
 }
 history=[...history,{id,terms:o.terms,...(transfer?{transfer}:{}),title:note.title,authorName:note.authorName,createdAt,priceMinor:o.priceMinor,currency:o.currency??null}];
 const result=await c.query(`INSERT INTO igseek_space.offers(post_id,root_id,source_id,source_copy_id,price_minor,currency,buyer_limit,copy_limit,terms,history,matches)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb) RETURNING *`,[id,root,source,sourceCopyId??null,o.priceMinor,o.currency??null,o.buyerLimit,o.copyLimit,o.terms,JSON.stringify(history),JSON.stringify(similarities)]);
 return offerView(result.rows[0])!;
}
const acqCols="a.id,a.post_id,a.quantity,a.left_qty,a.acquired_at,a.receipt,coalesce(a.edit_title,p.title) AS title,p.kind,p.author_name";
function asCopy(r:any):SpaceCopySummary{return {id:r.id,postId:r.post_id,title:r.title,kind:r.kind,authorName:r.author_name,acquiredAt:new Date(r.acquired_at).toISOString(),
 priceMinor:r.receipt.priceMinor,quantity:r.quantity,remainingQuantity:r.left_qty,offer:r.receipt};}
export async function getLibrary(c:PoolClient,owner:string){
 const rows=await c.query(`SELECT ${acqCols} FROM igseek_space.acquisitions a JOIN igseek_space.posts p ON p.id=a.post_id WHERE a.holder=$1 ORDER BY a.acquired_at DESC,a.id DESC LIMIT 200`,[owner]);return rows.rows.map(asCopy);
}
export async function getCopy(c:PoolClient,owner:string,id:string):Promise<SpaceCopy|null>{
 const rows=await c.query(`SELECT ${acqCols},p.snapshot AS original,coalesce(a.edit_snapshot,p.snapshot) AS current FROM igseek_space.acquisitions a JOIN igseek_space.posts p ON p.id=a.post_id WHERE a.id=$1 AND a.holder=$2`,[id,owner]);const r=rows.rows[0];return r?{...asCopy(r),snapshot:r.current,originalSnapshot:r.original}:null;
}
export async function editCopy(c:PoolClient,owner:string,id:string,note:{title:string;snapshot:SpaceSnapshot}){
 // Serialize text edits and quota checks; an acquisition never changes the publisher's immutable snapshot.
 await c.query("SELECT pg_advisory_xact_lock(733821420,4)");
 const payload=JSON.stringify(note.snapshot);const max=100*1024*1024;
 const used=Number((await c.query("SELECT coalesce(sum(octet_length(edit_snapshot::text)),0) AS bytes FROM igseek_space.acquisitions WHERE edit_snapshot IS NOT NULL AND id<>$1",[id])).rows[0].bytes);
 if(used+Buffer.byteLength(payload)>max) deny("storage_limit","Сейчас недостаточно места для правки копии.",429);
 const r=await c.query(`UPDATE igseek_space.acquisitions a SET edit_title=$3,edit_snapshot=$4::jsonb FROM igseek_space.posts p WHERE p.id=a.post_id AND a.id=$1 AND a.holder=$2 AND p.kind=$5`,[id,owner,note.title,payload,note.snapshot.kind]);if(!r.rowCount)return missing();
}
export async function ownCandidates(c:PoolClient,owner:string,kind:SpaceKind,offset=0){
 const r=await c.query(`SELECT DISTINCT ON (p.id) p.id,p.title,p.description,p.snapshot,m.history FROM (
  SELECT a.post_id FROM igseek_space.acquisitions a JOIN igseek_space.posts p ON p.id=a.post_id JOIN igseek_space.offers m ON m.post_id=p.id WHERE a.holder=$1 AND p.kind=$2 AND p.status='public' AND NOT p.withdrawn AND ${lineagePublicSql}
  ORDER BY a.acquired_at DESC,a.id DESC LIMIT 16 OFFSET $3) recent
  JOIN igseek_space.posts p ON p.id=recent.post_id JOIN igseek_space.offers m ON m.post_id=p.id`,[owner,kind,offset]);
 return r.rows as Array<{id:string;title:string;description:string;snapshot:SpaceSnapshot;history:SpaceHistoryEntry[]}>;
}
export async function priorClaim(c:PoolClient,owner:string,id:string,requestId:string,quantity:number){
 const previous=await c.query(`SELECT ${acqCols} FROM igseek_space.acquisitions a JOIN igseek_space.posts p ON p.id=a.post_id WHERE a.holder=$1 AND a.request_id=$2`,[owner,requestId]);
 if(previous.rows[0]){
  if(previous.rows[0].post_id!==id||previous.rows[0].quantity!==quantity) deny("request_conflict","Этот запрос уже использован для другого получения.");
  return asCopy(previous.rows[0]);
 }
 return null;
}
export async function claim(c:PoolClient,owner:string,id:string,requestId:string,quantity:number,consume: (c:PoolClient,k:string,n:number)=>Promise<void>){
 // Same owner cannot race an idempotency key across different roots. All
 // transfers of the same original then serialize using its actual root row.
 await c.query("SELECT pg_advisory_xact_lock(733821421,hashtext($1))",[owner]);
 const previous=await priorClaim(c,owner,id,requestId,quantity);
 if(previous)return previous;
 const lookup=await c.query("SELECT root_id FROM igseek_space.offers WHERE post_id=$1",[id]);if(!lookup.rowCount)return missing();
 const rootId=lookup.rows[0].root_id;
 await c.query("SELECT id FROM igseek_space.posts WHERE id=$1 FOR UPDATE",[rootId]);
 const listing=await c.query(`SELECT m.*,p.owner_id,p.status,p.withdrawn,p.kind,p.title,p.author_name FROM igseek_space.offers m JOIN igseek_space.posts p ON p.id=m.post_id WHERE m.post_id=$1 FOR UPDATE OF p,m`,[id]);
 const x=listing.rows[0];if(!x||x.status!=="public"||x.withdrawn)return missing();
 if(x.owner_id===owner)deny("own_listing","Нельзя получить собственное предложение.");
 if(x.price_minor>0)deny("checkout_unavailable","Оплата пока не подключена. Деньги не списаны.",409);
 if(x.buyers>=x.buyer_limit||x.sold+quantity>x.copy_limit)deny("sold_out","Доступных копий больше нет.");
 if((await c.query("SELECT 1 FROM igseek_space.acquisitions WHERE holder=$1 AND post_id=$2",[owner,id])).rowCount)deny("already_owned","Этот проект уже есть в вашей библиотеке.");
 if(Number((await c.query("SELECT count(*) AS n FROM igseek_space.acquisitions WHERE holder=$1",[owner])).rows[0].n)>=200)deny("library_limit","Достигнут лимит в 200 полученных проектов.",429);
 let sourceLeft:number|null=null; if(x.source_copy_id){
  const hidden=await c.query("SELECT 1 FROM igseek_space.posts WHERE id=ANY($1::uuid[]) AND status<>'public' LIMIT 1",[x.history.map((entry:SpaceHistoryEntry)=>entry.id)]);
  if(hidden.rowCount)return missing();
  const transferred=await c.query("UPDATE igseek_space.acquisitions SET left_qty=left_qty-$2 WHERE id=$1 AND holder=$3 AND left_qty>=$2 RETURNING left_qty",[x.source_copy_id,quantity,x.owner_id]);
  sourceLeft=transferred.rows[0]?.left_qty??null; if(!transferred.rowCount)deny("sold_out","У продавца больше нет такого количества копий.");
 }
 const bounds=await c.query(`SELECT count(DISTINCT holder)::int AS active,
    coalesce(bool_or(holder=$2),false) AS existing,coalesce(sum(left_qty),0)::int AS units
    FROM igseek_space.acquisitions WHERE root_id=$1 AND left_qty>0`,[rootId,owner]);
 const cap=(await c.query("SELECT buyer_limit,copy_limit FROM igseek_space.offers WHERE post_id=$1",[rootId])).rows[0], b=bounds.rows[0];
 if(b.units+quantity>cap.copy_limit||b.active+(b.existing?0:1)>cap.buyer_limit)deny("holder_limit","Лимит владельцев первоисточника исчерпан. Передайте все оставшиеся права одному покупателю.");
 await consume(c,"acquire:user:"+owner,30);await consume(c,"acquire:all",300);
 const updated=(await c.query("UPDATE igseek_space.offers SET buyers=buyers+1,sold=sold+$2 WHERE post_id=$1 RETURNING *",[id,quantity])).rows[0];
 const receipt=offerView(updated,sourceLeft)!;
 // A buyer's durable receipt is a record of terms and lineage, not the
 // seller's advisory comparison. Limit total archival storage conservatively.
 delete receipt.similarities;
 await c.query("SELECT pg_advisory_xact_lock(733821420,4)");
 const archiveBytes=Number((await c.query("SELECT pg_total_relation_size('igseek_space.acquisitions')::bigint AS n")).rows[0].n);
 if(archiveBytes+Buffer.byteLength(JSON.stringify(receipt))>150*1024*1024)deny("archive_limit","Архив Space заполнен. Получение временно недоступно.",503);
 const r=(await c.query(`INSERT INTO igseek_space.acquisitions(id,post_id,root_id,holder,request_id,quantity,left_qty,receipt)
 VALUES($1,$2,$3,$4,$5,$6,$6,$7::jsonb) RETURNING *`,[randomUUID(),id,rootId,owner,requestId,quantity,JSON.stringify(receipt)])).rows[0];
 return asCopy({...r,title:x.title,kind:x.kind,author_name:x.author_name});
}
