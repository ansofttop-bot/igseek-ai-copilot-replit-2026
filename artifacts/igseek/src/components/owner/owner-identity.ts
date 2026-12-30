import {useEffect,useRef,useState} from "react";
import {auth} from "@/lib/firebase";
import {isCurrentOwnerAccount,ownerRequest,OwnerRequestError,verifiedOwner} from "./owner-client";
import {readOriginProfile,type OriginProfile} from "./OriginProfile";
type VerifiedIdentity={uid:string;profile:OriginProfile|null};
/**
 * Single server-authoritative owner check for the settings screen and its console.
 * The private Origin profile is requested only after the signed UID is confirmed.
 * No Firebase photoURL, local role or public feed metadata confers owner identity.
 */
export function useOwnerIdentity(uid:string,enabled:boolean){
 const [checked,setChecked]=useState<string|null>(null),[identity,setIdentity]=useState<VerifiedIdentity|null>(null);
 const controller=useRef<AbortController|null>(null);
 const revoke=()=>{controller.current?.abort();setIdentity(null);setChecked(uid);};
 async function refresh():Promise<boolean>{
   controller.current?.abort();const abort=controller.current=new AbortController();
   if(!enabled||!isCurrentOwnerAccount(uid)){if(!abort.signal.aborted){setIdentity(null);setChecked(uid);}return false;}
   try{
     if(!await verifiedOwner(uid,abort.signal)||abort.signal.aborted||!isCurrentOwnerAccount(uid)){
       if(!abort.signal.aborted){setIdentity(null);setChecked(uid);}return false;
     }
     let profile:OriginProfile|null=null;
     try{
       const r=await ownerRequest(uid,"origin",{signal:abort.signal});
       if(r.ok===true&&r.published===true)profile=readOriginProfile(r.profile);
     }catch(error){
       if(abort.signal.aborted)return false;
       if(error instanceof OwnerRequestError&&(error.status===401||error.status===403)){
         setIdentity(null);setChecked(uid);return false;
       }
       // Verified role may remain usable if only the appearance endpoint is unavailable.
       // Never paint a cached or fabricated founder profile.
     }
     if(abort.signal.aborted||!isCurrentOwnerAccount(uid))return false;
     setIdentity({uid,profile});setChecked(uid);return true;
   }catch{
     if(!abort.signal.aborted){setIdentity(null);setChecked(uid);}return false;
   }
 }
 useEffect(()=>{
   setIdentity(null);setChecked(null);
   if(!enabled)return;
   const onUpdate=()=>{if(isCurrentOwnerAccount(uid))void refresh();else revoke();};
   const stop=auth.onAuthStateChanged(account=>{if(account?.uid===uid&&!account.isAnonymous)void refresh();else revoke();});
   window.addEventListener("igseek:origin-updated",onUpdate);
   return()=>{controller.current?.abort();stop();window.removeEventListener("igseek:origin-updated",onUpdate);};
 },[uid,enabled]);
 const valid=enabled&&identity?.uid===uid&&isCurrentOwnerAccount(uid);
 return {valid:!!valid,checked:checked===uid,profile:valid?identity.profile:null,refresh,revoke};
}
export type OwnerIdentity=ReturnType<typeof useOwnerIdentity>;
