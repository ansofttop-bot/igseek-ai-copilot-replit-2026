import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {Pool} from "pg";
import {PostgresSpaceStore} from "../src/lib/space-store";
import {createSpaceHandler} from "../src/lib/space-server";
// Supply ONLY a newly created disposable DB on local loopback. Never uses product env.
const url=process.env.SPACE_MARKET_QA_URL;
test("real PostgreSQL migration, inventory, privacy, provenance and moderation", {skip:!url}, async t=>{
 const u=new URL(url!);assert.equal(u.hostname,"127.0.0.1");assert.equal(u.pathname,"/space_market_qa");
 const p=new Pool({connectionString:url,max:10});const db=new PostgresSpaceStore(()=>p);
 t.after(async()=>{await p.end()});
 assert.equal((await p.query("SELECT to_regnamespace('igseek_space') ns")).rows[0].ns,null,"refusing to alter nonempty QA database");
 await p.query("CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role");
 // A premarket post already exists. The additive migration must not turn it into a listing.
 await p.query(`CREATE SCHEMA igseek_space; CREATE TABLE igseek_space.posts(id uuid PRIMARY KEY,owner_id text NOT NULL,kind text NOT NULL,title text NOT NULL,
 description text NOT NULL, author_name text NOT NULL,excerpt text NOT NULL,snapshot jsonb NOT NULL,status text NOT NULL,size_bytes int NOT NULL,
 created_at timestamptz NOT NULL DEFAULT date_trunc('milliseconds',clock_timestamp()))`);
 const legacy=randomUUID();const snap={kind:"chat",messages:[{role:"user",content:"Старая открытая запись"}]};
 await p.query("INSERT INTO igseek_space.posts(id,owner_id,kind,title,description,author_name,excerpt,snapshot,status,size_bytes) VALUES($1,'legacy','chat','Раньше','','Лиса','Старая',$2,'public',60)",[legacy,JSON.stringify(snap)]);
 const http=createSpaceHandler({store:db,verify:async token=>({uid:token,signInProvider:"password"}),moderators:()=>new Set(["mod"])});
 async function api(actor:string,method:string,query="",body?:Record<string,unknown>){
   const res=await http(new Request("https://local.test/api/space"+query,{method,headers:{"Content-Type":"application/json",...(actor?{Authorization:"Bearer "+actor}:{})},...(body?{body:JSON.stringify(body)}:{})}));
   const data=await res.json() as any;return {status:res.status,...data};
 }
 const acquire=(who:string,id:string,quantity=1,requestId:string=randomUUID())=>api(who,"POST","",{action:"acquire",confirmed:true,id,quantity,requestId});
 const make=(who:string,title:string,text:string,extra:any={})=>api(who,"POST","",{action:"publish",confirmed:true,title,authorName:who+"-псевдоним",
  snapshot:{kind:"chat",messages:[{role:"user",content:text}]},offer:{priceMinor:0,buyerLimit:1,copyLimit:1,terms:"Сохранить имя автора"},...extra});
 await db.health();await new PostgresSpaceStore(()=>p).health();
 await t.test("legacy remains public; additive schema is private and RLS enabled",async()=>{
  assert.equal((await api("","GET","?id="+legacy)).post.snapshot.messages[0].content,snap.messages[0].content);
  const a=await p.query("SELECT relname,relrowsecurity FROM pg_class WHERE relnamespace='igseek_space'::regnamespace AND relkind='r'");
  assert.equal(a.rowCount,6);assert.ok(a.rows.every(r=>r.relrowsecurity));
  for(const role of ["anon","authenticated","service_role"])assert.equal((await p.query("SELECT has_schema_privilege($1::name,'igseek_space','USAGE') AS x",[role])).rows[0].x,false);
 });
 const origin=await make("fox","Оригинал","Приватная рукопись хранителя маяка описывает карту острова во время шторма");assert.equal(origin.status,201,JSON.stringify(origin));const root=origin.post.id;
 await t.test("metered free and paid payloads private; no fabricated paid settlement",async()=>{
  for(const who of ["","stranger"]){const d=await api(who,"GET","?id="+root);assert.equal(d.status,200);assert.ok(!d.post.snapshot);assert.ok(!JSON.stringify(d).includes("рукопись"));assert.ok(!JSON.stringify(await api(who,"GET")).includes("рукопись"));}
  const paid=await make("shop","Платный проект","Закрытый текст платной версии",{offer:{priceMinor:123,currency:"RUB",buyerLimit:2,copyLimit:2,terms:"Цена за копию"}});
  assert.equal(paid.status,201,JSON.stringify(paid));assert.equal((await acquire("stranger",paid.post.id)).code,"checkout_unavailable");
  assert.equal((await api("stranger","GET","?library=1")).items.length,0);assert.equal((await api("","GET","?id="+paid.post.id)).post.offer.sold,0);
  assert.equal((await make("shop","Ошибка цены","Образец",{offer:{priceMinor:1,buyerLimit:1,copyLimit:1,terms:""}})).status,400);
 });
 let winner="",loser="",copyId="",winningRequest=""; const reqs=[randomUUID(),randomUUID()];
 await t.test("two clients, last 1/1 copy, cross-owner ACL, retry & stock removal",async()=>{
  const owners=["a","b"];const result=await Promise.all(owners.map((w,i)=>acquire(w,root,1,reqs[i])));const wi=result.findIndex(x=>x.ok===true);
  assert.equal(result.filter(x=>x.ok===true).length,1,JSON.stringify(result));assert.equal(result[1-wi].code,"sold_out");winner=owners[wi];loser=owners[1-wi];winningRequest=reqs[wi];copyId=result[wi].copy.id;
  assert.equal((await acquire(winner,root,1,reqs[wi])).copy.id,copyId);assert.equal((await acquire(winner,root,2,reqs[wi])).code,"request_conflict");
  assert.ok(!(await api("","GET")).items.some((x:any)=>x.id===root));assert.ok((await api("fox","GET","?mine=1")).items.some((x:any)=>x.id===root));
  assert.equal((await api(loser,"GET","?copy="+copyId)).status,404);assert.equal((await api("","GET","?copy="+copyId)).status,401);
  assert.equal((await api(loser,"POST","",{action:"editCopy",id:copyId,title:"Не моя",snapshot:snap,confirmed:true})).status,404);
 });
 await t.test("independent editable copy, no inherited edits; authorship cases not verdicts; complete evidence ACL",async()=>{
  const edited=await api(winner,"POST","",{action:"editCopy",id:copyId,title:"Своя редакция",snapshot:{kind:"chat",messages:[{role:"assistant",content:"Моя редакция"}]},confirmed:true});
  assert.equal(edited.status,200,JSON.stringify(edited));assert.equal(edited.copy.snapshot.messages[0].content,"Моя редакция");assert.equal(edited.copy.originalSnapshot.messages[0].content,"Приватная рукопись хранителя маяка описывает карту острова во время шторма");
  assert.equal((await api("fox","GET","?id="+root)).post.snapshot.messages[0].content,"Приватная рукопись хранителя маяка описывает карту острова во время шторма");
  const check=await make(winner,"Проверить авторство","Приватная рукопись хранителя маяка описывает карту острова во время шторма");assert.equal(check.post.status,"pending");assert.equal(check.similarities[0].id,root);
  for(const w of ["other","third"])assert.equal((await api(w,"POST","",{action:"report",id:root,reason:"authorship",evidence:"Доказательства переданы для проверки."})).status,200);
  assert.equal((await api("","GET","?id="+root)).post.status,"public");assert.ok((await api("mod","GET","?review=1")).items.some((x:any)=>x.id===root));
  assert.equal((await api(loser,"GET","?cases="+root)).status,403);assert.equal((await api("mod","GET","?cases="+root)).items.length,2);
  assert.ok((await api(winner,"POST","",{action:"report",id:check.post.id,reason:"appeal",evidence:"Проверить моё авторство по черновику."})).ok);
  assert.ok((await api("mod","POST","",{action:"moderate",id:root,decision:"approve"})).ok);
  assert.equal((await api("mod","GET","?cases="+root)).items.length,0);assert.ok(!(await api("mod","GET","?review=1")).items.some((x:any)=>x.id===root));
 });
 await t.test("transfer conserves rights across siblings, independent source remains after withdrawal; full reverse chain",async()=>{
  const one=await make(winner,"Реверс","Новая версия текста",{sourceCopyId:copyId});const two=await make(winner,"Другой реверс","Ещё одна версия",{sourceCopyId:copyId});
  assert.equal(one.status,201,JSON.stringify(one));assert.equal(two.status,201,JSON.stringify(two));assert.equal(one.post.offer.rootId,root);
  const h=one.post.offer.history;assert.equal(h.length,2);assert.equal(h[0].terms,"Сохранить имя автора");assert.equal(h[1].transfer.quantity,1);assert.ok(h[1].transfer.acquiredAt);
  const siblings=await Promise.all([acquire("future",one.post.id),acquire("another",two.post.id)]);assert.equal(siblings.filter(x=>x.ok).length,1,JSON.stringify(siblings));
  assert.equal((await api(winner,"GET","?copy="+copyId)).copy.remainingQuantity,0);
  const si=siblings.findIndex(x=>x.ok),newOwner=["future","another"][si],child=siblings[si].copy;
  const third=await make(newOwner,"Реверс реверса","Другая концовка",{sourceCopyId:child.id});assert.equal(third.status,201,JSON.stringify(third));assert.equal(third.post.offer.history.length,3);assert.equal(third.post.offer.rootId,root);assert.equal(third.post.offer.sourceId,child.postId);
  assert.equal((await api("fox","DELETE","?id="+root)).ok,true);assert.equal((await api("","GET","?id="+root)).status,404);
  assert.ok((await api(winner,"GET","?copy="+copyId)).copy.originalSnapshot);assert.equal((await acquire(winner,root,1,winningRequest)).copy.id,copyId);
  assert.equal((await api("fox","GET","?copy="+child.id)).status,404);
 });
 await t.test("root buyer slots are distinct from copies and shared by alternative resale listings",async()=>{
  const q=await make("packed","Тираж","Авторский материал",{offer:{buyerLimit:1,copyLimit:2,priceMinor:0,terms:"Для группы"}});const a=await acquire("holder",q.post.id,2);
  const child=await make("holder","Передача","Редакция для группы",{sourceCopyId:a.copy.id,offer:{buyerLimit:1,copyLimit:2,priceMinor:0,terms:"Указать источник"}});
  const no=await acquire("dest",child.post.id,1);assert.equal(no.code,"holder_limit");assert.equal((await api("holder","GET","?copy="+a.copy.id)).copy.remainingQuantity,2);
  const ok=await acquire("dest",child.post.id,2);assert.equal(ok.copy.quantity,2);assert.equal((await api("holder","GET","?copy="+a.copy.id)).copy.remainingQuantity,0);
 });
 await t.test("new offer mandatory; unclaimed listings release capacity; moderation hides descendant sales and allows author appeal",async()=>{
  const body={action:"publish",confirmed:true,title:"Без условий",snapshot:snap};
  assert.equal((await api("creator","POST","",body)).code,"offer_required");
  const unwanted=await make("unlisted","Отменить публикацию","Не пригодилась");assert.equal((await api("unlisted","DELETE","?id="+unwanted.post.id)).status,200);
  assert.equal((await p.query("SELECT 1 FROM igseek_space.posts WHERE id=$1",[unwanted.post.id])).rowCount,0);
  const a=await make("first","Материал","Летнее путешествие большой группы по горам и долинам");
  const ticket=await acquire("second",a.post.id);const derivative=await make("second","Обновлённый альбом","Дополненный путеводитель",{sourceCopyId:ticket.copy.id});
  for(const action of ["hide","approve","reject"]){
   assert.ok((await api("mod","POST","",{action:"moderate",id:a.post.id,decision:action})).ok);
   const detail=await api("","GET","?id="+derivative.post.id);
   if(action==="approve"){assert.equal(detail.status,200);continue;}
   assert.equal(detail.status,404);assert.ok(!(await api("","GET")).items.some((x:any)=>x.id===derivative.post.id));
   assert.equal((await acquire("thirdparty",derivative.post.id)).status,404);
   assert.equal((await api("first","GET","?id="+a.post.id)).post.status,"quarantined");
   assert.ok((await api("first","POST","",{action:"report",id:a.post.id,reason:"appeal",evidence:"Проверить авторство первой версии"})).ok);
  }
  assert.equal((await api("mod","GET","?cases="+a.post.id)).items.length,1);
 });
 await t.test("free Engine snapshot remains independent; paid fixture validates floor without activating checkout",async()=>{
  const app={kind:"app",html:"<main><p>Авторская схема</p></main>"};
  const ob={priceMinor:0,buyerLimit:1,copyLimit:1,terms:"С именем"};
  const a=await api("builder","POST","",{action:"publish",confirmed:true,title:"Схема",snapshot:app,offer:ob});
  assert.equal(a.status,201);const acq=await acquire("reader",a.post.id);assert.equal(acq.status,200);
  assert.deepEqual((await api("reader","GET","?copy="+acq.copy.id)).copy.originalSnapshot,app);
  // A test fixture models an explicitly imported past licensed receipt. No
  // payment adapter exists, and the product cannot create paid receipts.
  await p.query("UPDATE igseek_space.offers SET price_minor=250,currency='EUR' WHERE post_id=$1",[a.post.id]);
  const resell=(priceMinor:number,currency:string)=>api("reader","POST","",{action:"publish",confirmed:true,title:"Схема с правками",snapshot:app,sourceCopyId:acq.copy.id,offer:{...ob,priceMinor,currency}});
  assert.equal((await resell(249,"EUR")).code,"price_floor");assert.equal((await resell(250,"USD")).code,"price_floor");
  assert.equal((await resell(250,"EUR")).status,201);
 });
});
