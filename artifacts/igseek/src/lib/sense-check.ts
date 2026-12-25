/** Local, bounded two-person comparison. No inference about people's identities/intent. */
export const senseLimits = Object.freeze({brief:2000, quote:500, case:500, rule:500, cases:10, revisions:10});
export type Choice = 'yes'|'no'|'depends';
export type Slot = 'A'|'B';
type Mode = 'first'|'retest'|'new';
type Phase = 'A'|'handover'|'B'|'ready'|'revealed'|'newCase'|'confirmHandback'|'confirmB'|'matched';
type Pair = Readonly<{A:Choice;B:Choice}>;
type Evidence = Readonly<{example:string;choice:'yes'|'no'}>;
type Context = Readonly<{brief:string;quote:string;rule:string;example:string;mode:Mode;casesLeft:number;editsLeft:number}>;
type Frame<K extends string,T=object> = K extends string ? Readonly<{stage:K;frame:number}&T> : never;
type Neutral = Frame<'handover'|'ready'|'confirmHandback'>;
type Shared = Frame<'A'|'B'|'newCase',Context>;
type Revealed = Frame<'revealed'|'confirmB'|'matched',Context & Readonly<{answers:Pair;anchor:Evidence|null;canConfirm:boolean;disputed:boolean}>>;
export type Screen = Neutral|Shared|Revealed|Readonly<{stage:'closed'}>;
export type Action = {kind:'close'}|{kind:'take'}|{kind:'show'}|{kind:'answer';slot:Slot;value:Choice;allowReveal:boolean}|
  {kind:'revise';rule:string;acknowledged:boolean}|{kind:'next'}|{kind:'case';example:string}|{kind:'confirm';slot:Slot;acknowledged:boolean}|{kind:'takeConfirmation'};
type State = {stage:Phase;brief:string;quote:string;rule:string;example:string;mode:Mode;seen:string[];revisions:number;answers:Partial<Pair>;anchor:Evidence|null;disputed:boolean};
type Lifecycle = Pick<EventTarget,'addEventListener'|'removeEventListener'>;
const words = (value:string)=>value.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,'');
const plain = (value:unknown,max:number): value is string => typeof value==='string' && value.length<=max && !!words(value) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value);
const match = (a:Partial<Pair>):a is Pair & {A:'yes'|'no';B:'yes'|'no'} => a.A===a.B&&(a.A==='yes'||a.A==='no');
export function validSenseSetup(brief:string,quote:string,example:string) {
  return plain(brief,senseLimits.brief)&&plain(quote,senseLimits.quote)&&brief.includes(quote)&&plain(example,senseLimits.case);
}
function initial(brief:string,quote:string,example:string):State{
  if(!validSenseSetup(brief,quote,example))throw Error('Invalid brief, exact quote or example');
  return {stage:'A',brief,quote,rule:quote,example:example.trim(),mode:'first',seen:[words(example)],revisions:0,answers:{},anchor:null,disputed:false};
}
function transition(s:State,e:Action):State|null{
  if(e.kind==='answer'){
    if(s.stage!==e.slot||!['A','B'].includes(e.slot)||e.allowReveal!==true||!['yes','no','depends'].includes(e.value))return null;
    return {...s,stage:e.slot==='A'?'handover':'ready',answers:{...s.answers,[e.slot]:e.value}};
  }
  if(e.kind==='take'&&s.stage==='handover')return {...s,stage:'B'};
  if(e.kind==='show'&&s.stage==='ready')return {...s,stage:'revealed',disputed:!match(s.answers)};
  if(s.stage==='revealed'){
    if(e.kind==='revise'){
      if(!s.disputed||e.acknowledged!==true||s.revisions>=senseLimits.revisions||!plain(e.rule,senseLimits.rule)||words(e.rule)===words(s.rule))return null;
      // Preserve THE SAME disputed example; never let a different easy case erase it.
      return {...s,rule:e.rule.trim(),stage:'A',mode:'retest',revisions:s.revisions+1,answers:{},anchor:null,disputed:true};
    }
    if(e.kind==='next'){
      if(s.disputed||!match(s.answers)||s.seen.length>=senseLimits.cases||s.mode==='new')return null;
      // Only a completed match on the exact current example may serve as anchor.
      return {...s,stage:'newCase',anchor:{example:s.example,choice:s.answers.A},answers:{},disputed:false};
    }
    if(e.kind==='confirm'){
      if(s.disputed||s.mode!=='new'||!s.anchor||!match(s.answers)||e.slot!=='A'||e.acknowledged!==true)return null;
      return {...s,stage:'confirmHandback'};
    }
  }
  if(e.kind==='case'&&s.stage==='newCase'){
    if(!s.anchor||s.disputed||s.seen.length>=senseLimits.cases||!plain(e.example,senseLimits.case)||s.seen.includes(words(e.example)))return null;
    return {...s,stage:'A',mode:'new',example:e.example.trim(),seen:[...s.seen,words(e.example)],answers:{}};
  }
  if(e.kind==='takeConfirmation'&&s.stage==='confirmHandback')return {...s,stage:'confirmB'};
  if(e.kind==='confirm'&&s.stage==='confirmB'&&e.slot==='B'&&e.acknowledged===true&&s.anchor&&match(s.answers)&&!s.disputed&&s.mode==='new')return {...s,stage:'matched'};
  return null;
}
function projection(s:State,frame:number):Screen{
  // Neutral screen contains no earlier text, choice, identity, or confirmation.
  if(s.stage==='handover'||s.stage==='ready'||s.stage==='confirmHandback')return Object.freeze({stage:s.stage,frame});
  const context={stage:s.stage,frame,brief:s.brief,quote:s.quote,rule:s.rule,example:s.example,mode:s.mode,
    casesLeft:senseLimits.cases-s.seen.length,editsLeft:senseLimits.revisions-s.revisions};
  if(s.stage==='A'||s.stage==='B'||s.stage==='newCase')return Object.freeze({...context,stage:s.stage});
  if(!s.answers.A||!s.answers.B)throw Error('Missing revealed pair');
  const answers=Object.freeze({A:s.answers.A,B:s.answers.B});
  return Object.freeze({...context,stage:s.stage,answers,anchor:s.anchor?Object.freeze({...s.anchor}):null,
    canConfirm:!s.disputed&&s.mode==='new'&&!!s.anchor&&match(s.answers),disputed:s.disputed});
}
/** Each rendered frame has its own single-use dispatch. A stale DOM callback or closed
 * session cannot reach future state. Caller must replace previous UI subtree.
 * This is not a privacy boundary: the device/account owner still has access. */
export function createSenseSession({brief,quote,example,lifecycle,render}:{
  brief:string;quote:string;example:string;lifecycle:Lifecycle;render:(view:Screen,dispatch:((action:Action)=>boolean)|null)=>void;
}){
  let state:State|null=initial(brief,quote,example),epoch=0;
  let sink:typeof render|null=render;
  const close=()=>{if(!state)return;state=null;epoch++;
    lifecycle.removeEventListener('pagehide',close);lifecycle.removeEventListener('popstate',close);lifecycle.removeEventListener('pageshow',returning);
    const out=sink;sink=null;out?.(Object.freeze({stage:'closed'}),null);
  };
  const returning=(event:Event)=>{if((event as PageTransitionEvent).persisted)close();};
  function publish(){
    if(!state||!sink)return;
    const token=++epoch,screen=projection(state,token);
    sink(screen,(action)=>{
      if(!state||token!==epoch||!action||typeof action!=='object')return false;
      if(action.kind==='close'){close();return true;}
      const next=transition(state,action);
      if(!next)return false;
      state=next;publish();return true;
    });
  }
  lifecycle.addEventListener('pagehide',close);lifecycle.addEventListener('popstate',close);lifecycle.addEventListener('pageshow',returning);
  try{publish();}catch(e){close();throw e;}
  return Object.freeze({dispose:close});
}
