import { randomUUID } from 'node:crypto';
import { spaceSnapshotSchema, SPACE_TITLE_MAX } from './space-contract';

type SQL={query(statement:string,params?:any[]):Promise<{rows:any[];rowCount:number|null}>};
type Acquired={id:string;title:string;kind:string;originalSnapshot:unknown};
export class ImportFailure extends Error {constructor(public readonly code:'not_found'|'deleted'|'unavailable'){super(code);}}

// Only reachable with a non-anonymous authenticated subject and an owner-scoped
// read from the acquisition store. 'space_chat_imports' is deliberately absent
// from ordinary sync's public list/write/delete collection allowlist.
export async function commitAcquiredChat(sql:SQL,table:string,owner:string,copyId:string,copy:Acquired|null){
  if(!owner||!['igseek_sync.igseek_cloud_docs','igseek_cloud_docs'].includes(table))throw new ImportFailure('unavailable');
  if(!copy||copy.id!==copyId||copy.kind!=='chat')throw new ImportFailure('not_found');
  const snapshot=spaceSnapshotSchema.safeParse(copy.originalSnapshot);
  if(!snapshot.success||snapshot.data.kind!=='chat'||typeof copy.title!=='string'||!copy.title.trim()||copy.title.length>SPACE_TITLE_MAX)throw new ImportFailure('unavailable');
  try{
    await sql.query('BEGIN');
    await sql.query("SET LOCAL statement_timeout='8000ms'; SET LOCAL lock_timeout='5000ms'");
    // Unique ledger insert serializes simultaneous opens; READ COMMITTED's next
    // statement can see the winner once it commits. No duplicate/partial chat.
    const chatId=`space-${copyId}`;
    const inserted=await sql.query(`INSERT INTO ${table}(user_id,collection,doc_id,chat_id,data) VALUES($1,'space_chat_imports',$2,NULL,jsonb_build_object('chatId',$3::text)) ON CONFLICT (user_id,collection,doc_id) DO NOTHING RETURNING doc_id`,[owner,copyId,chatId]);
    if(inserted.rowCount===1){
      const stamp=new Date().toISOString();
      const fields={user_id:owner,userId:owner,created_at:stamp,createdAt:stamp,updated_at:stamp,updatedAt:stamp};
      const docs=[{collection:'chats',doc_id:chatId,chat_id:null,data:{...fields,id:chatId,title:copy.title,chat_type:'chat',chatType:'chat',project_id:null,projectId:null,is_saved:false,isSaved:false}},...snapshot.data.messages.map(({role,content},position)=>{const id=randomUUID();return {collection:'chat_messages',doc_id:id,chat_id:chatId,data:{...fields,id,chat_id:chatId,chatId,role,content,position}};})];
      const write=await sql.query(`INSERT INTO ${table}(user_id,collection,doc_id,chat_id,data) SELECT $1,d.collection,d.doc_id,d.chat_id,d.data FROM jsonb_to_recordset($2::jsonb) d(collection text,doc_id text,chat_id text,data jsonb) RETURNING doc_id`,[owner,JSON.stringify(docs)]);
      if(write.rowCount!==docs.length)throw new ImportFailure('unavailable');
    }else{
      const receipt=await sql.query(`SELECT data FROM ${table} WHERE user_id=$1 AND collection='space_chat_imports' AND doc_id=$2`,[owner,copyId]);
      if(receipt.rows[0]?.data?.chatId!==chatId)throw new ImportFailure('unavailable');
      const head=await sql.query(`SELECT data FROM ${table} WHERE user_id=$1 AND collection='chats' AND doc_id=$2 FOR SHARE`,[owner,chatId]);
      if(head.rowCount!==1)throw new ImportFailure('deleted'); // Never resurrect a deliberately removed thread on retry.
      const data=head.rows[0].data;
      if(data.user_id!==owner||data.userId!==owner||(data.chat_type??'chat')!=='chat'||(data.chatType??'chat')!=='chat')throw new ImportFailure('unavailable');
      // Do not compare/rewrite current content: recipient edits are independent.
    }
    await sql.query('COMMIT');
    return {ok:true as const,durable:true as const,copyId,chatId};
  }catch(error){try{await sql.query('ROLLBACK');}catch{}throw error;}
}
