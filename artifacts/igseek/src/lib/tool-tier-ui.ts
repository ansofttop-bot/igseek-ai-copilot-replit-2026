import {canUseTierTool, minimumToolPlan, type ToolPlan} from "./tool-tier-policy.ts";

/** UI hints only: the API verifies the signed-in account on every paid operation. */
export function displayToolPlan(guest:boolean, pro:boolean, ultra:boolean):ToolPlan {
  return guest ? "free" : ultra ? "ultra" : pro ? "pro" : "free";
}

export function toolTierBadge(feature?:string) {
  const minimum=feature && minimumToolPlan(feature);
  return minimum==="ultra" ? "Ultra" : minimum==="pro" ? "Pro" : null;
}

export function tierNotice(lang:string,tier:string) {
  switch(lang) {
    case "ru": return `Для этого инструмента нужен IGseek ${tier}.`;
    case "es": return `Esta herramienta requiere IGseek ${tier}.`;
    case "fr": return `Cet outil nécessite IGseek ${tier}.`;
    case "ar": return `تتطلب هذه الأداة اشتراك IGseek ${tier}.`;
    default: return `This tool requires IGseek ${tier}.`;
  }
}

/** Check before changing a draft, attaching a source or opening a paid tool. */
export function admitTool(plan:ToolPlan, feature:string, lang:string, onUpgrade:(notice:string)=>void):boolean {
  const badge=toolTierBadge(feature);
  if (!badge || canUseTierTool(plan,feature)) return true;
  onUpgrade(tierNotice(lang,badge));
  return false;
}
