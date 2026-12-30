// Optional owner-authorized single production smoke post. No HTTP entry point,
// no user impersonation and no invocation by the ordinary build command.
import { createHash } from "node:crypto";
import { checkTelegramConnection, deliverTelegram, telegramConfig } from "./src/lib/creator-telegram-core";
import type { Delivery, PublicationKey } from "./src/lib/creator-telegram-core";
import { creatorTelegramLedger } from "./src/lib/creator-telegram-ledger";

// Fixed operator-created record, deliberately NOT a Firebase UID or a grant.
// This key is shared by all retries/redeploys of this one approved test.
const key:PublicationKey={ownerId:"igseek-owner-approved-telegram-smoke-20261230",kind:"post",draftId:"804f37cc-10db-4abc-8928-15deddfb900e"};
const text="Тест IGseek: проверка подключения кабинета совладельца к Telegram. Тестовый пост, можно удалить.";
function report(result:string){console.log("telegram_smoke: "+result);}

async function run(){
  const env=process.env;
  if(env.IGSEEK_CREATOR_TELEGRAM_SMOKE_APPROVAL!=="single-post-20261230"||
    env.VERCEL_ENV!=="production"||env.VERCEL_GIT_COMMIT_REF!=="main"||
    env.VERCEL_GIT_REPO_OWNER!=="ansofttop-bot"||env.VERCEL_GIT_REPO_SLUG!=="igseek-ai-copilot-replit-2026"||
    env.IGSEEK_CREATOR_STORAGE!=="space"||Date.now()>=Date.parse("2026-12-31T00:00:00Z")){
    report("skipped_outside_approved_scope");return;
  }
  const c=telegramConfig("post");
  if(!c||c.destinationType!=="channel"||c.destinationId!=="-1004077721895"){
    report("channel_identity_mismatch");return;
  }
  const destinationHash=createHash("sha256").update(JSON.stringify([c.destinationType,c.destinationId,c.destinationLabel,c.botToken.split(":",1)[0]])).digest("hex");
  const ledger=creatorTelegramLedger;
  let prior;
  try{await ledger.ready();prior=await ledger.read(key);}catch{report("storage_unavailable");return;}
  if(prior){
    if(prior.state==="sent"&&prior.destinationHash===destinationHash&&Number.isSafeInteger(prior.messageId)&&Number(prior.messageId)>0){
      report("already_sent message_id="+prior.messageId);return;
    }
    report("prior_attempt_blocked");return;
  }
  const checked=await checkTelegramConnection(c);
  if(!checked.ok||checked.verification!=="channel_posting_verified"){
    report(checked.ok?"check_unavailable":checked.reason);return;
  }
  // No retriable state is accepted: even a definite rejection requires a
  // separate owner decision. Concurrent builds can claim this key only once.
  const attempt="6a1e2bb4-417d-4571-8639-9b87805abc3b";
  try{
    if(!await ledger.claim(key,attempt,Date.now(),null,destinationHash)){
      report("prior_attempt_blocked");return;
    }
  }catch{report("claim_unconfirmed");return;}
  let delivery:Delivery={state:"unconfirmed"};
  try{delivery=await deliverTelegram(c,text);}catch{/* Never retry an unknown outcome. */}
  try{await ledger.finish(key,attempt,delivery,destinationHash);}catch{report("outcome_unconfirmed");return;}
  if(delivery.state==="sent")report("sent message_id="+delivery.messageId);
  else report(delivery.state);
}
void run().catch(()=>{report("unavailable");});
