import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readActiveChatSession,writeActiveChatSession} from '../src/lib/active-chat-session.ts';
test('current thread survives reload only for the same owner; new chat clears selection',()=>{
 const store=new Map<string,string>();const storage={getItem:(key:string)=>store.get(key)||null,setItem:(key:string,val:string)=>{store.set(key,val)},removeItem:(key:string)=>{store.delete(key)}};
 writeActiveChatSession(storage,'first','chat-12');assert.equal(readActiveChatSession(storage,'first'),'chat-12');assert.equal(readActiveChatSession(storage,'other'),null);
 writeActiveChatSession(storage,'first',null);assert.equal(readActiveChatSession(storage,'first'),null);
});
