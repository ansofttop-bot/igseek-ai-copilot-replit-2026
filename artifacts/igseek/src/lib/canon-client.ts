import {auth} from './firebase';
import {bounded,readJson} from './isolated-text-http';
import type {CanonSuggestionInput} from './canon';
import {toCanonWire,parseCanonWire,parseCanonOutput} from './canon-wire';
export async function requestCanonSuggestions(owner:string,input:CanonSuggestionInput,signal:AbortSignal){
  const gate=()=>auth.currentUser?.uid===owner&&!auth.currentUser?.isAnonymous;
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(32_000)]);
  if(!gate())throw Error('Sign in required.');
  const q=parseCanonWire(toCanonWire(input));if(!q)throw Error('Excerpts too large.');
  const token=await bounded(auth.currentUser!.getIdToken(),deadline);
  if(!gate())throw Error('Account changed.');
  const res=await fetch('/api/chat?purpose=canon',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},
    body:JSON.stringify(q),cache:'no-store',credentials:'omit',redirect:'error',signal:deadline});
  if(!res.ok){void res.body?.cancel().catch(()=>{});throw Error('No suggestions.');}
  const out=parseCanonOutput(await readJson(res,128*1024,deadline),q);if(!out||!gate())throw Error('Invalid response.');
  return out.map(c=>({id:input.fragments[q.fragments.findIndex(f=>f.id===c.id)].id,text:c.text}));
}
