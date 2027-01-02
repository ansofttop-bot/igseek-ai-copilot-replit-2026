// Authorization has already bound the request to this AuthedUser. These functions are also
// tenant-scoped: never accept a target user, chat, source URL or session from tool arguments.
import type {AuthedUser} from "./memory-server";

export async function originSelfProfile(user:AuthedUser){
  const {readSelfProfileContext}=await import("./self-profile-context");
  const self=await readSelfProfileContext(user,null);
  if(!self.ok||!("profile" in self)||!self.profile) return null;
  // Do not forward bios, user-entered prompts, raw preferences, email, UID or subscription proof.
  const allowed=["displayName","role","memberSince","plan","planExpiresOn","language","theme"] as const;
  return Object.fromEntries(allowed.filter(k=>typeof self.profile![k]==="string").map(k=>[k,self.profile![k] as string]));
}
export async function originMemoryHits(user:AuthedUser,query:string){
  const {originReadSyncedText}=await import("./sync-server");
  const rows=await originReadSyncedText(user.id,"memories",query);
  return rows.flatMap(r=>typeof r.excerpt==="string"?[r.excerpt]:[]);
}
export async function originLibraryFile(user:AuthedUser,filename:string) {
  // The PG Library API normally returns presigned URLs/inline binary too. Select just
  // a bounded inline text column in its existing RLS transaction instead. Never fetch a URL,
  // enumerate a disk, scan chats, auto-create a table, decode a binary or sign a link.
  const {withUserRlsTransaction,isPostgresConfigured}=await import("../db/postgres");
  const rows=isPostgresConfigured()?await withUserRlsTransaction(user.id,async client=>{
    await client.query("SET LOCAL statement_timeout = '2500ms'");
    const {rows}=await client.query<{excerpt:string|null;has_more:boolean}>(`
      SELECT CASE WHEN mime_type IN ('text/plain','text/markdown','text/csv') AND file_type IN ('doc','artifact')
                  THEN left(inline_content, 900) END AS excerpt,
             coalesce(length(inline_content) > 900,false) AS has_more
      FROM library_files WHERE owner_id=$1 AND name=$2 AND deleted_at IS NULL AND upload_status='ready'
      LIMIT 2`,[user.id,filename]);
    return rows;
  }):await (await import("./sync-server")).originReadSyncedText(user.id,"library_files",filename);
    if(rows.length!==1)return {ok:false,reason:rows.length?"ambiguous_name":"not_found"};
    const r=rows[0];if(typeof r.excerpt!=="string"||!r.excerpt.trim()||/^\s*data:/iu.test(r.excerpt))return {ok:false,reason:"inline_text_unavailable"};
    return {ok:true,excerpt:r.excerpt,truncated:r.has_more};
}
