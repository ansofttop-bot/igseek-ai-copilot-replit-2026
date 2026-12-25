import {doc, runTransaction} from "firebase/firestore";
import {auth, db} from "./firebase";
import {BranchFailure, writeAccountBranch, type EditBranch} from "./chat-edit-branch";
export async function persistAccountBranch(uid:string, sourceId:string, branch:EditBranch, current:()=>boolean) {
  const valid = () => auth.currentUser?.uid === uid && current();
  if (!valid() || !navigator.onLine) throw new BranchFailure("unavailable");

  // Reject atomically rather than creating a partially synced fork in optimistic local storage.
  await writeAccountBranch(f => runTransaction(db,tx => f({
    get:async (table,id)=>(await tx.get(doc(db,table,id))).data(),
    set:(table,id,row)=>{tx.set(doc(db,table,id),row);}
  }),{maxAttempts:2}),uid,sourceId,branch,valid);
}
