import { getSupabaseRestConfig } from "./supabase-rest";
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import type { MeterRpc } from "./action-meter";

// Always use the same primary and RPC. No process-local counter or fallback to
// a second store after errors (an ambiguous commit cannot safely be retried).
export const actionMeterRpc:MeterRpc = async args => {
  if(isPostgresConfigured()) {
    const {rows}=await getPostgresPool().query({
      text:"SELECT public.igseek_action_meter_v1($1,$2,$3::uuid,$4,$5::date,$6::integer) AS result",
      values:[args.p_op,args.p_actor,args.p_lease,args.p_tier,args.p_day,args.p_elapsed_ms],
      query_timeout:6000
    });
    return rows[0]?.result;
  }
  const cfg=getSupabaseRestConfig();
  if(!cfg || new URL(cfg.url).protocol!=="https:") throw Error("Action meter storage unavailable");
  const res=await fetch(cfg.url+"/rest/v1/rpc/igseek_action_meter_v1",{
    method:"POST", headers:{apikey:cfg.key,authorization:"Bearer "+cfg.key,"content-type":"application/json"},
    redirect:"error", signal:AbortSignal.timeout(6000), body:JSON.stringify(args)
  });
  if(!res.ok) {void res.body?.cancel().catch(()=>{});throw Error("Action meter unavailable");}
  return await res.json();
};
