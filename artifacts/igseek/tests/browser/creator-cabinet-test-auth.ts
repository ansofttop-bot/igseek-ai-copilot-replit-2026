// Dev-server-only fake Firebase account: no real auth, data, or network access.
const listeners=new Set<(user: typeof auth.currentUser)=>void>();
const account=(uid:string)=>({uid,isAnonymous:false,getIdToken:async()=> "fixture-token"});
export const auth={
  currentUser:account("fixture-user") as ReturnType<typeof account>|null,
  onAuthStateChanged(callback:(user:typeof auth.currentUser)=>void){
    listeners.add(callback);queueMicrotask(()=>{if(listeners.has(callback))callback(auth.currentUser);});
    return ()=>{listeners.delete(callback);};
  },
};
export const onAuthStateChanged=(_auth:typeof auth,callback:(user:typeof auth.currentUser)=>void)=>auth.onAuthStateChanged(callback);
Object.assign(window,{setCreatorTestOwner:(uid:string|null)=>{
  auth.currentUser=uid?account(uid):null;for(const listener of listeners)listener(auth.currentUser);
}});
