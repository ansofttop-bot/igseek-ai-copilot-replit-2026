import { AIKEYS_MODEL_ID, ULTRA_FLAGSHIP_MODELS } from "./deepseek-models";

// These are provider IDs used by the current text-completion implementation,
// not freeform identifiers. Features correspond to actual guarded endpoints.
export const OWNER_OPERATION_MODELS = [AIKEYS_MODEL_ID, ...ULTRA_FLAGSHIP_MODELS.map(m => m.id)] as readonly string[];
export const OWNER_OPERATION_FEATURES = ["chat","video","wave-tts","playbook","assistant-reference","air-revision"] as const;
export type OwnerFeature = typeof OWNER_OPERATION_FEATURES[number];
export type OwnerOperationsSettings = {
  maintenance: boolean;
  paused: boolean;
  disabledModels: string[];
  disabledFeatures: string[];
};
export type OwnerOperation = "configure"|"restore";

export function parseOwnerOperationsSettings(value:unknown):OwnerOperationsSettings|null {
  if(!value || typeof value!=="object" || Array.isArray(value))return null;
  const obj=value as Record<string,unknown>;
  if(Object.keys(obj).sort().join(",")!=="disabledFeatures,disabledModels,maintenance,paused"
      || typeof obj.maintenance!=="boolean" || typeof obj.paused!=="boolean")return null;
  const list=(v:unknown,allowed:readonly string[])=>{
    if(!Array.isArray(v)||v.length>allowed.length||v.some(x=>typeof x!=="string"||!allowed.includes(x))||new Set(v).size!==v.length)return null;
    return allowed.filter(x=>v.includes(x));
  };
  const disabledModels=list(obj.disabledModels,OWNER_OPERATION_MODELS),disabledFeatures=list(obj.disabledFeatures,OWNER_OPERATION_FEATURES);
  return disabledModels && disabledFeatures ? {maintenance:obj.maintenance,paused:obj.paused,disabledModels,disabledFeatures} : null;
}
export function validOwnerOperationsRevision(value:unknown):value is string {
  return typeof value==="string"&&/^[1-9][0-9]{0,18}$/.test(value)&&BigInt(value)<=9223372036854775807n;
}

export type OwnerOperationRow={revision:string;settings:OwnerOperationsSettings;previousSettings:OwnerOperationsSettings|null};
export function parseOwnerOperationRow(value:unknown):OwnerOperationRow|null {
  if(!value||typeof value!=="object")return null;
  const row=value as Record<string,unknown>;
  if(!validOwnerOperationsRevision(row.revision))return null;
  const settings=parseOwnerOperationsSettings(row.settings);
  const previousSettings=row.previous_settings==null?null:parseOwnerOperationsSettings(row.previous_settings);
  if(!settings||(row.previous_settings!=null&&!previousSettings))return null;
  return {revision:row.revision,settings,previousSettings};
}
export function ownerSettingsEqual(a:OwnerOperationsSettings,b:OwnerOperationsSettings){
  return JSON.stringify(a)===JSON.stringify(b); // canonical key/list order from parser
}
