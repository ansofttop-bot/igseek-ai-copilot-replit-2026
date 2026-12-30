// Dev-only fake Firebase account. No real identities, credentials, or network.
const account=(uid:string)=>({uid,isAnonymous:false,getIdToken:async()=>"fixture-token"});
const listeners=new Set<(user:typeof auth.currentUser)=>void>();
export const auth={currentUser:account("fixture-creator") as ReturnType<typeof account>|null,onAuthStateChanged(callback:(user:typeof auth.currentUser)=>void){listeners.add(callback);queueMicrotask(()=>{if(listeners.has(callback))callback(auth.currentUser);});return ()=>{listeners.delete(callback);};}};
Object.assign(window,{switchCreatorChatFixtureOwner:(uid:string|null)=>{auth.currentUser=uid?account(uid):null;for(const listener of listeners)listener(auth.currentUser);}});
export const onAuthStateChanged=(_auth:typeof auth,callback:(user:typeof auth.currentUser)=>void)=>auth.onAuthStateChanged(callback);
