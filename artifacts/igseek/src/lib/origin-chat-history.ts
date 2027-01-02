export const ORIGIN_MODEL_ID="igseek-origin-v5";
type Entry={role:string;content?:string;limitCooldown?:unknown};
export function originHistory(messages:readonly Entry[]){
  const out:{role:"user"|"assistant";content:string}[]=[];let expected:"user"|"assistant"="user",size=0;
  for(let i=messages.length-1;i>=0&&out.length<15;i--){const m=messages[i];if(m.limitCooldown||m.role!==expected||typeof m.content!=="string")continue;
    const content=m.content.replace(/!\[[^\]]*\]\(data:image\/[^)]+\)/g,"[image]").replace(/<!--IGFILE:[^>]*-->[\s\S]*?<!--\/IGFILE-->/g,"[attachment]").trim().slice(0,4000);
    if(!content||content.startsWith("⚠️ "))continue;if(size+content.length>16000)break;
    out.push({role:expected,content});size+=content.length;expected=expected==="user"?"assistant":"user";
  }
  if(out.at(-1)?.role==="assistant")out.pop();return out.reverse();
}

export const ORIGIN14_MODEL_ID="igseek-origin-14b-v1";
export function origin14History(messages:readonly Entry[]){
  const prompt=messages.findLast(m=>m.role==="user")?.content?.trim();
  if(!prompt||prompt.length>4000)throw Error("Origin 14B: prompt must be 1–4000 characters");
  const history=originHistory(messages);
  if(history.at(-1)?.content!==prompt)throw Error("Origin 14B: only plain text is supported");
  while(history.length>1&&history.reduce((n,m)=>n+m.content.length,0)>6000)history.splice(0,2);
  return history;
}

export const ORIGIN9_MILAN_MODEL_ID="igseek-origin-9b-v5";
export function origin9MilanHistory(messages:readonly Entry[]){
  const prompt=messages.findLast(m=>m.role==="user")?.content?.trim();
  if(!prompt||prompt.length>4000)throw Error("Origin 9B V5: prompt must be 1–4000 characters");
  const history=originHistory(messages);
  if(history.at(-1)?.content!==prompt)throw Error("Origin 9B V5: only plain text is supported");
  while(history.length>1&&history.reduce((n,m)=>n+m.content.length,0)>6000)history.splice(0,2);
  return history;
}
