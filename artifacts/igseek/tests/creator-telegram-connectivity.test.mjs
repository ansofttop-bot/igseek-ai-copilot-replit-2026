// Isolated Telegram connectivity + publication regression tests.
// No production credentials, accounts, databases, or HTTP calls are used.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  checkTelegramConnection, createCreatorTelegramHandler, telegramConfig, deliverTelegram,
} from "../src/lib/creator-telegram-core.ts";

const botId = 9876543;
const recipient = "765432109";
const channel = "-1009876543210";
const env = {
  IGSEEK_CREATOR_TELEGRAM_BOT_TOKEN: botId + ":" + "not-a-real-token_".repeat(3),
  IGSEEK_CREATOR_TELEGRAM_CHAT_ID: channel,
  IGSEEK_CREATOR_TELEGRAM_LABEL: "Fixture Developer Channel",
  IGSEEK_CREATOR_IDEA_CHAT_ID: recipient,
  IGSEEK_CREATOR_IDEA_LABEL: "Fixture private recipient",
  IGSEEK_CREATOR_TELEGRAM_CONFIRM_SECRET: "not-a-real-confirm-secret_".repeat(3),
};
const postConfig = telegramConfig("post", env);
const ideaConfig = telegramConfig("idea", env);
assert.ok(postConfig && ideaConfig);
const owner = "fixture-owner";
const text = "Reviewed text\n<test> plain text.";
let previousFetch, unintendedNetwork;
// Hard fail even if the code accidentally bypasses its injected fetcher.
beforeEach(() => {
  previousFetch = globalThis.fetch;
  unintendedNetwork = 0;
  globalThis.fetch = async () => {
    unintendedNetwork++;
    throw new Error("Uninjected fetch blocked by connectivity fixture");
  };
});
afterEach(() => {
  globalThis.fetch = previousFetch;
  assert.equal(unintendedNetwork, 0, "all transport must use the injected fake");
});

function fakeTransport() {
  const calls = [];
  const replies = new Map();
  const violations = [];
  const getBot = () => ({ id: botId, is_bot: true, username: "test_fixture_bot", first_name: "Fixture" });
  const result = result => Response.json({ ok: true, result });
  const problem = status => Response.json({ ok: false, error_code: status, description: "fixture error" }, { status });
  const fetcher = async (target, init = {}) => {
    const url = new URL(String(target));
    const method = url.pathname.split("/").at(-1);
    const params = init.body ? JSON.parse(String(init.body)) : Object.fromEntries(url.searchParams);
    calls.push({ method, params });
    if (url.origin !== "https://api.telegram.org" ||
        url.pathname !== "/bot" + env.IGSEEK_CREATOR_TELEGRAM_BOT_TOKEN + "/" + method ||
        !["getMe", "getChat", "getChatMember", "sendMessage"].includes(method) ||
        init.redirect !== "error") {
      violations.push(method);
      throw new Error("Unexpected transport");
    }
    if (replies.has(method)) return replies.get(method)({ method, params });
    if (method === "getMe") return result(getBot());
    const chat = String(params.chat_id) === channel ? { id:Number(channel),type:"channel" } :
      String(params.chat_id) === recipient ? { id:Number(recipient),type:"private" } : null;
    if (!chat) { violations.push("wrong chat"); return problem(404); }
    if (method === "getChat") return result(chat);
    if (method === "getChatMember") {
      if (String(params.user_id) !== String(botId) || chat.type !== "channel") {
        violations.push("wrong membership target"); return problem(403);
      }
      return result({ status:"administrator", user:getBot(),can_post_messages:true });
    }
    return result({message_id:7,date:1767000000,chat,text:params.text});
  };
  return {
    calls, violations, fetcher, getBot, result, problem,
    answer(method, f) { replies.set(method, f); },
    reset(method) { replies.delete(method); },
  };
}

function assertNoSecrets(value) {
  const raw = JSON.stringify(value);
  for (const secret of [env.IGSEEK_CREATOR_TELEGRAM_BOT_TOKEN, env.IGSEEK_CREATOR_TELEGRAM_CONFIRM_SECRET, recipient, channel])
    assert.ok(!raw.includes(secret), "response must not contain credentials or raw destination IDs");
}
const methods = f => f.calls.map(x => x.method);
const sends = f => f.calls.filter(x => x.method === "sendMessage");
const successCheck = (f, c) => checkTelegramConnection(c, f.fetcher);

test("read-only connectivity verifies the exact channel bot role, or just the private chat; never sendMessage", async () => {
  const f = fakeTransport();
  const post = await successCheck(f, postConfig);
  assert.deepEqual(post, {ok:true, verification:"channel_posting_verified"});
  assert.deepEqual(methods(f), ["getMe","getChat","getChatMember"]);
  assert.equal(String(f.calls[1].params.chat_id), channel);
  assert.equal(String(f.calls[2].params.chat_id), channel);
  assert.equal(String(f.calls[2].params.user_id), String(botId));
  f.calls.length = 0;
  const idea = await successCheck(f, ideaConfig);
  assert.deepEqual(idea, {ok:true, verification:"private_chat_verified"});
  assert.deepEqual(methods(f), ["getMe","getChat"]);
  assert.equal(String(f.calls[1].params.chat_id), recipient);
  assertNoSecrets({post,idea});
  assert.equal(sends(f).length, 0);
  assert.deepEqual(f.violations, []);
});

test("connectivity refuses invalid credentials, wrong destinations and membership without exact posting permission", async () => {
  const scenarios = [
    ["getMe", f => f.problem(401), "telegram_auth_invalid"],
    ["getMe", f => f.result({...f.getBot(),id:botId+1}), "telegram_auth_invalid"],
    ["getMe", f => f.result({...f.getBot(),is_bot:false}), "telegram_auth_invalid"],
    ["getChat", f => f.problem(403), "telegram_destination_unavailable"],
    ["getChat", f => f.result({id:Number(channel)-1,type:"channel"}), "telegram_destination_unavailable"],
    ["getChat", f => f.result({id:Number(channel),type:"supergroup"}), "telegram_destination_unavailable"],
    ["getChatMember", f => f.problem(403), "telegram_permission_missing"],
    ["getChatMember", f => f.result({user:f.getBot(),status:"member"}), "telegram_permission_missing"],
    ["getChatMember", f => f.result({user:f.getBot(),status:"administrator",can_post_messages:false}), "telegram_permission_missing"],
    ["getChatMember", f => f.result({user:f.getBot(),status:"administrator"}), "telegram_permission_missing"],
    ["getChatMember", f => f.result({user:{...f.getBot(),id:botId+1},status:"administrator",can_post_messages:true}), "telegram_check_unavailable"],
    ["getMe", f => f.problem(429), "telegram_check_unavailable"],
    ["getChat", f => f.problem(502), "telegram_check_unavailable"],
    ["getChatMember", () => { throw Error("fixture transport down"); }, "telegram_check_unavailable"],
    ["getMe", () => new Response("broken json"), "telegram_check_unavailable"],
  ];
  for (const [step, response, reason] of scenarios) {
    const f = fakeTransport();
    f.answer(step, () => response(f));
    const checked = await successCheck(f, postConfig);
    assert.deepEqual(checked,{ok:false,reason},step+": "+reason);
    assertNoSecrets(checked);
    assert.equal(sends(f).length,0);
    assert.ok(f.calls.some(x=>x.method===step));
    assert.deepEqual(f.violations,[]);
  }
});

test("private verification does not imply a proven ability to send to a user; wrong private chat fails closed", async () => {
  for (const wrong of [
    {id:Number(recipient)+1,type:"private"},
    {id:Number(recipient),type:"group"},
    {id:Number(channel),type:"channel"},
  ]) {
    const f=fakeTransport();
    f.answer("getChat",()=>f.result(wrong));
    const r=await successCheck(f,ideaConfig);
    assert.deepEqual(r,{ok:false,reason:"telegram_destination_unavailable"});
    assert.deepEqual(methods(f),["getMe","getChat"]);
    assert.deepEqual(f.violations,[]);
  }
});

function handlerFixture(kind = "post") {
  const transport = fakeTransport();
  let time = Date.parse("2026-12-29T12:00Z");
  const draftId = randomUUID();
  const draft = { id:draftId, kind, text, version:1, createdAt:"2026-12-29T00:00Z" };
  let row = null, claims = 0, configured = true, storage = true;
  const handler = createCreatorTelegramHandler({
    async authorize(req) {
      const actor = req.headers.get("authorization");
      if (actor === owner || actor === "fixture-other" || actor === "fixture-posts-only") {
        return {ownerId:actor==="fixture-posts-only"?owner:actor,canPublishIdeas:actor!=="fixture-posts-only"};
      }
      throw Object.assign(Error(), {status:actor==="member"?403:401});
    },
    async readDraft(uid,k,id) {
      return uid===owner && k===kind && id===draftId ? draft : null;
    },
    config(k) { return configured ? k==="idea"?ideaConfig:postConfig : undefined; },
    check(config) { return checkTelegramConnection(config,transport.fetcher); },
    deliver(config,body) { return deliverTelegram(config,body,transport.fetcher); },
    now:()=>time,
    ledger:{
      async ready(){ if(!storage)throw new Error("fixture storage unavailable"); },
      async read(k){ return k.ownerId===owner && k.kind===kind && k.draftId===draftId ? row : null; },
      async claim(k,attemptId,startedAt,retryOf,destinationHash){
        assert.deepEqual(k,{ownerId:owner,kind,draftId});
        if(row && !(row.state==="rejected" && row.attemptId===retryOf && retryOf!==attemptId))return false;
        row={state:"sending",attemptId,startedAt,destinationHash};claims++;
        return true;
      },
      async finish(_k,attempt,receipt,destinationHash){
        assert.equal(row.attemptId,attempt);
        assert.equal(row.destinationHash,destinationHash);
        row={...row,...receipt};
      }
    },
  });
  async function call(data, actor=owner, method="POST") {
    const url=new URL("https://fixture.invalid/api/creator/telegram");
    if(method==="GET") for(const [k,v] of Object.entries(data))url.searchParams.set(k,String(v));
    const r=await handler(new Request(url,{method,headers:{"content-type":"application/json",...(actor?{authorization:actor}:{})},
      ...(method==="POST"?{body:JSON.stringify(data)}:{})}));
    assert.match(r.headers.get("cache-control"),/no-store/);
    const body=await r.json();assertNoSecrets(body);
    return {status:r.status,...body};
  }
  return {
    transport, call, draftId, kind,
    health:(actor=owner,includeDraft=true)=>call({kind,...(includeDraft?{draftId}:{})},actor,"GET"),
    preview:(actor=owner)=>call({action:"preview",kind,draftId},actor),
    publish:(confirmationToken,actor=owner,confirm=true)=>call({action:"publish",kind,draftId,confirmationToken,confirm},actor),
    getClaims:()=>claims,getRow:()=>row,setRow:x=>row=x,tick:ms=>time+=ms,
    setConfigured:x=>configured=x,setStorage:x=>storage=x,
  };
}

test("authorization and missing confirmation deny before any Telegram connectivity or send", async () => {
  const f=handlerFixture("idea");
  for (const [actor,status] of [["",401],["member",403],["fixture-posts-only",403]]) {
    assert.equal((await f.health(actor)).status,status);
    assert.equal((await f.preview(actor)).status,status);
    assert.equal((await f.publish("fixture-token",actor)).status,status);
  }
  assert.equal((await f.publish("fixture-token",owner,false)).code,"telegram_confirmation_required");
  assert.equal((await f.publish("fixture-token",owner,true)).code,"telegram_confirmation_invalid");
  assert.deepEqual(f.transport.calls,[],"authorization/confirm denial occurs before network");
  assert.equal((await f.health(owner,false)).available,true);
  f.transport.calls.length=0;
  f.setConfigured(false);
  assert.equal((await f.health()).reason,"telegram_not_configured");
  assert.equal((await f.preview()).code,"telegram_not_configured");
  f.setConfigured(true);
  f.setStorage(false);
  assert.equal((await f.health()).reason,"telegram_storage_unavailable");
  assert.equal((await f.preview()).code,"telegram_storage_unavailable");
  assert.deepEqual(f.transport.calls,[]);
  assert.equal(f.getClaims(),0);
});

test("preview and publish independently recheck permissions; a failed check leaves no send or claim", async () => {
  const f=handlerFixture();
  const c=f.transport;
  assert.equal((await f.health()).verification,"channel_posting_verified");
  c.answer("getChatMember",()=>c.result({status:"member",user:c.getBot()}));
  assert.equal((await f.preview()).code,"telegram_permission_missing","GET success is not a lasting grant");
  assert.equal(f.getClaims(),0);
  assert.equal(sends(c).length,0);
  c.reset("getChatMember");
  const pre=await f.preview();
  assert.ok(pre.ok);
  assert.equal(pre.text,text);
  assert.equal(pre.destinationLabel,postConfig.destinationLabel);
  assert.equal(pre.destinationType,"channel");
  assert.ok(pre.confirmationToken);
  assert.equal(sends(c).length,0);
  c.answer("getChatMember",()=>c.problem(502));
  const failed=await f.publish(pre.confirmationToken);
  assert.equal(failed.code,"telegram_check_unavailable");
  assert.equal(f.getClaims(),0);
  assert.equal(sends(c).length,0);
  c.reset("getChatMember");
  const delivered=await f.publish(pre.confirmationToken);
  assert.equal(delivered.ok,true);
  assert.equal(delivered.messageId,7);
  assert.equal(f.getClaims(),1);
  assert.deepEqual(sends(c).map(x=>x.params),[
    {chat_id:channel,text,link_preview_options:{is_disabled:true},allow_paid_broadcast:false}
  ]);
  assert.equal((await f.publish(pre.confirmationToken)).code,"telegram_already_published");
  assert.equal((await f.preview()).code,"telegram_already_published");
  assert.equal(sends(c).length,1);
  const expectedReceipt={state:"sent",messageId:7,publishedAt:new Date(1767000000*1000).toISOString()};
  assert.deepEqual((await f.health()).publication,expectedReceipt);
  c.answer("getChatMember",()=>c.problem(403));
  const disconnected=await f.health();
  assert.equal(disconnected.available,false);
  assert.deepEqual(disconnected.publication,expectedReceipt);
  f.setConfigured(false);
  assert.deepEqual((await f.health()).publication,expectedReceipt);
  assert.equal(sends(c).length,1,"status checks never send another message");
  assert.deepEqual(c.violations,[]);
});

test("verified private draft sends once to its approved recipient; expired preview never sends", async () => {
  const f=handlerFixture("idea"), c=f.transport;
  assert.equal((await f.health()).verification,"private_chat_verified");
  const old=await f.preview();
  f.tick(300_001);
  assert.equal((await f.publish(old.confirmationToken)).code,"telegram_confirmation_invalid");
  assert.equal(f.getClaims(),0);
  assert.equal(sends(c).length,0);
  const pre=await f.preview();
  assert.equal(pre.destinationType,"private");
  assert.equal(pre.destinationLabel,ideaConfig.destinationLabel);
  assert.equal((await f.publish(pre.confirmationToken)).messageId,7);
  assert.equal(sends(c).length,1);
  assert.equal(String(sends(c)[0].params.chat_id),recipient);
  assert.equal(sends(c)[0].params.text,text);
  assert.ok(!methods(c).includes("getChatMember"));
  assert.deepEqual(c.violations,[]);
});

test("unknown delivery outcome blocks a new preview even after time passes; health never resends", async () => {
  const f=handlerFixture(), c=f.transport;
  const pre=await f.preview();
  c.answer("sendMessage",()=>{throw new Error("fake lost connection");});
  assert.equal((await f.publish(pre.confirmationToken)).code,"telegram_outcome_unconfirmed");
  assert.equal(f.getRow().state,"unconfirmed");
  f.tick(600_001);
  assert.equal((await f.preview()).code,"telegram_outcome_unconfirmed");
  assert.equal(sends(c).length,1);
  const status=await f.health();
  assert.equal(status.status,200);
  assert.deepEqual(status.publication,{state:"unconfirmed"});
  assert.equal(sends(c).length,1);
  assert.deepEqual(c.violations,[]);
});

test("status lookup is scoped to the authorized draft; stale or malformed receipts cannot claim success", async () => {
  const f=handlerFixture(), c=f.transport;
  assert.equal((await f.call({kind:f.kind,draftId:"not-a-uuid"},owner,"GET")).status,400);
  const pre=await f.preview();
  assert.equal((await f.publish(pre.confirmationToken)).messageId,7);
  const other=await f.health("fixture-other");
  assert.equal(other.status,200);
  assert.equal(other.publication,undefined,"another granted account must not see the owner's publication");
  assert.equal(sends(c).length,1);
  // A stale local claim may represent an external send, so never allow a new one.
  f.setRow({state:"sending",attemptId:randomUUID(),startedAt:Date.parse("2026-12-29T11:00Z"),destinationHash:"fixture"});
  assert.deepEqual((await f.health()).publication,{state:"unconfirmed"});
  assert.equal((await f.preview()).code,"telegram_outcome_unconfirmed");
  // Even a corrupted sent receipt must not be reported as a successful send.
  f.setRow({state:"sent",attemptId:randomUUID(),startedAt:Date.parse("2026-12-29T11:00Z"),destinationHash:"fixture",messageId:0,publishedAt:"broken"});
  assert.deepEqual((await f.health()).publication,{state:"unconfirmed"});
  assert.equal(sends(c).length,1);
  assert.deepEqual(c.violations,[]);
});
