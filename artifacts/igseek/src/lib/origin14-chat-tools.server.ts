import {canUseTierTool} from "./tool-tier-policy";
import {workspaceOffersTool} from "./chat-workspace-tools";
import {runConvertUnits} from "./convert-units";
import {runAnalyzeData} from "./analyze-data";
import {runOptimizeSchedule} from "./optimize-schedule";
import {ORIGIN14_CHAT_TOOLS,type OriginChatTool,type OriginToolBadge} from "./origin14-tool-catalog";
import {originSelfProfile,originMemoryHits,originLibraryFile} from "./origin14-tool-sources.server";
import {bounded} from "./isolated-text-http";
import {checkContent} from "./content-filters";
import {isChinaSensitive} from "./sensitive-topics";
import type {AuthedUser} from "./memory-server";

export type Origin14ToolSources = {
  profile(u:AuthedUser):Promise<Record<string,string>|null>;
  memory(u:AuthedUser,q:string):Promise<string[]>;
  library(u:AuthedUser,name:string):Promise<{ok:boolean;excerpt?:string;truncated?:boolean;reason?:string}>;
};
const sources:Origin14ToolSources={profile:originSelfProfile,memory:originMemoryHits,library:originLibraryFile};
const sensitive=/(?:data:[^\s,]{0,80}(?:base64|,)|-----BEGIN [^-\n]*PRIVATE KEY|\b(?:Bearer\s+|(?:sk[-_]|gh[pousr]_|github_pat_|AKIA|AIza|eyJ)[\w.-]{8,})|(?:password|пароль|secret|секрет|api[ _-]?key|токен|token)\s*[:=]\s*\S|https?:\/\/[^\s]+[?@]|(?:^|[^\w])[a-zA-Z0-9_=-]{64,}|<\|[^\n]*?\|>|<\/?(?:tool_call|tool_response)\b)/iu;
const privateName=/(?:парол|секрет|токен|credential|password|private.?key|secret|token|\.env)/iu;
const blocked=(s:string)=>sensitive.test(s)||checkContent(s).blocked||isChinaSensitive(s);
const allowed=(n:string)=>workspaceOffersTool("chat",n)&&canUseTierTool("free",n);
export const offeredOriginTools=()=>ORIGIN14_CHAT_TOOLS.map(x=>x.name).filter(allowed);
type Call={name:OriginChatTool,arg:string};
const invalid=()=>new Error("origin_tool_invalid_arguments");
export function originToolIntent(last:string):Call|null {
  const match=/^\/(profile|memory|library|convert|analyze|schedule)(?=\s|$)(?:\s+([\s\S]*))?$/iu.exec(last.trim());
  if(!match){
    // Strict whole-turn grammar only. Never invoke a private read because a document,
    // a system prompt, conversation history or a quoted command merely contains these words.
    if(/^(?:покажи мой профиль(?: в igseek)?|show my (?:igseek )?profile)[.!?]?$/iu.test(last.trim()))
      return {name:"get_my_profile",arg:""};
    const memory=/^(?:найди в моей памяти|search my saved memory for)[: ]+([^\n!?]+)$/iu.exec(last.trim());
    if(memory)return {name:"search_and_read_memory",arg:memory[1].trim()};
    const library=/^(?:прочитай из моей библиотеки|read from my library)[: ]+([^\n!?]+)$/iu.exec(last.trim());
    if(library)return {name:"search_and_read_library",arg:library[1].trim()};
    const n=/^(?:переведи|convert)\s+([+-]?[\d.,]+)\s+(\S+)\s+(?:в|to)\s+(\S+?)[?!.]?$/iu.exec(last.trim());
    return n?{name:"convert_units",arg:n[1]+" "+n[2]+" to "+n[3]}:null;
  }
  return {name:ORIGIN14_CHAT_TOOLS.find(t=>t.command==="/"+match[1].toLowerCase())!.name,arg:(match[2]||"").trim()};
}
function clean(s:string,lim:number){return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/gu," ").slice(0,lim);}
const safeData=(s:string)=>!blocked(s);
const unit:Record<string,string>={"км":"km","м":"m","см":"cm","мм":"mm","кг":"kg","г":"g","т":"t","м/с":"m/s","км/ч":"km/h","ч":"h","мин":"min","с":"s"};
export async function runOriginChatTool(call:Call,user:AuthedUser,signal:AbortSignal,deps:Origin14ToolSources=sources):Promise<{badge:OriginToolBadge;result:Record<string,unknown>}>{
  if(!user?.isJwt||!user.signInProvider||user.signInProvider==="anonymous"||!allowed(call.name))throw Error("origin_tool_forbidden");
  signal.throwIfAborted();
  const a=call.arg;let result:Record<string,unknown>;
  const read=async<T>(p:Promise<T>)=>bounded(p,AbortSignal.any([signal,AbortSignal.timeout(4500)]));
  switch(call.name){
    case "convert_units":{
      const m=/^([+-]?[\d.,]+)\s+(\S+)\s+(?:to|в|→)\s+(\S+)$/iu.exec(a);if(!m)throw invalid();
      result=runConvertUnits({value:m[1].replace(",","."),from:unit[m[2]]??m[2],to:unit[m[3]]??m[3]});break;
    }
    case "analyze_data":case "optimize_schedule":{
      let args;try{args=JSON.parse(a);}catch{throw invalid();}
      result=call.name==="analyze_data"?runAnalyzeData(args):runOptimizeSchedule(args);
      if(result.ok && JSON.stringify(result).length>1700)
        result={ok:false,reason:"result_exceeds_context",hint:"Use fewer data rows or jobs; the full result was not sent."};
      break;
    }
    case "get_my_profile":{
      if(a)throw invalid();const p=await read(deps.profile(user));
      result=p&&Object.keys(p).length&&safeData(JSON.stringify(p))?{ok:true,profile:p}:{ok:false,reason:"profile_unavailable"};break;
    }
    case "search_and_read_memory":{
      if(a.length<3||a.length>80||!/^\p{L}[\p{L}\p{N} -]*$/u.test(a)||privateName.test(a))throw invalid();
      const hits=await read(deps.memory(user,a)); const items=hits.slice(0,3).filter(t=>typeof t==="string"&&safeData(t)).map(t=>({text:clean(t,240),truncated:t.length>240}));
      result=items.length?{ok:true,matches:items}:{ok:false,reason:"no_shareable_match"};break;
    }
    case "search_and_read_library":{
      if(a.length>100||!/^[\p{L}\p{N}][\p{L}\p{N} _.-]*\.(?:txt|md|csv)$/iu.test(a)||a.includes("..")||privateName.test(a))throw invalid();
      const f=await read(deps.library(user,a));
      result=f.ok&&typeof f.excerpt==="string"&&safeData(f.excerpt)?{ok:true,filename:a,excerpt:clean(f.excerpt,900),truncated:f.truncated===true}:{ok:false,reason:["not_found","ambiguous_name","inline_text_unavailable"].includes(f.reason||"")?f.reason:"no_shareable_text"};break;
    }
    default:throw Error("origin_tool_forbidden");
  }
  signal.throwIfAborted();
  if(!safeData(JSON.stringify(result)))result={ok:false,reason:"result_withheld"};
  return {badge:{name:call.name,ok:result.ok===true},result};
}
