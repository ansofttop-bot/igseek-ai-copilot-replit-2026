/** A small, declarative, local-only tool. No executable model output. */
export const MICRO_TOOL_LANGUAGE = "igseek_microtool" as const;
export const MICRO_LIMITS = Object.freeze({json:16000,fields:8,outputs:4,nodes:80,depth:8,input:1e9,result:1e12,rows:100,cell:500});
type Bin = "add" | "sub" | "mul" | "div" | "min" | "max" | "pow";
type Un = "abs" | "ceil" | "floor" | "round" | "sqrt" | "percent";
export type MicroExpr =
  | {op:"ref";id:string}
  | {op:"number";value:number}
  | {op:Bin;args:readonly [MicroExpr,MicroExpr]}
  | {op:Un;args:readonly [MicroExpr]};
export type MicroNumberField = Readonly<{id:string;label:string;unit:string;initial:number|null;min:number|null;max:number|null}>;
export type MicroFormField = Readonly<{id:string;label:string;kind:"text"|"email"|"number"|"checkbox";required:boolean}>;
type Base = Readonly<{title:string;description:string}>;
export type MicroCalculator = Base & Readonly<{kind:"calculator";fields:readonly MicroNumberField[];outputs:readonly Readonly<{label:string;unit:string;expr:MicroExpr;digits:number}>[];followUp?:MicroForm}>;
export type MicroForm = Base & Readonly<{kind:"form";fields:readonly MicroFormField[];submitLabel:string}>;
export type MicroTool = MicroCalculator | MicroForm;
const idOk = (id:unknown):id is string => typeof id==="string" && /^[a-z][a-z0-9_]{0,20}$/.test(id) && !["constructor","prototype","tostring","valueof"].includes(id);
function plain(value:unknown, max:number, empty=false):value is string {
  return typeof value==="string" && value.trim()===value && (empty||!!value.length) && value.length<=max && !/[<>\p{Cc}\p{Cf}\p{Surrogate}]/u.test(value);
}
const finite=(value:unknown,max=MICRO_LIMITS.input):value is number=>typeof value==="number"&&Number.isFinite(value)&&Math.abs(value)<=max;
const exact=(value:unknown,keys:readonly string[]):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const binary:readonly string[]=["add","sub","mul","div","min","max","pow"];
const unary:readonly string[]=["abs","ceil","floor","round","sqrt","percent"];

export function parseMicroTool(raw:unknown):MicroTool|null {
  try {
    if(typeof raw==="string"){
      if(!raw.trim()||raw.length>MICRO_LIMITS.json)return null;
      raw=JSON.parse(raw);
    }else if(JSON.stringify(raw)?.length>MICRO_LIMITS.json)return null;
    if(!raw||typeof raw!=="object")return null;
    const r=raw as Record<string,unknown>;
    if(!plain(r.title,96)||!plain(r.description,260,true)||!Array.isArray(r.fields)||r.fields.length<1||r.fields.length>MICRO_LIMITS.fields)return null;
    const ids=new Set<string>(),labels=new Set<string>();
    const fieldOK=(f:Record<string,unknown>)=>idOk(f.id)&&!ids.has(f.id)&&plain(f.label,80)&&!labels.has(f.label);
    if(r.kind==="calculator"){
      if(!(exact(r,["kind","title","description","fields","outputs"])||exact(r,["kind","title","description","fields","outputs","followUp"]))||!Array.isArray(r.outputs)||!r.outputs.length||r.outputs.length>MICRO_LIMITS.outputs)return null;
      const fields:MicroNumberField[]=[];
      for(const f of r.fields){
        if(!exact(f,["id","label","unit","initial","min","max"])||!fieldOK(f)||!plain(f.unit,24,true))return null;
        const {id,label,unit,initial,min,max}=f as unknown as MicroNumberField;
        if(![initial,min,max].every(x=>x===null||finite(x))||min!==null&&max!==null&&min>max||
          initial!==null&&(min!==null&&initial<min||max!==null&&initial>max))return null;
        fields.push(Object.freeze({id,label,unit,initial,min,max}));ids.add(id);labels.add(label);
      }
      let nodes=0;
      const used=new Set<string>();
      function expr(v:unknown,depth:number,refs:Set<string>):MicroExpr|null{
        if(++nodes>MICRO_LIMITS.nodes||depth>MICRO_LIMITS.depth||!v||typeof v!=="object")return null;
        const t=v as Record<string,unknown>;
        if(t.op==="ref"){
          if(!exact(t,["op","id"])||!idOk(t.id)||!ids.has(t.id))return null;
          refs.add(t.id);used.add(t.id);
          return Object.freeze({op:"ref",id:t.id});
        }
        if(t.op==="number"){
          return exact(t,["op","value"])&&finite(t.value)?Object.freeze({op:"number",value:t.value}):null;
        }
        if(!exact(t,["op","args"])||typeof t.op!=="string"||!Array.isArray(t.args))return null;
        if(unary.includes(t.op)&&t.args.length===1){
          const a=expr(t.args[0],depth+1,refs);
          return a?Object.freeze({op:t.op as Un,args:Object.freeze([a] as const)}):null;
        }
        if(binary.includes(t.op)&&t.args.length===2){
          const a=expr(t.args[0],depth+1,refs),b=expr(t.args[1],depth+1,refs);
          return a&&b?Object.freeze({op:t.op as Bin,args:Object.freeze([a,b] as const)}):null;
        }
        return null;
      }
      const outputs:MicroCalculator["outputs"][number][]=[], outputLabels=new Set<string>();
      for(const out of r.outputs){
        if(!exact(out,["label","unit","expr","digits"])||!plain(out.label,80)||outputLabels.has(out.label)||!plain(out.unit,24,true)||typeof out.digits!=="number"||!Number.isInteger(out.digits)||out.digits<0||out.digits>6)return null;
        const refs=new Set<string>(),tree=expr(out.expr,1,refs);
        if(!tree||!refs.size)return null;
        outputLabels.add(out.label);
        outputs.push(Object.freeze({label:out.label,unit:out.unit,expr:tree,digits:out.digits}));
      }
      if(used.size!==ids.size)return null;
      let followUp:MicroForm|undefined;
      if(Object.hasOwn(r,"followUp")){
        if((r.followUp as Record<string,unknown>|null)?.kind!=="form")return null;
        const parsed=parseMicroTool(r.followUp);if(!parsed||parsed.kind!=="form")return null;
        followUp=parsed;
      }
      return Object.freeze({kind:"calculator",title:r.title,description:r.description,fields:Object.freeze(fields),outputs:Object.freeze(outputs),...(followUp?{followUp}:{})});
    }
    if(r.kind==="form"){
      if(!exact(r,["kind","title","description","fields","submitLabel"])||!plain(r.submitLabel,44))return null;
      const fields:MicroFormField[]=[];
      for(const f of r.fields){
        if(!exact(f,["id","label","kind","required"])||!fieldOK(f)||typeof f.kind!=="string"||!["text","email","number","checkbox"].includes(f.kind)||typeof f.required!=="boolean")return null;
        const {id,label,kind,required}=f as unknown as MicroFormField;
        fields.push(Object.freeze({id,label,kind,required}));ids.add(id);labels.add(label);
      }
      return Object.freeze({kind:"form",title:r.title,description:r.description,submitLabel:r.submitLabel,fields:Object.freeze(fields)});
    }
  }catch{/* malformed data or cyclic/unserializable payload */}
  return null;
}
export const MICRO_TOOL_PROMPT = [
  "For a simple interactive calculator or local data-entry mini-form, output precisely ONE JSON object following one of the schemas below. Never output code, HTML, URLs, destinations, scripts, extra keys, markdown or remote actions.",
  'Calculator example: {"kind":"calculator","title":"Floor tile calculator","description":"Area including waste","fields":[{"id":"length","label":"Length","unit":"m","initial":4,"min":0,"max":null},{"id":"width","label":"Width","unit":"m","initial":3,"min":0,"max":null},{"id":"waste","label":"Waste","unit":"%","initial":10,"min":0,"max":100}],"outputs":[{"label":"Area to buy","unit":"m²","digits":2,"expr":{"op":"mul","args":[{"op":"mul","args":[{"op":"ref","id":"length"},{"op":"ref","id":"width"}]},{"op":"add","args":[{"op":"number","value":1},{"op":"percent","args":[{"op":"ref","id":"waste"}]}]}]}}]}',
  'Local mini-form example: {"kind":"form","title":"Feedback","description":"Collect answers locally for export","fields":[{"id":"comment","label":"Comment","kind":"text","required":true},{"id":"contact","label":"Email","kind":"email","required":false}],"submitLabel":"Add response"}',
  "Write title, labels, units and description in the user's language. 1–8 distinct fields; ASCII lowercase id begins with a letter, length ≤21. Calculator: every field has unit (or empty), initial/min/max (finite numbers bounded by ±1 billion, or null). Use null for unknown inputs; do not invent facts or silently supply missing costs. 1–4 results, each depends on at least one editable field, all fields used. digits 0–6. Tree nodes: ref{id}, number{value}, binary add/sub/mul/div/min/max/pow(args:[a,b]), unary abs/ceil/floor/round/sqrt/percent(args:[a]); percent divides by 100. Maximum 80 AST nodes total, depth 8, bounded finite math. Use correct units and rounding. Label any explicit constant or assumption in description.",
  "For a calculator with an explicitly requested application/lead form, attach an optional followUp object of exactly the standalone form schema to the calculator. Forms only for explicit form/survey/data-entry requests. Each field kind text/email/number/checkbox, required boolean. Forms have NO external submission, analytics trackers, destinations, account login or network. Never request passwords, secrets, payment details or highly sensitive personal data. Clear user-facing design and local records only. For complex apps/backend/website systems use the normal response instead; do not force a micro-tool or promise hosting.",
].join("\n");

export type MicroFailure="missing"|"invalid"|"division"|"domain"|"limit";
export type MicroValue={ok:true;value:number}|{ok:false;reason:MicroFailure};
export type MicroRawValues=Readonly<Record<string,string|boolean>>;
export function initialMicroValues(tool:MicroTool):Record<string,string|boolean>{
  return Object.fromEntries(tool.fields.map(f=>[f.id,tool.kind==="calculator"?((f as MicroNumberField).initial?.toString()??""):((f as MicroFormField).kind==="checkbox"?false:"")]));
}
export function numericMicroValue(raw:unknown,min:number|null,max:number|null):MicroValue {
  if(typeof raw==="string"&&!raw.trim())return {ok:false,reason:"missing"};
  if(typeof raw!=="string"||!/^[-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][-+]?\d+)?$/.test(raw.trim()))return {ok:false,reason:"invalid"};
  const value=Number(raw.trim().replace(",","."));
  if(!finite(value)||min!==null&&value<min||max!==null&&value>max)return {ok:false,reason:"invalid"};
  return {ok:true,value};
}
/** Every intermediate value is bounded; never return Infinity or NaN. */
export function calculateMicroTool(tool:MicroCalculator,values:MicroRawValues):MicroValue[]{
  const fields=new Map(tool.fields.map(f=>[f.id,numericMicroValue(values[f.id],f.min,f.max)]));
  const fail=(reason:MicroFailure):MicroValue=>({ok:false,reason});
  const bounded=(value:number):MicroValue=>Number.isFinite(value)?Math.abs(value)<=MICRO_LIMITS.result?{ok:true,value:Object.is(value,-0)?0:value}:fail("limit"):fail("domain");
  const walk=(x:MicroExpr):MicroValue=>{
    if(x.op==="ref")return fields.get(x.id)??fail("invalid");
    if(x.op==="number")return bounded(x.value);
    const a=walk(x.args[0]);if(!a.ok)return a;
    const v=a.value;
    if(x.args.length===1){
      switch(x.op){
        case "abs":return bounded(Math.abs(v));
        case "ceil":return bounded(Math.ceil(v));
        case "floor":return bounded(Math.floor(v));
        case "round":return bounded(Math.round(v));
        case "sqrt":return v<0?fail("domain"):bounded(Math.sqrt(v));
        case "percent":return bounded(v/100);
      }
    }
    if(x.args.length!==2)return fail("invalid");
    const b=walk(x.args[1]);if(!b.ok)return b;const n=b.value;
    switch(x.op){
      case "add":return bounded(v+n);case "sub":return bounded(v-n);case "mul":return bounded(v*n);
      case "div":return n===0?fail("division"):bounded(v/n);
      case "min":return bounded(Math.min(v,n));case "max":return bounded(Math.max(v,n));
      case "pow":return Math.abs(n)>12?fail("limit"):bounded(Math.pow(v,n));
      default:return fail("invalid");
    }
  };
  return tool.outputs.map(o=>walk(o.expr));
}
export type MicroRecord=Record<string,string|number|boolean>;
export function validateMicroRecord(tool:MicroForm,values:MicroRawValues):{ok:true;record:MicroRecord}|{ok:false;field:string;reason:"missing"|"invalid"}{
  const record=Object.create(null) as MicroRecord;
  for(const f of tool.fields){
    const value=values[f.id];
    if(f.kind==="checkbox"){
      if(typeof value!=="boolean")return {ok:false,field:f.id,reason:"invalid"};
      if(f.required&&!value)return {ok:false,field:f.id,reason:"missing"};
      record[f.id]=value;
    }else{
      if(typeof value!=="string"||value.length>MICRO_LIMITS.cell||/[\p{Cc}\p{Cf}\p{Surrogate}]/u.test(value))return {ok:false,field:f.id,reason:"invalid"};
      const s=value.trim();
      if(f.required&&!s)return {ok:false,field:f.id,reason:"missing"};
      if(f.kind==="email"&&s&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))return {ok:false,field:f.id,reason:"invalid"};
      if(f.kind==="number"&&s){
        const n=numericMicroValue(s,null,null);if(!n.ok)return {ok:false,field:f.id,reason:"invalid"};record[f.id]=n.value;
      }else record[f.id]=s;
    }
  }
  return {ok:true,record};
}
export function microRecordsJson(tool:MicroForm,rows:readonly MicroRecord[]):string{
  return JSON.stringify({title:tool.title,fields:tool.fields.map(f=>({id:f.id,label:f.label,kind:f.kind})),records:rows},null,2);
}
export function complexProjectIntent(text:string):boolean{
  return /(?:созда(?:й|ть|йте)|сдела(?:й|ть|йте)|разработа(?:й|ть|йте)|постро(?:й|ить)|нуж(?:ен|на|но|ны)|хочу|build|develop|create|implement|\bneed\b|\bwant\b)/iu.test(text)&&
    /(?:\b(?:full[- ]stack|production[- ]ready|crm|erp|e-commerce|backend|database|authentication|multi[- ]user application|real payment(?:s)?)\b|(?:полноценн\p{L}*\s+(?:веб[- ]?сайт|сайт|приложени|магазин)|интернет[- ]магазин|личн\p{L}*\s+кабинет|регистраци\p{L}*\s+пользовател|баз\p{L}*\s+данных|бэкэнд|бэкенд|реальн\p{L}*\s+плат[её]ж))/iu.test(text);
}

export type MicroSubmission={data:MicroRecord;calculation?:{inputs:Record<string,string|boolean>;results:Record<string,number>}};
export function microSubmission(tool:MicroTool,values:MicroRawValues,formValues:MicroRawValues):{ok:true;submission:MicroSubmission}|{ok:false;field?:string;reason:"missing"|"invalid"}{
  const form=tool.kind==="form"?tool:tool.followUp;
  if(!form)return {ok:false,reason:"invalid"};
  const valid=validateMicroRecord(form,formValues);
  if(!valid.ok)return valid;
  if(tool.kind==="form")return {ok:true,submission:{data:valid.record}};
  const results=calculateMicroTool(tool,values);
  if(results.some(r=>!r.ok))return {ok:false,reason:"invalid"};
  return {ok:true,submission:{data:valid.record,calculation:{inputs:Object.fromEntries(tool.fields.map(f=>[f.id,values[f.id]])),
    results:Object.fromEntries(tool.outputs.map((o,i)=>[o.label,(results[i] as {ok:true;value:number}).value]))}}};
}
export function microSubmissionsJson(tool:MicroTool,rows:readonly MicroSubmission[]):string{
  const form=tool.kind==="form"?tool:tool.followUp;
  return JSON.stringify({title:tool.title,fields:form?.fields.map(f=>({id:f.id,label:f.label,kind:f.kind}))??[],records:rows},null,2);
}

/** Separate owner-entered configuration. Never read a recipient from model JSON. */
export function validMicroRecipient(raw:unknown):raw is string{
  return typeof raw==="string"&&raw.length<=254&&/^[a-z0-9._+-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,62}\.)+[a-z0-9]{2,63}$/i.test(raw);
}
export function microMailDraft(recipient:unknown,submission:MicroSubmission):string|null{
  if(!validMicroRecipient(recipient))return null;
  try{
    const body=JSON.stringify(submission,null,2);
    const uri="mailto:"+recipient+"?subject="+encodeURIComponent("IGseek – Application")+"&body="+encodeURIComponent(body);
    return uri.length<=10000?uri:null;
  }catch{return null;}
}

/* This static JS renderer uses the same bounded operations, not generated
 * executable text. User/model strings enter the document only as JSON and
 * textContent. No network, external libraries, cookies or persistence. */
const standaloneRuntime = String.raw`
(() => {
"use strict";
const t=JSON.parse(document.getElementById("spec").textContent),ru=document.documentElement.lang==="ru";
const config=JSON.parse(document.getElementById("config").textContent);
const L=(r,e)=>ru?r:e,root=document.getElementById("app"),values=Object.create(null),formValues=Object.create(null);
const fields=t.kind==="calculator"?t.fields:[],form=t.kind==="form"?t:t.followUp;
const rows=[];let changes=0,results=[];
function node(tag,text,parent,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;if(parent)parent.append(n);return n}
function err(reason){return {ok:false,reason}}
function bound(v){return Number.isFinite(v)?Math.abs(v)<=1e12?{ok:true,value:Object.is(v,-0)?0:v}:err("limit"):err("domain")}
function number(raw,min,max){
 if(typeof raw==="string"&&!raw.trim())return err("missing");
 if(typeof raw!=="string"||!/^[-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][-+]?\d+)?$/.test(raw.trim()))return err("invalid");
 const v=Number(raw.trim().replace(",","."));
 return Number.isFinite(v)&&Math.abs(v)<=1e9&&(min===null||v>=min)&&(max===null||v<=max)?{ok:true,value:v}:err("invalid");
}
function calc(x){
 if(x.op==="ref"){const f=fields.find(f=>f.id===x.id);return f?number(values[f.id],f.min,f.max):err("invalid")}
 if(x.op==="number")return bound(x.value);
 const a=calc(x.args[0]);if(!a.ok)return a;const v=a.value;
 if(x.args.length===1){switch(x.op){case"abs":return bound(Math.abs(v));case"ceil":return bound(Math.ceil(v));case"floor":return bound(Math.floor(v));case"round":return bound(Math.round(v));case"sqrt":return v<0?err("domain"):bound(Math.sqrt(v));case"percent":return bound(v/100)}}
 const b=calc(x.args[1]);if(!b.ok)return b;const n=b.value;
 switch(x.op){case"add":return bound(v+n);case"sub":return bound(v-n);case"mul":return bound(v*n);case"div":return n===0?err("division"):bound(v/n);case"min":return bound(Math.min(v,n));case"max":return bound(Math.max(v,n));case"pow":return Math.abs(n)>12?err("limit"):bound(Math.pow(v,n));default:return err("invalid")}
}
const reasons={missing:L("Заполните поля","Enter values"),invalid:L("Проверьте значения","Check values"),division:L("Деление на ноль","Division by zero"),domain:L("Недопустимый расчёт","Invalid calculation"),limit:L("Превышен предел","Value out of range")};
node("h1",t.title,root);if(t.description)node("p",t.description,root,"muted");
const area=node("div",undefined,root,"fields"),out=node("div",undefined,root,"outputs");
out.setAttribute("aria-live","polite");const feedback=node("p","",root,"muted");feedback.setAttribute("role","status");
const bottom=node("p","",root,"muted");
function analytics(){bottom.textContent=L("Локальная статистика (до закрытия): правки ","Local session analytics: edits ")+changes+(form?L(" · записи "," · records ")+rows.length:"")}
function calculate(){
 out.replaceChildren();
 results=t.kind==="calculator"?t.outputs.map(o=>calc(o.expr)):[];
 if(t.kind==="calculator")t.outputs.forEach((o,i)=>{
   const item=node("div",undefined,out,"result");node("span",o.label,item,"muted");
   const r=results[i],summary=r.ok?new Intl.NumberFormat(ru?"ru":"en",{maximumFractionDigits:o.digits}).format(r.value)+(o.unit?" "+o.unit:""):reasons[r.reason];
   node("strong",summary,item);
 });analytics();
}
function fieldInput(parent,f,mode){
 const label=node("label",f.label+(f.unit?" · "+f.unit:"")+(f.required?" *":""),parent);
 const input=node("input",undefined,label);
 input.type=f.kind==="checkbox"?"checkbox":f.kind==="email"?"email":"text";
 if(mode==="calc"||f.kind==="number")input.inputMode="decimal";
 input.maxLength=mode==="calc"?64:500;
 const dict=mode==="calc"?values:formValues;
 dict[f.id]=mode==="calc"?(f.initial===null?"":String(f.initial)):f.kind==="checkbox"?false:"";
 if(input.type==="checkbox")input.checked=dict[f.id];else input.value=dict[f.id];
 input.addEventListener("input",()=>{dict[f.id]=input.type==="checkbox"?input.checked:input.value;changes++;feedback.textContent="";calculate();});
 return input;
}
fields.forEach(f=>fieldInput(area,f,"calc"));calculate();
if(form){
 if(t.kind==="calculator"){node("h2",form.title,root);if(form.description)node("p",form.description,root,"muted");}
 const box=node("div",undefined,root,"fields");
 const controls=form.fields.map(f=>fieldInput(box,f,"form"));
 node("p",L("Данные остаются в этой вкладке. Ничего не отправляется. Для настоящих заявок нужен подключённый и проверенный сервер.","Entries remain in this session. Nothing is sent. Live lead delivery requires a connected, verified backend."),root,"muted");
 const actions=node("div",undefined,root,"actions");
 const submit=node("button",form.submitLabel+L(" локально"," locally"),actions);submit.type="button";
 const exportButton=node("button",L("Скачать записи","Download entries"),actions);exportButton.type="button";exportButton.disabled=true;
 const clear=node("button",L("Очистить записи","Clear entries"),actions);clear.type="button";clear.disabled=true;
 const mailBox=node("div",undefined,root);
 const updateMail=()=>{
   mailBox.replaceChildren();
   if(!config.recipient||!rows.length)return;
   const uri="mailto:"+config.recipient+"?subject="+encodeURIComponent("IGseek – Application")+"&body="+encodeURIComponent(JSON.stringify(rows[rows.length-1],null,2));
   node("p",L("Получатель черновика: ","Draft recipient: ")+config.recipient,mailBox,"muted");
   if(uri.length>10000){node("p",L("Запись слишком длинная для письма. Скачайте данные.","Entry is too long for a draft. Download the data instead."),mailBox,"muted");return;}
   const link=node("a",L("Открыть черновик письма","Open email draft"),mailBox);link.href=uri;
   node("p",L("Последняя запись будет вставлена в черновик. Отправьте его самостоятельно в почтовом приложении.","The latest entry is inserted into a draft. Send it yourself in your email app."),mailBox,"muted");
 };
 function validate(){
   const data=Object.create(null);
   for(let i=0;i<form.fields.length;i++){
    const f=form.fields[i],raw=formValues[f.id];
    let invalid=false,s=typeof raw==="string"?raw.trim():"";
    if(f.kind==="checkbox"){invalid=typeof raw!=="boolean"||(f.required&&!raw);data[f.id]=raw}
    else{
     invalid=typeof raw!=="string"||raw.length>500||/[\p{Cc}\p{Cf}\p{Surrogate}]/u.test(raw)||(f.required&&!s)||(f.kind==="email"&&s&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
     if(f.kind==="number"&&s){const n=number(s,null,null);invalid=invalid||!n.ok;data[f.id]=n.ok?n.value:""}else data[f.id]=s;
    }
    if(invalid){controls[i].focus();feedback.textContent=L("Проверьте поле: ","Check field: ")+f.label;return null}
   }
   return data;
 }
 submit.addEventListener("click",()=>{
   if(rows.length>=100){feedback.textContent=L("Лимит 100 записей. Скачайте данные и очистите список.","100 entry limit. Download and clear entries.");return}
   const data=validate();if(!data)return;
   if(results.some(r=>!r.ok)){feedback.textContent=L("Сначала завершите корректный расчёт.","Complete a valid calculation first.");return}
   const entry={data};
   if(t.kind==="calculator")entry.calculation={inputs:{...values},results:Object.fromEntries(t.outputs.map((o,i)=>[o.label,results[i].value]))};
   rows.push(entry);exportButton.disabled=false;clear.disabled=false;
   controls.forEach((c,i)=>{const f=form.fields[i];formValues[f.id]=f.kind==="checkbox"?false:"";if(f.kind==="checkbox")c.checked=false;else c.value=""});
   feedback.textContent=L("Запись добавлена локально. Не отправлена.","Entry added locally. Not sent.");analytics();updateMail();
 });
 exportButton.addEventListener("click",()=>{
   if(!rows.length)return;
   const content=JSON.stringify({title:t.title,fields:form.fields.map(f=>({id:f.id,label:f.label,kind:f.kind})),records:rows},null,2);
   const url=URL.createObjectURL(new Blob([content],{type:"application/json"})),a=node("a",undefined,document.body);
   a.href=url;a.download="igseek-entries.json";a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
 });
 clear.addEventListener("click",()=>{rows.length=0;exportButton.disabled=true;clear.disabled=true;feedback.textContent=L("Записи удалены из этой вкладки.","Entries cleared from this session.");analytics();updateMail()});
}
analytics();
})();
`;
const standaloneStyle=`
:root{color-scheme:light dark;font:16px/1.45 system-ui,sans-serif}
*{box-sizing:border-box}body{margin:0;padding:16px;background:Canvas;color:CanvasText}
h1{font-size:clamp(20px,5vw,25px);margin:0;overflow-wrap:anywhere}h2{font-size:18px;margin:16px 0 6px}
p{margin:8px 0;overflow-wrap:anywhere}.muted{opacity:.78;font-size:.875rem}
.fields,.outputs,.actions{display:flex;gap:12px;flex-wrap:wrap;margin:12px 0}.fields label{flex:1 1 155px;min-width:0;font-size:.875rem;overflow-wrap:anywhere}
input{display:block;width:100%;margin-top:5px;border:1px solid GrayText;border-radius:8px;background:Canvas;color:CanvasText;padding:10px;font:inherit;min-height:44px}
input[type=checkbox]{width:24px;min-height:24px}button{font:inherit;min-height:44px;border:1px solid GrayText;border-radius:8px;padding:8px 12px;color:CanvasText;background:Canvas;cursor:pointer;overflow-wrap:anywhere}button:disabled{opacity:.45}
.result{flex:1 1 140px;border:1px solid GrayText;border-radius:10px;padding:12px;min-width:0;overflow-wrap:anywhere}.result strong{display:block;font-size:1.5rem;line-height:1.2;margin-top:6px;overflow-wrap:anywhere}
:focus-visible{outline:2px solid Highlight;outline-offset:2px}
`;
const safeJson=(data:unknown)=>JSON.stringify(data).replace(/[<>&\u2028\u2029]/g,ch=>"\\u"+ch.charCodeAt(0).toString(16).padStart(4,"0"));
const attr=(s:string)=>s.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\r/g,"&#13;").replace(/\n/g,"&#10;");
export function buildMicroToolHtml(raw:unknown,ru=false,recipient?:string):string|null{
  const t=parseMicroTool(raw);if(!t)return null;
  const config={recipient:(t.kind==="form"||t.followUp)&&validMicroRecipient(recipient)?recipient:""};
  return '<!doctype html><html lang="'+(ru?"ru":"en")+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; connect-src \'none\'; form-action \'none\'; base-uri \'none\'"><title>IGseek Micro-tool</title><style>'+standaloneStyle+'</style><main id="app"></main><script type="application/json" id="spec">'+safeJson(t)+'</script><script type="application/json" id="config">'+safeJson(config)+'</script><script>'+standaloneRuntime+'</script></html>';
}
export function buildMicroToolEmbed(raw:unknown,ru=false,recipient?:string):string|null{
  const html=buildMicroToolHtml(raw,ru,recipient);if(!html)return null;
  const tool=parseMicroTool(raw)!;
  // Fixed initial height with a scrollable frame; host may adjust height.
  const height=Math.min(1100,Math.max(400,tool.kind==="calculator"?350+tool.fields.length*35+(tool.followUp?350+tool.followUp.fields.length*40:0):330+tool.fields.length*55));
  const mail=(tool.kind==="form"||tool.followUp)&&validMicroRecipient(recipient)?" allow-top-navigation-to-custom-protocols":"";
  return '<iframe title="'+(ru?"Микроинструмент IGseek":"IGseek Micro-tool")+'" sandbox="allow-scripts allow-downloads'+mail+'" referrerpolicy="no-referrer" loading="lazy" style="border:0;width:100%;height:'+height+'px" srcdoc="'+attr(html)+'"></iframe>';
}
