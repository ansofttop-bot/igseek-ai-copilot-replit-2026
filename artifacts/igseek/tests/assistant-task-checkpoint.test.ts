import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTaskCheckpoint, taskCheckpointIO } from '../src/lib/assistant-task-checkpoint.ts';

const source = { name:'records.csv',text:'amount\n9',clipped:false };
const draft = {goal:'Count rows',sources:[source],lastRun:null};
const run = {goal:'Count rows',plan:{title:'Inspect',steps:[{id:'one',label:'Count',state:'done'}]}};
const artifact = {filename:'report.md',mimeType:'text/markdown;charset=utf-8',content:'# Report\n1 row'};
test('projects only bounded draft, progress and completed report, never session fields',() => {
  const clean = { ...draft,lastRun:{...run,artifact} };
  assert.deepEqual(parseTaskCheckpoint({...clean, token:'omit', sources:[{...source, storagePath:'omit'}],lastRun:{...clean.lastRun,secret:'omit'}}), clean);
});
test('retains the current draft and the explicitly different previous run without splicing their goals',() => {
  assert.deepEqual(parseTaskCheckpoint({...draft,goal:'A new goal',lastRun:run}), {...draft,goal:'A new goal',lastRun:run});
});
test('keeps an observed but unfinished run without manufacturing completion',() => {
  const incomplete = {...draft, lastRun:{...run,plan:{title:'Work',steps:[{id:'a',label:'Count',state:'running'},{id:'b',label:'Write',state:'queued'}]}}};
  assert.deepEqual(parseTaskCheckpoint(incomplete),incomplete);
});
test('rejects impossible steps and reports before completion',() => {
  const step = (state:string,id:string) => ({id,label:id,state});
  for (const steps of [[step('queued','a'),step('done','b')],[step('done','a'),step('done','a')],[step('failed','a'),step('running','b')],[step('??','a')],[]]) {
    assert.throws(() => parseTaskCheckpoint({...draft,lastRun:{...run,plan:{title:'A',steps}}}));
  }
  assert.throws(() => parseTaskCheckpoint({...draft,lastRun:{...run,plan:{title:'A',steps:[step('queued','a')]},artifact}}));
  assert.throws(() => parseTaskCheckpoint({...draft,lastRun:{goal:'Task',artifact}}));
});
test('rejects unsupported, empty, oversized and mislabelled values',() => {
  for (const bad of [null,{},[], {...draft,goal:'x'.repeat(2001)},{...draft,sources:[source,source]}, {...draft,sources:[{...source,name:'x\n.csv'}]},
    {...draft,sources:[{...source,text:'a'.repeat(12001)}]}, {...draft,sources:[{...source,clipped:'false'}]}, {...draft,goal:'',sources:[]},
    {...draft,lastRun:{...run,artifact:{...artifact,filename:'../unsafe.md'}}}, {...draft,lastRun:{...run,artifact:{...artifact,mimeType:'text/html'}}}]) {
    assert.throws(() => parseTaskCheckpoint(bad));
  }
});
test('no account check means no opening IndexedDB',async () => {
  const db = {open(){throw Error('touched')}} as unknown as IDBFactory;
  await assert.rejects(taskCheckpointIO(db,'other',()=>false,{kind:'read'}),/owner/);
  await assert.rejects(taskCheckpointIO(db,'',()=>true,{kind:'read'}),/owner/);
  await assert.rejects(taskCheckpointIO(db,'user',()=>true,{kind:'save',work:{...draft,goal:'',sources:[]},expected:null}),/empty/);
});
