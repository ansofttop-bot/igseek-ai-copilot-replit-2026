// A bounded, per-warm-process protection in addition to the existing model
// provider's rate and entitlement limits. No claim of a distributed quota;
// the limit applies across Cast and Decision Rewind, not separately per tool.
const turnWindows=new Map<string,{startedAt:number;count:number;active:boolean}>();
const WINDOW_MS=60_000, WINDOW_LIMIT=24, OWNER_LIMIT=2048;
export function admitIsolatedTextTurn(owner:string):(()=>void)|null {
  const now=Date.now();
  for(const [id,entry] of turnWindows)if(!entry.active&&now-entry.startedAt>=WINDOW_MS)turnWindows.delete(id);
  let entry=turnWindows.get(owner);
  if(entry?.active || (entry&&entry.count>=WINDOW_LIMIT))return null;
  if(!entry) {
    if(turnWindows.size>=OWNER_LIMIT)return null;
    entry={startedAt:now,count:0,active:false};
    turnWindows.set(owner,entry);
  }
  entry.count++;entry.active=true;
  const admitted=entry;
  return ()=>{admitted.active=false;};
}
