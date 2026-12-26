import {doc, runTransaction} from "firebase/firestore";
import {auth, db} from "./firebase";
import {BranchFailure, writeAccountBranch, type EditBranch} from "./chat-edit-branch";
import {branchSyncRequest, sendDurableEditBranch} from "./chat-edit-branch-transport";
import {readLocalCollection,writeLocalCollection,getDeletedDocIds} from "./firebase-service";
import {bounded} from "./sync-merge";

export async function persistAccountBranch(uid:string, sourceId:string, branch:EditBranch, current:()=>boolean) {
  const account=auth.currentUser;
  const valid = () => !!account&&!account.isAnonymous&&auth.currentUser===account&&account.uid===uid&&current();
  const token=valid()&&navigator.onLine ? await bounded(account!.getIdToken(),5000) : "";
  if(!token||!valid())throw new BranchFailure("unavailable");
  const request=branchSyncRequest(sourceId,branch);
  // The SQL source must match the prefix; a locally deleted source must not be copied
  // just because its pending deletion has not reached the server yet.
  if(getDeletedDocIds("chats").has(sourceId)||branch.source.some(row=>getDeletedDocIds("chat_messages").has(row.id)))throw new BranchFailure("changed");
  const backend=await sendDurableEditBranch(request,token,valid);
  if(backend==="legacy") {
    // Only the explicit no-SQL reply permits the pre-existing atomic Firebase
    // transaction; never retry an uncertain SQL write through a different backend.
    await writeAccountBranch(f => runTransaction(db,tx => f({
      get:async (table,id)=>(await tx.get(doc(db,table,id))).data(),
      set:(table,id,row)=>{tx.set(doc(db,table,id),row);}
    }),{maxAttempts:2}),uid,sourceId,branch,valid);
  }
  if(!valid()||getDeletedDocIds("chats").has(branch.header.id)||branch.rows.some(row=>getDeletedDocIds("chat_messages").has(row.id)))throw new BranchFailure("changed");
  // Publish only after a committed and strictly verified receipt, so the active
  // chat listener can see the new rows immediately even with Firestore out of quota.
  const owner={user_id:uid,userId:uid};
  const dates={created_at:branch.header.updated_at,createdAt:branch.header.updated_at,updated_at:branch.header.updated_at,updatedAt:branch.header.updated_at};
  const rows=readLocalCollection("chat_messages");
  for(const row of branch.rows) rows[row.id]={...owner,...dates,chat_id:branch.header.id,chatId:branch.header.id,role:row.role,content:row.content,position:row.position};
  if(branch.rows.length)writeLocalCollection("chat_messages",rows);
  if(!valid())throw new BranchFailure("changed");
  const chats=readLocalCollection("chats");
  chats[branch.header.id]={...owner,...dates,title:branch.header.title,chat_type:"chat",chatType:"chat",is_saved:false,isSaved:false,project_id:null,projectId:null};
  writeLocalCollection("chats",chats);
}
