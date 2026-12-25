import test from 'node:test';
import assert from 'node:assert/strict';
import {createSenseSession,validSenseSetup,senseLimits} from '../src/lib/sense-check.ts';
const brief='The draft must be complete by Friday. It should include price and title.',quote='The draft must be complete by Friday.',example='The draft has temporary images.';
const clarified='The draft must include final images and all labels by Friday.';
const newExample='The draft has final images but lacks the price.';
function f(overrides={}){
 const lifecycle=new EventTarget();let screen,act;const frames=[];
 const api=createSenseSession({brief,quote,example,lifecycle,render:(s,a)=>{screen=s;act=a;frames.push(s)},...overrides});
 return {api,lifecycle,frames,get screen(){return screen},get act(){return act},send(kind,fields={}){return act?.({kind,...fields})??false}};
}
const answer=(s,slot,value,allowReveal=true)=>s.send('answer',{slot,value,allowReveal});
const pair=(s,a,b)=>{assert(answer(s,'A',a));assert(s.send('take'));assert(answer(s,'B',b));assert(s.send('show'));};
const revise=(s,rule=clarified)=>s.send('revise',{rule,acknowledged:true});
const next=(s,e=newExample)=>{assert(s.send('next'));assert(s.send('case',{example:e}));};
const confirm=(s,slot,acknowledged=true)=>s.send('confirm',{slot,acknowledged});
const choices=['yes','no','depends'];
test('initial exact quote and bounded inputs',()=>{
 assert(validSenseSetup(brief,quote,example));
 for(const ps of [[brief,'not present',example],[brief,'',example],[brief,quote,''],['a'.repeat(2001),'a','test'],['a'.repeat(501),'a'.repeat(501),'test'],[brief,quote,'x'.repeat(501)],[brief,quote,'\u202eabc']])assert(!validSenseSetup(...ps));
 assert.throws(()=>f({quote:'absent'}));
});
test('all nine combinations hidden before both explicitly reveal; neutral projections have no context',()=>{
 const snapshots=new Map();
 for(const a of choices)for(const b of choices){
  const s=f();
  const same=()=>{const p=s.screen;assert(!('answers'in p));assert(!('anchor'in p));const key=p.stage;if(snapshots.has(key))assert.deepEqual(p,snapshots.get(key));else snapshots.set(key,p);};
  same();assert(!answer(s,'A',a,false));assert(!answer(s,'B',b));assert(!s.send('show'));
  assert(answer(s,'A',a));same();assert.deepEqual(Object.keys(s.screen).sort(),['frame','stage']);assert(!s.send('show'));
  assert(s.send('take'));same();assert(!answer(s,'B',b,false));assert(answer(s,'B',b));same();assert.deepEqual(Object.keys(s.screen).sort(),['frame','stage']);
  assert(s.send('show'));assert.deepEqual(s.screen.answers,{A:a,B:b});assert.equal(s.screen.disputed,a!==b||a==='depends');assert.equal(s.screen.canConfirm,false);
  assert(Object.isFrozen(s.screen));assert(Object.isFrozen(s.screen.answers));s.api.dispose();
 }
});
test('adversarial disagreement cannot be skipped by easy example, quote substitution or punctuation-only edit',()=>{
 for(const a of choices)for(const b of choices){
  if(a===b&&a!=='depends')continue;
  const s=f();pair(s,a,b);assert(s.screen.disputed);
  assert(!s.send('next'));assert(!s.send('case',{example:newExample}));assert(!s.send('changeQuote',{quote:'It should include price and title.'}));
  assert(!s.send('revise',{rule:clarified,acknowledged:false}));
  for(const fake of [quote.toUpperCase(),quote.replace('complete','com-plete'),'!! '+quote,quote.replaceAll(' ','  ')])assert(!revise(s,fake));
  assert(revise(s));assert.equal(s.screen.stage,'A');assert.equal(s.screen.example,example);assert.equal(s.screen.mode,'retest');
  assert(!s.send('case',{example:newExample}));assert(!s.send('next'));assert(!confirm(s,'A'));pair(s,'yes','no');assert(s.screen.disputed);
  assert(!s.send('next'));assert(revise(s,'Every image and label must be final, by Friday.'));pair(s,'no','no');
  assert.equal(s.screen.disputed,false);assert.equal(s.screen.canConfirm,false);assert(!confirm(s,'A'));next(s);pair(s,'yes','yes');assert(s.screen.canConfirm);
  assert.deepEqual(s.screen.anchor,{example,choice:'no'});assert(!confirm(s,'B'));assert(!confirm(s,'A',false));
  assert(confirm(s,'A'));assert.deepEqual(Object.keys(s.screen).sort(),['frame','stage']);assert(!confirm(s,'B'));assert(s.send('takeConfirmation'));
  assert(!confirm(s,'B',false));assert(confirm(s,'B'));assert.equal(s.screen.stage,'matched');assert.equal(s.screen.rule,'Every image and label must be final, by Friday.');
  s.api.dispose();
 }
});
test('new example cannot be repeated cosmetically; mismatch on new case resets anchor and requires exact retest',()=>{
 const s=f();pair(s,'yes','yes');assert(s.send('next'));
 for(const e of [example,'!! '+example,example.toUpperCase(),example.replace('temporary','temp-orary')])assert(!s.send('case',{example:e}));
 assert(s.send('case',{example:newExample}));pair(s,'yes','no');assert(s.screen.disputed);assert(!confirm(s,'A'));assert(!s.send('next'));
 assert(revise(s));assert.equal(s.screen.mode,'retest');assert.equal(s.screen.example,newExample);pair(s,'no','no');
 assert.equal(s.screen.anchor,null);next(s,'The draft has the price and final images.');pair(s,'yes','yes');assert.equal(s.screen.anchor.example,newExample);assert.equal(s.screen.canConfirm,true);
 s.api.dispose();
});
test('ordinary initial match also needs a second unique example and two explicit confirmations',()=>{
 const s=f();pair(s,'yes','yes');assert(!confirm(s,'A'));next(s);pair(s,'no','no');
 assert(s.screen.canConfirm);assert(!s.send('next'));assert(confirm(s,'A'));assert(s.send('takeConfirmation'));assert(confirm(s,'B'));
 assert.equal(s.screen.stage,'matched');assert.equal(s.screen.anchor.choice,'yes');assert.deepEqual(s.screen.answers,{A:'no',B:'no'});
});
test('stale same-revision dispatch, prior frame and snapshots never affect the new frame',()=>{
 const s=f();const old=s.act;assert(answer(s,'A','yes'));assert(!old({kind:'take'}));assert(!old({kind:'close'}));
 assert(s.send('take'));assert(answer(s,'B','depends'));const sealed=s.act;assert(s.send('show'));const result=s.screen;assert(!sealed({kind:'show'}));assert.throws(()=>result.answers.A='no');
 assert(revise(s));assert.equal(result.answers.B,'depends');assert(!('answers'in s.screen));s.api.dispose();assert(!old({kind:'take'}));
});
const toPhase=(s,phase)=>{
 if(phase==='A')return;
 answer(s,'A','yes');if(phase==='handover')return;s.send('take');if(phase==='B')return;
 answer(s,'B','yes');if(phase==='ready')return;s.send('show');if(phase==='revealed')return;
 s.send('next');if(phase==='newCase')return;s.send('case',{example:newExample});pair(s,'no','no');confirm(s,'A');if(phase==='confirmHandback')return;
 s.send('takeConfirmation');if(phase==='confirmB')return;confirm(s,'B');
};
for(const event of ['close','pagehide','popstate','pageshow.persisted','unmount'])test(event+' discards all phases, invalidates late actions, and closes once',()=>{
 for(const phase of ['A','handover','B','ready','revealed','newCase','confirmHandback','confirmB','matched']){
  const s=f();toPhase(s,phase);assert.equal(s.screen.stage,phase);const old=s.act;
  if(event==='close')assert(s.send('close'));else if(event==='unmount')s.api.dispose();else s.lifecycle.dispatchEvent(Object.assign(new Event(event.split('.')[0]),{persisted:true}));
  assert.deepEqual(s.screen,{stage:'closed'});assert.equal(s.act,null);assert(!old({kind:'take'}));assert(!old({kind:'close'}));s.api.dispose();assert.equal(s.frames.filter(x=>x.stage==='closed').length,1);
 }
});
test('noncached pageshow does not close active frame',()=>{const s=f();const old=s.act;s.lifecycle.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:false}));assert.equal(s.act,old);s.api.dispose();});
test('max case and revision bounds, never claims match when exhausted',()=>{
 const s=f();pair(s,'yes','yes');
 for(let i=1;i<senseLimits.cases;i++){
  next(s,'Distinct case '+i);pair(s,'yes','no');assert(!s.send('next'));assert(revise(s,'Rule words '+i));pair(s,'yes','yes');
 }
 assert.equal(s.screen.casesLeft,0);assert(!s.screen.canConfirm);assert(!s.send('next'));s.api.dispose();
 const r=f();pair(r,'yes','no');for(let i=0;i<senseLimits.revisions;i++){assert(revise(r,'Repeated clarification '+i));pair(r,'yes','no');}
 assert.equal(r.screen.editsLeft,0);assert(!revise(r,'One more rule'));assert(!confirm(r,'A'));r.api.dispose();
});
