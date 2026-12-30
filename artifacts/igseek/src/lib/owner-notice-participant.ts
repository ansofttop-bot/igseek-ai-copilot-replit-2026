// Reuse existing login-poll/notice delivery contract. Eligibility is resolved
// from the signed server identity, never from a browser-provided plan.
import type {AuthedUser} from "./memory-server";
import type {Audience} from "./owner-community-core";
import type {PollInput} from "./creator-poll-contract";
import {PollError} from "./creator-poll-contract";
export type ParticipantIdentity=Pick<AuthedUser,"id">&Partial<AuthedUser>;
export type NoticeTier=Exclude<Audience,"all">;
export type LoginNotice={id:string;title:string;kind:"text";options:[];delivery:"notice"};
export type NoticeResult={submitted:"ack";alreadyHandled:boolean};
export type NoticeParticipant={
 unseen(user:ParticipantIdentity):Promise<LoginNotice|null>;
 submit(user:ParticipantIdentity,input:PollInput):Promise<NoticeResult|null>;
};
export type NoticeDependencies={
 enabled():boolean;
 tier(user:AuthedUser):Promise<NoticeTier>;
 unseen(uid:string,tier:NoticeTier|null):Promise<LoginNotice|null>;
 audience(id:string):Promise<Audience|null>;
 acknowledge(uid:string,id:string,tier:NoticeTier|null):Promise<NoticeResult>;
};
function verified(user:ParticipantIdentity):user is AuthedUser{
 return user.isJwt===true&&typeof user.id==="string"&&user.id.length>0&&user.id.length<=160&&typeof user.token==="string"&&typeof user.signInProvider==="string"&&user.signInProvider.length>0&&user.signInProvider!=="anonymous";
}
const hidden=()=>new PollError(404,"poll_not_found","Голосование не найдено.");
export function createOwnerNoticeParticipant(deps:NoticeDependencies):NoticeParticipant{
 const plan=async(user:AuthedUser)=>{try{
  const value=await deps.tier(user);return value==="free"||value==="pro"||value==="ultra"?value:null;
 }catch{return null;}};
 return {
  async unseen(user){
   if(!deps.enabled()||!verified(user))return null;
   // Unknown entitlement may see only public 'all' notices, not an incorrect
   // paid/free segment. Existing ordinary login polls remain functional.
   try{return await deps.unseen(user.id,await plan(user));}catch{return null;}
  },
  async submit(user,input){
   if(!deps.enabled()||!verified(user))return null;
   let selected:Audience|null;
   try{selected=await deps.audience(input.id);}catch{return null;}
   if(selected===null)return null; // ordinary poll, not an owner notice
   if(input.action!=="ack")throw hidden();
   const tier=selected==="all"?null:await plan(user);
   if(selected!=="all"&&selected!==tier)throw hidden();
   return deps.acknowledge(user.id,input.id,tier);
  }
 };
}
