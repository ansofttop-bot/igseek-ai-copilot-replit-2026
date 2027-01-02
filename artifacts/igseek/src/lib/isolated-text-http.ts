// Bounded I/O shared by explicit, non-streaming text-only operations.
export function bounded<T>(promise:Promise<T>,signal:AbortSignal):Promise<T>{
  return new Promise((resolve,reject)=>{
    const stop=()=>reject(signal.reason??Error("Cancelled"));
    if(signal.aborted){void promise.catch(()=>{});stop();return;}
    signal.addEventListener("abort",stop,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener("abort",stop));
  });
}
export async function readJson(body:Request|Response,max:number,signal:AbortSignal):Promise<unknown>{
  if(!body.body)throw Error("Missing body");
  const stream=body.body;
  if(Number(body.headers.get("content-length"))>max){void stream.cancel().catch(()=>{});throw Error("Oversize");}
  const r=stream.getReader(), chunks:Uint8Array[]=[];let n=0;
  const abort=()=>{void r.cancel().catch(()=>{});};
  signal.addEventListener("abort",abort,{once:true});
  try{
    signal.throwIfAborted();
    for(;;){const row=await bounded(r.read(),signal);signal.throwIfAborted();if(row.done)break;
      n+=row.value.byteLength;if(n>max){abort();throw Error("Oversize");}chunks.push(row.value);}
    const bytes=new Uint8Array(n);let i=0;for(const c of chunks){bytes.set(c,i);i+=c.length;}
    return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  }finally{signal.removeEventListener("abort",abort);r.releaseLock();}
}
