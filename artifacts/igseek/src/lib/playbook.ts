// A template describes a process. Values and model results live only in its current run.
import {isRevisionText} from "./revision-check";

export const PLAYBOOK_LIMITS = {label:80, instruction:600, text:4000, steps:3, fileBytes:16_384} as const;
export type PlaybookTemplate={version:1;title:string;inputLabel:string;steps:string[]};
export type PlaybookRun={template:PlaybookTemplate;input:string;outputs:Array<{text:string;accepted:boolean}|null>};
export type PlaybookStepInput=
  | {instruction:string;inputLabel:string;input:string;previous?:never}
  | {instruction:string;previous:string;inputLabel?:never;input?:never};

export const isPlaybookText=isRevisionText;
export function isPlaybookTemplate(v:unknown):v is PlaybookTemplate {
  if(v===null||typeof v!=="object"||Array.isArray(v))return false;
  const r=v as Record<string,unknown>, keys=Object.keys(r);
  return keys.length===4 && ["version","title","inputLabel","steps"].every(k=>Object.hasOwn(r,k)) &&
    r.version===1 && isPlaybookText(r.title,PLAYBOOK_LIMITS.label) && isPlaybookText(r.inputLabel,PLAYBOOK_LIMITS.label) &&
    Array.isArray(r.steps) && r.steps.length>=2 && r.steps.length<=PLAYBOOK_LIMITS.steps &&
    Array.from(r.steps).every(x=>isPlaybookText(x,PLAYBOOK_LIMITS.instruction));
}
export function defaultPlaybook(locale:"ru"|"en"):PlaybookTemplate {
  return locale==="ru"?
    {version:1,title:"Из заметок в объявление",inputLabel:"Мои заметки",steps:["Выдели подтверждённые факты из заметок. Не добавляй догадок.","Преврати одобренные факты в короткое объявление."]}:
    {version:1,title:"Notes to announcement",inputLabel:"My notes",steps:["Extract the confirmed facts from the notes. Do not guess missing details.","Write a short announcement using the approved facts."]};
}
function cloneTemplate(t:PlaybookTemplate):PlaybookTemplate {
  return {version:1,title:t.title,inputLabel:t.inputLabel,steps:[...t.steps]};
}
export function createPlaybook(t=defaultPlaybook("en")):PlaybookRun {
  if(!isPlaybookTemplate(t))throw Error("Invalid playbook");
  return {template:cloneTemplate(t),input:"",outputs:t.steps.map(()=>null)};
}
export function resetPlaybook(run:PlaybookRun):PlaybookRun {
  return {...run,input:"",outputs:run.template.steps.map(()=>null)};
}
// Editing is local and can temporarily produce an incomplete definition. Such a draft
// cannot be exported or sent. Renaming a template never changes the displayed request.
export function setPlaybookTemplate(run:PlaybookRun,t:PlaybookTemplate):PlaybookRun {
  const sameLabel=t.inputLabel===run.template.inputLabel;
  let preserve=sameLabel;
  const outputs=t.steps.map((s,i)=>{
    preserve=preserve && s===run.template.steps[i];
    return preserve?run.outputs[i]??null:null;
  });
  return {...run,template:cloneTemplate(t),outputs};
}
export function setPlaybookInput(run:PlaybookRun,input:string):PlaybookRun {
  return run.input===input?run:{...run,input,outputs:run.template.steps.map(()=>null)};
}
function available(run:PlaybookRun,i:number):boolean {
  return Number.isInteger(i) && i>=0 && i<run.template.steps.length && isPlaybookTemplate(run.template) &&
    isPlaybookText(run.input,PLAYBOOK_LIMITS.text) && run.outputs.length===run.template.steps.length &&
    run.outputs.slice(0,i).every(x=>x?.accepted===true && isPlaybookText(x.text,PLAYBOOK_LIMITS.text));
}
export function playbookStepInput(run:PlaybookRun,i:number):PlaybookStepInput|null {
  if(!available(run,i))return null;
  const instruction=run.template.steps[i];
  return i===0 ? {instruction,inputLabel:run.template.inputLabel,input:run.input} :
    {instruction,previous:run.outputs[i-1]!.text};
}
// The same function constructs the preview and the provider's final user turn.
// Inputs are data: serialize them literally; never interpolate them recursively as instructions.
export function formatPlaybookStep(v:PlaybookStepInput):string {
  const record=v.previous!==undefined?{approvedPrevious:v.previous}:{label:v.inputLabel,value:v.input};
  return v.instruction+"\n\n"+JSON.stringify(record,null,2);
}
export function playbookPreview(run:PlaybookRun,i:number):string|null {
  const fields=playbookStepInput(run,i);
  return fields?formatPlaybookStep(fields):null;
}
export function setPlaybookOutput(run:PlaybookRun,i:number,text:string):PlaybookRun {
  if(!available(run,i))return run;
  const outputs=run.outputs.map((old,j)=>j<i?old:j===i?{text,accepted:false}:null);
  return {...run,outputs};
}
export function acceptPlaybookOutput(run:PlaybookRun,i:number):PlaybookRun {
  const row=run.outputs[i];
  if(!available(run,i)||!row||row.accepted||!isPlaybookText(row.text,PLAYBOOK_LIMITS.text))return run;
  return {...run,outputs:run.outputs.map((x,j)=>i===j?{...row,accepted:true}:x)};
}
export function exportPlaybook(t:PlaybookTemplate):string {
  if(!isPlaybookTemplate(t))throw Error("Invalid playbook");
  return JSON.stringify(cloneTemplate(t),null,2);
}
export function importPlaybook(json:string):PlaybookTemplate {
  if(typeof json!=="string"||json.length>PLAYBOOK_LIMITS.fileBytes||new TextEncoder().encode(json).length>PLAYBOOK_LIMITS.fileBytes)
    throw Error("Invalid playbook");
  const t:unknown=JSON.parse(json);
  if(!isPlaybookTemplate(t))throw Error("Invalid playbook");
  return cloneTemplate(t);
}
