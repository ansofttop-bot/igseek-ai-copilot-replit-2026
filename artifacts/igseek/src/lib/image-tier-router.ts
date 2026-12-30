import {reserveImageSlot,refundImageSlot,completeImageSlot,finalizeImageSlot,type ImageReservation} from "./image-quota-store";
export type ImageAccountTier="free"|"pro"|"ultra";
export type ImageRoute={
  accountTier:ImageAccountTier;
  tier:"free"|"pro";
  forcePollinations:boolean;
  allowReferences:boolean;
  allowed:boolean;
  quotaKind:"free"|"pro"|null;
  slot:ImageReservation|null;
  providerStarted:boolean;
};
/** Input is the already authenticated and server-resolved account tier. */
export async function routeImageGeneration(actor:string,tier:ImageAccountTier):Promise<ImageRoute>{
  if(tier==="ultra")return {accountTier:tier,tier:"pro",forcePollinations:false,allowReferences:true,allowed:true,quotaKind:null,slot:null,providerStarted:false};
  const slot=await reserveImageSlot(actor,tier);
  if(tier==="free")return {accountTier:tier,tier:"free",forcePollinations:true,allowReferences:false,allowed:slot.allowed,quotaKind:"free",slot,providerStarted:false};
  return {accountTier:tier,tier:"pro",forcePollinations:!slot.allowed,allowReferences:true,allowed:true,
    quotaKind:slot.allowed?"pro":null,slot,providerStarted:false};
}
export async function finalizeImageRoute(actor:string,route:ImageRoute):Promise<void>{
  if(route.quotaKind&&route.slot?.id)route.slot=await finalizeImageSlot(actor,route.quotaKind,route.slot.id);
}
export function finishImageRoute(route:ImageRoute):void{
  completeImageSlot(route.slot?.id??null);
}
export async function refundFailedImageRoute(actor:string,route:ImageRoute|null,error:unknown,aborted:boolean):Promise<void>{
  if(!route?.quotaKind||!route.slot?.id)return;
  // A cancelled advanced request after dispatch can have an ambiguous upstream
  // outcome. Retain its slot conservatively, without reporting image success.
  if(route.quotaKind==="pro"&&route.providerStarted&&(aborted||(error as Error|undefined)?.name==="AbortError")){
    finishImageRoute(route);return;
  }
  await refundImageSlot(actor,route.quotaKind,route.slot.id);
}
