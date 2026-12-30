// Optional integration test against a disposable, loopback-only PostgreSQL created
// specifically for this test (database igseek_action_meter_test; details in docs).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import pg from "pg";
const port=process.env.IGSEEK_ACTION_TEST_PGPORT;
test("PostgreSQL: migration, real concurrent sessions, UTC, role isolation and settlement", {skip:!port}, async t=>{
  assert.match(port!,/^\d{2,5}$/);
  const pool=new pg.Pool({host:"127.0.0.1",port:Number(port),database:"igseek_action_meter_test",user:"postgres",
    connectionTimeoutMillis:1500,max:12});
  t.after(()=>pool.end());
  const sql=await fs.readFile(new URL("../../../scripts/action-quota-supabase.sql",import.meta.url),"utf8");
  await pool.query(sql); await pool.query(sql);
  const request=(op:string,who:string,lease:string,tier="free",day:string|null=null,elapsed:number|null=null)=>
    pool.query("select public.igseek_action_meter_v1($1,$2,$3,$4,$5,$6) s",[op,who,lease,tier,day,elapsed]).then(r=>r.rows[0].s);
  const uid=crypto.randomUUID(),ids=Array.from({length:10},()=>crypto.randomUUID());
  const rows=await Promise.all(ids.map(id=>request("reserve",uid,id)));
  const winner=rows.findIndex(r=>r.state==="reserved");
  assert.equal(rows.filter(r=>r.state==="retry").length,9);assert.ok(winner>=0);
  const r=rows[winner];assert.equal(r.heldMs,35000);
  assert.equal(Date.parse(r.resetAt),Date.parse(r.day+"T00:00:00Z")+86_400_000);
  assert.equal((await request("finish",uid,crypto.randomUUID(),"free",r.day,100)).state,"lost");
  assert.equal((await request("finish",uid,ids[winner],"free",r.day,1800)).remainingMs,598200);
  assert.equal((await request("finish",uid,ids[winner],"free",r.day,1800)).state,"lost");
  const latest=crypto.randomUUID();
  await pool.query("update public.igseek_action_daily_v1 set used_ms=599995 where actor=$1",[uid]);
  assert.equal((await request("reserve",uid,latest)).heldMs,5);
  assert.equal((await request("finish",uid,latest,"free",r.day,2000)).remainingMs,0);
  assert.equal((await request("reserve",uid,crypto.randomUUID())).state,"exhausted");
  const upgraded=crypto.randomUUID();
  assert.equal((await request("reserve",uid,upgraded,"pro")).remainingMs,10_200_000);
  await pool.query("update public.igseek_action_daily_v1 set lease_expires_at=now()-interval '1 second' where actor=$1",[uid]);
  assert.equal((await request("finish",uid,upgraded,"pro",r.day,5)).state,"lost");
  assert.equal((await request("reserve",uid,crypto.randomUUID(),"pro")).state,"reserved");
  await pool.query("update public.igseek_action_daily_v1 set utc_day=utc_day-1 where actor=$1",[uid]);
  assert.equal((await request("reserve",uid,crypto.randomUUID())).remainingMs,600_000);
  for(const role of ["anon","authenticated"]){
    const c=await pool.connect();try {
      await c.query("BEGIN");await c.query("set local role "+role);
      await assert.rejects(c.query("select public.igseek_action_meter_v1('reserve','uid',gen_random_uuid(),'pro',null,null)"),
        (e:any)=>e.code==="42501");
    } finally {await c.query("ROLLBACK");c.release();}
  }
  const priv=(await pool.query("select has_table_privilege('authenticated','public.igseek_action_daily_v1','UPDATE') u, has_table_privilege('anon','public.igseek_action_daily_v1','SELECT') s")).rows[0];
  assert.deepEqual(priv,{u:false,s:false});
});
