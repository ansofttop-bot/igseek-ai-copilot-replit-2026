import { BranchFailure, hasRichBranchContent } from "./chat-edit-branch";
import type { SyncBranchRequest } from "./sync-contract";

type Data = Record<string,unknown>;
export type BranchSourceRow = { doc_id: string; data: Data };
type Row = BranchSourceRow;
type Doc = { collection: "chats"|"chat_messages"; doc_id: string; chat_id: string|null; data: Data };
type Sql = { query(sql:string, params?:any[]): Promise<{rows:any[];rowCount:number|null}> };
const owned = (data:Data|undefined,uid:string) => !!data && (data.user_id ?? data.userId)===uid && (data.userId ?? uid)===uid && (data.ownerUid ?? uid)===uid;

// Rebuild the destination from the verified visible text, not from caller-provided
// arbitrary row objects. The full amended request stays in the unsent client draft.
export function branchDocuments(uid:string, request:SyncBranchRequest):Doc[] {
  const {header,source,rowIds}=request;
  const dates={updated_at:header.updated_at,updatedAt:header.updated_at,created_at:header.updated_at,createdAt:header.updated_at};
  const owner={user_id:uid,userId:uid};
  return [{collection:"chats",doc_id:header.id,chat_id:null,data:{...owner,...dates,id:header.id,title:header.title,chat_type:"chat",chatType:"chat",is_saved:false,isSaved:false,project_id:null,projectId:null}},
    ...source.slice(0,-1).map(({role,content},position):Doc=>({collection:"chat_messages",doc_id:rowIds[position],chat_id:header.id,data:{...owner,...dates,id:rowIds[position],chat_id:header.id,chatId:header.id,role,content,position}}))];
}

// Internal table names are exact constants selected by the existing sync store.
// A single database transaction validates the source and writes all or none of the new branch.
export function validateBranchSource(uid:string,request:SyncBranchRequest,head:Row|undefined,rows:Row[]) {
  if(head&&(!owned(head.data,uid)||(head.data.chat_type ?? head.data.chatType ?? "chat")!=="chat"||(head.data.chatType??"chat")!=="chat"))throw new BranchFailure("changed");
  if(!head&&rows.length)throw new BranchFailure("changed");
  if(rows.length>request.source.length||rows.some((row,i)=>{
    const m=request.source[i],d=row.data;
    return row.doc_id!==m.id||!owned(d,uid)||(d.chat_id??d.chatId)!==request.sourceId||(d.chatId??request.sourceId)!==request.sourceId||d.role!==m.role||d.content!==m.content||hasRichBranchContent(d);
  }))throw new BranchFailure("changed");
  if(!head||rows.length!==request.source.length)throw new BranchFailure("missing");
}

export async function writeDurableEditBranch(sql:Sql, table:string, uid:string, request:SyncBranchRequest, primary?:{head:Row;rows:Row[]}) {
  if(!["igseek_cloud_docs","igseek_sync.igseek_cloud_docs"].includes(table)||!uid)throw new BranchFailure("unavailable");
  const expected=branchDocuments(uid,request);
  const parent=async(id:string):Promise<Row|undefined> => (await sql.query(`SELECT doc_id,data FROM ${table} WHERE user_id=$1 AND collection='chats' AND doc_id=$2 FOR UPDATE`,[uid,id])).rows[0];
  const messages=async(id:string,limit:number):Promise<Row[]> => (await sql.query(`SELECT doc_id,data FROM ${table} WHERE user_id=$1 AND collection='chat_messages' AND chat_id=$2
    ORDER BY CASE WHEN jsonb_typeof(data->'position')='number' THEN (data->>'position')::numeric END ASC NULLS LAST,updated_at,doc_id LIMIT $3 FOR UPDATE`,[uid,id,limit])).rows;
  const matches=(actual:Row,doc:Doc)=>actual.doc_id===doc.doc_id && owned(actual.data,uid) && Object.keys(actual.data).length===Object.keys(doc.data).length && Object.entries(doc.data).every(([key,value])=>actual.data[key]===value);
  const checkedDestination=async()=>{
    const head=await parent(request.header.id);
    const rows=await messages(request.header.id,request.rowIds.length+1);
    if(!head&&!rows.length)return false;
    if(!head||!matches(head,expected[0])||rows.length!==request.rowIds.length||rows.some((row,i)=>!matches(row,expected[i+1])))throw new BranchFailure("changed");
    return true;
  };
  try {
    await sql.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    await sql.query("SET LOCAL statement_timeout='8000ms'; SET LOCAL lock_timeout='5000ms'");
    // Same exact retry returns the prior receipt after a lost response. Partial or
    // unrelated destination collisions never modify the original or the existing fork.
    if(!await checkedDestination()) {
      const head=await parent(request.sourceId);
      let rows=await messages(request.sourceId,request.source.length);
      try{validateBranchSource(uid,request,head,rows);}catch(error){
        if(!(error instanceof BranchFailure)||error.message!=="missing"||!primary)throw error;
        // Missing (never mismatched) backup rows may be supplied by a verified,
        // owner-authorized Firestore read. Do not repair or mutate the source here.
        validateBranchSource(uid,request,primary.head,primary.rows);
        rows=primary.rows;
      }
      const verified={...request,source:rows.map((row,i)=>({id:row.doc_id,role:request.source[i].role,content:String(row.data.content)}))};
      const verifiedDocs=branchDocuments(uid,verified);
      const inserted=await sql.query(`INSERT INTO ${table}(user_id,collection,doc_id,chat_id,data,updated_at)
        SELECT $1,d.collection,d.doc_id,d.chat_id,d.data,clock_timestamp() FROM jsonb_to_recordset($2::jsonb) AS d(collection text,doc_id text,chat_id text,data jsonb)
        ON CONFLICT DO NOTHING RETURNING doc_id`,[uid,JSON.stringify(verifiedDocs)]);
      if(inserted.rowCount!==expected.length||!await checkedDestination())throw new BranchFailure("changed");
    }
    await sql.query("COMMIT");
    return {ok:true as const,durable:true as const,branchId:request.header.id,rowIds:request.rowIds};
  }catch(error){try{await sql.query("ROLLBACK");}catch{}throw error;}
}
