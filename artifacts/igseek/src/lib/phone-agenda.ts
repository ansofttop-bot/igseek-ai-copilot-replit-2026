import { phoneProposal, type PhoneFrame, type PhoneProposal } from "./phone-apps.ts";

// Forecasts never contain a command, coordinates, a row id or input text.
// Each edge points backwards: the array is a bounded topological ordering.
const actions=["tap","hold","swipe-left","swipe-right","swipe-up","swipe-down","dual"] as const;
type Move=typeof actions[number];
type Node={target:string;action:Move;after:number[];expect:string};
export type Forecast=Node[];
export type Agenda={nodes:Forecast;done:number[];pending:number|null;misses:number};
const fold=(s:string)=>s.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu," ");
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const label=(v:unknown):v is string=>typeof v==="string"&&v.length<=40&&v===v.trim()&&
  /^[\p{L}][\p{L} _-]{1,39}$/u.test(v)&&
  !/^(?:canvas|ok|yes|да|нет)$|send|submit|post|share|buy|order|pay|delete|save|subscribe|password|sign in|login|purchase|accept|allow|confirm|отправ|подел|куп|плат|удал|подпи|сохран|подтверд|разреш|парол|вход/iu.test(v);
const indices=(x:unknown,n:number):x is number[]=>Array.isArray(x)&&x.length<=n&&new Set(x).size===x.length&&
  x.every(i=>Number.isInteger(i)&&i>=0&&i<n);

export function forecast(x:unknown):x is Forecast{
  return Array.isArray(x)&&x.length>=1&&x.length<=6&&x.every((t,i)=>record(t)&&Object.keys(t).length===4&&
    label(t.target)&&label(t.expect)&&fold(t.target)!==fold(t.expect)&&indices(t.after,i)&&actions.some(a=>a===t.action));
}
export function isAgenda(x:unknown):x is Agenda{
  if(!record(x)||Object.keys(x).length!==4||!forecast(x.nodes)||!indices(x.done,x.nodes.length)||
    typeof x.misses!=="number"||!Number.isInteger(x.misses)||x.misses<0||x.misses>1000)return false;
  const {nodes,done,pending}=x;
  const ready=(i:number)=>nodes[i].after.every(j=>done.includes(j));
  return done.every(ready)&&(pending===null||typeof pending==="number"&&Number.isInteger(pending)&&
    pending>=0&&pending<nodes.length&&!done.includes(pending)&&ready(pending));
}
export const planHeader="x-igseek-action-plan";
export function readForecast(headers:Headers):Forecast|undefined {
  const value=headers.get(planHeader);
  if(value&&value.length<=5000)try{
    const nodes:unknown=JSON.parse(decodeURIComponent(value));
    if(forecast(nodes))return nodes;
  }catch{ /* optional, never interpret a malformed forecast */ }
  return undefined;
}

const visible=(s:PhoneFrame,name:string)=>s.rows.filter(r=>fold(r.label)===fold(name));
const ready=(a:Agenda,i:number)=>!a.done.includes(i)&&a.nodes[i].after.every(j=>a.done.includes(j));

function move(p:PhoneProposal):Move|null {
  if(p.op==="tap")return "tap";
  if(p.op!=="gesture")return null;
  if(p.paths.length===2)return "dual";
  const [x,y,u,v]=p.paths[0];
  if(x===u&&y===v)return p.ms<=250?"tap":"hold";
  return Math.abs(u-x)>Math.abs(v-y)?(u<x?"swipe-left":"swipe-right"):(v<y?"swipe-up":"swipe-down");
}

export function startNode(a:Agenda,s:PhoneFrame,p:PhoneProposal):number|null{
  if(!("id" in p))return null;
  const row=s.rows[p.id];
  const i=a.nodes.findIndex((n,i)=>ready(a,i)&&n.action===move(p)&&fold(row.label)===fold(n.target)&&
    visible(s,n.target).length===1&&!visible(s,n.expect).length);
  return i<0?null:i;
}

// Reconcile only with the matching native receipt and a *new* observation.
// A wait may deliver a delayed effect. A blocker can be cleared by a different
// step without losing already verified prerequisites.
export function advance(a:Agenda,before:PhoneFrame,p:PhoneProposal,s:PhoneFrame):Agenda{
  let pending=a.pending;
  if(p.op!=="wait"){
    const last=s.progress?.trail.at(-1);
    if(!("id" in p)||!last||last.op!==p.op||last.id!==p.id||last.outcome!=="accepted"||s.steps!==before.steps+1)
      return {...a,pending:null,misses:a.misses+1};
    pending=startNode(a,before,p);
  }
  if(pending!==null&&visible(s,a.nodes[pending].expect).length===1)
    return {...a,done:[...a.done,pending],pending:null,misses:0};
  return {...a,pending,misses:a.misses+1};
}

// A projection is usable only on a fresh, unambiguous target. On an unexpected
// transition ask for a new observation-based decision instead of replaying.
export function queued(a:Agenda,s:PhoneFrame,goal:string):PhoneProposal|null{
  if(a.misses||a.pending!==null||!a.done.length)return null;
  for(const [i,n] of a.nodes.entries()){
    if(!ready(a,i)||visible(s,n.expect).length)continue;
    const matches=visible(s,n.target);
    if(matches.length!==1||matches[0].checked!==undefined)continue;
    const {box,id}=matches[0];
    if(!box){
      if(n.action==="tap"&&matches[0].actions.includes("tap"))return phoneProposal({op:"tap",id},s,goal);
      continue;
    }
    // Never invent a second contact or a trajectory for a two-finger task.
    if(n.action==="dual")continue;
    const x=Math.floor((box[0]+box[2])/2),y=Math.floor((box[1]+box[3])/2);
    const u=x+(n.action==="swipe-left"?-300:n.action==="swipe-right"?300:0);
    const v=y+(n.action==="swipe-up"?-300:n.action==="swipe-down"?300:0);
    return phoneProposal({op:"gesture",id,ms:n.action==="tap"?90:n.action==="hold"?650:280,paths:[[x,y,u,v]]},s,goal);
  }
  return null;
}

export function endLabel(goal:string):string|undefined{
  return goal.match(/(?:до (?:появления )?(?:надписи|слова|текста|экрана)|пока не (?:увидишь|появится)(?: надпись)?|until (?:you see |the text )?)\s*[«"“]([^»"”]{2,60})[»"”]/iu)?.[1];
}
export function terminal(s:PhoneFrame,goal:string,ids:number[],agenda?:Agenda):boolean {
  const required=endLabel(goal);
  const labels=ids.flatMap(id=>!s.visual||s.rows[id].role==="VisualText"?[fold(s.rows[id].label)]:[]);
  if(!labels.length)return false;
  if(required)return labels.includes(fold(required));
  if(agenda&&agenda.done.length<agenda.nodes.length)return false;
  if(s.visual&&/(?:зачист|побед|выигра|пройди|данж|подземель|dungeon|win\b|clear\b|finish\b|complete\b)/iu.test(goal))
    return labels.some(t=>/^(?:victory|you win|success|(?:level |stage |challenge |dungeon |quest )?complete[d]?|победа|успех|уровень пройден|испытание завершено)[.! ]*$/iu.test(t));
  return true;
}
