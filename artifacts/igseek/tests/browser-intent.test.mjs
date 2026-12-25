import test from "node:test";
import assert from "node:assert/strict";
import {directBrowserCommand,browserIntent,lastExplicitBrowserUrl,browserReceiptText} from "../src/lib/browser-intent.ts";
import {verifiedChatBrowserScope} from "../src/lib/assistant-browser-tool.ts";
test("literal URLs and standalone current-page commands bypass model",()=>{
 const history=[{role:"user",content:"www.google.com"},{role:"assistant",content:"Страница открыта."},{role:"user",content:"Покажи превью"}];
 assert.deepEqual(directBrowserCommand("www.google.com",[],false),{action:"open",url:"https://www.google.com/"});
 assert.deepEqual(directBrowserCommand("открой Google",[],false),{action:"open",url:"https://www.google.com/"});
 assert.deepEqual(directBrowserCommand("Покажи превью",history,false),{action:"screenshot"});
 assert.deepEqual(directBrowserCommand("Сделай скрин ещё раз",history,false),{action:"screenshot"});
 assert.deepEqual(directBrowserCommand("прокрути вниз на 900 px",history,false),{action:"scroll",direction:"down",pixels:900});
 assert.equal(lastExplicitBrowserUrl(history),"https://www.google.com/");
 assert.equal(directBrowserCommand("Как сделать скрин?",history,false),undefined);
 assert.equal(directBrowserCommand("не показывай превью",history,false),undefined);
 assert.equal(directBrowserCommand("Покажи превью",[],false),undefined);
 assert.equal(directBrowserCommand("http://127.0.0.1",[],false),undefined);
 assert.equal(browserIntent("нажми на поиск",history,false),true);
 assert.equal(browserIntent("спасибо",history,false),false);
 assert.equal(browserIntent("как открыть сайт?",history,false),false);
});
test("normal chat browser scope is stable and owner-segregated",()=>{
 const chat="0f5a1a64-3a4d-4226-833e-c83602710383";
 assert.equal(verifiedChatBrowserScope("owner",chat),verifiedChatBrowserScope("owner",chat));
 assert.notEqual(verifiedChatBrowserScope("owner",chat),verifiedChatBrowserScope("attacker",chat));
 assert.equal(verifiedChatBrowserScope("guest",chat),undefined);
 assert.equal(verifiedChatBrowserScope("owner","assistant_owner"),undefined);
});
test("receipt text does not promise a screenshot that is missing",()=>{
 assert.match(browserReceiptText("screenshot",{ok:true,previewShown:false},true),/снимок получить не удалось/);
 assert.match(browserReceiptText("screenshot",{ok:false,code:"browser_no_session"},true),/Сессия истекла/);
 assert.match(browserReceiptText("screenshot",{ok:true,previewShown:true},true,true),/заново открыл/);
});
