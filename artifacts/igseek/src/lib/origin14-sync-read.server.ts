import type {Pool} from "pg";
/**
 * Origin read path: scope to the verified account, return only matching short text from an
 * existing durable sync table (not all documents, chat history, tokens, binaries or attachments).
 * Unlike listSyncedDocs this path must not initialize a missing schema on a user's read.
 */
export async function queryOriginSyncText(pool:Pick<Pool,"connect">,table:"igseek_sync.igseek_cloud_docs"|"igseek_cloud_docs",uid:string,source:"memories"|"library_files",term:string){
  if(!["igseek_sync.igseek_cloud_docs","igseek_cloud_docs"].includes(table)||!uid||!["memories","library_files"].includes(source))throw Error("Origin source unavailable");
  const c=await pool.connect();
  try{
    await c.query("BEGIN READ ONLY");
    await c.query("SET LOCAL statement_timeout='2500ms'");
    await c.query("SELECT set_config('app.current_user_id',$1,true)",[uid]);
    const predicate=source==="memories"
      ? "strpos(lower(data->>'content'), lower($3)) > 0"
      : "data->>'name'=$3";

    const {rows}=await c.query<{excerpt:string|null;has_more:boolean}>(`
      SELECT CASE WHEN jsonb_typeof(data->'content')='string' AND left(data->>'content',5)<>'data:'
                  THEN left(data->>'content',$4) END AS excerpt,
             coalesce(length(data->>'content')>$4,false) AS has_more
      FROM ${table} WHERE user_id=$1 AND collection=$2 AND ${predicate}
      ORDER BY updated_at DESC LIMIT $5`,[uid,source,term,source==="memories"?241:900,source==="memories"?3:2]);
    await c.query("COMMIT");return rows;
  }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
}
