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
