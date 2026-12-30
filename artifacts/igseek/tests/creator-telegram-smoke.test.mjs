// No production invocation. Bundle the exact one-shot runner with fixture-only
// transport and ledger; prove it cannot duplicate or use a different channel.
import {test} from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
const {build}=await import(process.env.IGSEEK_TEST_ESBUILD||"../../api-server/node_modules/esbuild/lib/main.js");
const root=fileURLToPath(new URL("../",import.meta.url));
test("owner-approved smoke is production-scoped, fixed, permission-checked and at-most-once",async t=>{
  const cfg={botToken:"1234567:"+"x".repeat(32),destinationType:"channel",destinationId:"-1004077721895",destinationLabel:"Fixture channel",secret:"x".repeat(40)};
  const env={IGSEEK_CREATOR_TELEGRAM_SMOKE_APPROVAL:"single-post-20261230",VERCEL_ENV:"production",VERCEL_GIT_COMMIT_REF:"main",VERCEL_GIT_REPO_OWNER:"ansofttop-bot",VERCEL_GIT_REPO_SLUG:"igseek-ai-copilot-replit-2026",IGSEEK_CREATOR_STORAGE:"space"};
  const original=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));Object.assign(process.env,env);
  t.after(()=>{for(const [key,value] of Object.entries(original))if(value===undefined)delete process.env[key];else process.env[key]=value;delete globalThis.__smokeFixture;});
  t.mock.method(Date,"now",()=>Date.parse("2026-12-30T12:00:00Z"));
  let current=cfg,permission=true,row=null,claimCount=0,sends=0,sendOutcome={state:"sent",messageId:17,publishedAt:"2026-12-30T12:00:00.000Z"};
  const expectedText="Тест IGseek: проверка подключения кабинета совладельца к Telegram. Тестовый пост, можно удалить.";
  globalThis.__smokeFixture={config:kind=>{assert.equal(kind,"post");return current;},
    check:async c=>{assert.equal(c,cfg);return permission?{ok:true,verification:"channel_posting_verified"}:{ok:false,reason:"telegram_permission_missing"};},
    deliver:async(c,text)=>{assert.equal(c,cfg);assert.equal(text,expectedText);sends++;return sendOutcome;},
    ledger:{ready:async()=>{},read:async k=>{assert.equal(k.ownerId,"igseek-owner-approved-telegram-smoke-20261230");assert.equal(k.kind,"post");assert.equal(k.draftId,"804f37cc-10db-4abc-8928-15deddfb900e");return row;},
      claim:async(_key,attemptId,startedAt,retryOf,destinationHash)=>{claimCount++;assert.equal(retryOf,null);if(row)return false;row={state:"sending",attemptId,startedAt,destinationHash};return true;},
      finish:async(_key,attemptId,receipt,destinationHash)=>{assert.equal(row.attemptId,attemptId);assert.equal(row.destinationHash,destinationHash);row={...row,...receipt};}}
  };
  const bundle=await build({stdin:{contents:'import "./creator-telegram-smoke";',resolveDir:root},platform:"node",bundle:true,format:"cjs",write:false,logLevel:"error",plugins:[{name:"smoke-fixtures",setup(b){b.onResolve({filter:/creator-telegram-(core|ledger)$/},args=>({path:args.path,namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:args.path.endsWith("core")?`export const telegramConfig=(...a)=>globalThis.__smokeFixture.config(...a);export const checkTelegramConnection=(...a)=>globalThis.__smokeFixture.check(...a);export const deliverTelegram=(...a)=>globalThis.__smokeFixture.deliver(...a);`:`export const creatorTelegramLedger=globalThis.__smokeFixture.ledger;`}));}}]});
  const {createRequire}=await import("node:module");const run=()=>new Promise(resolve=>{const log=console.log;console.log=(msg)=>{console.log=log;resolve(msg);};new Function("require",bundle.outputFiles[0].text)(createRequire(import.meta.url));});
  delete process.env.IGSEEK_CREATOR_TELEGRAM_SMOKE_APPROVAL;assert.equal(await run(),"telegram_smoke: skipped_outside_approved_scope");Object.assign(process.env,env);
  current={...cfg,destinationId:"-1000000000000"};assert.equal(await run(),"telegram_smoke: channel_identity_mismatch");current=cfg;
  permission=false;assert.equal(await run(),"telegram_smoke: telegram_permission_missing");assert.equal(claimCount,0);assert.equal(sends,0);permission=true;
  assert.equal(await run(),"telegram_smoke: sent message_id=17");assert.equal(await run(),"telegram_smoke: already_sent message_id=17");assert.equal(sends,1);assert.equal(claimCount,1);
  row=null;sendOutcome={state:"rejected"};assert.equal(await run(),"telegram_smoke: rejected");assert.equal(await run(),"telegram_smoke: prior_attempt_blocked");assert.equal(sends,2);assert.equal(claimCount,2);
});
