import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSpaceAppSnapshot, buildSpaceChatSnapshot, spaceVisibleText, isSpaceGeneratedRaster } from "../src/lib/space-source-draft.ts";
import { validateWorkspaceSearch, workspaceHref } from "../src/lib/workspace-navigation.ts";

test("Space copies only reviewed current message text, not private message properties", () => {
  const attachment=encodeURIComponent(JSON.stringify({name:"secret-file.pdf", mimeType:"application/pdf"}));
  const source=[
    {role:"user" as const,content:`<!--IGFILE:${attachment}-->SECRET FILE CONTENT<!--/IGFILE-->Share this public question\n![attachment](data:image/png;base64,AAAA)`,id:"PRIVATE_CHAT_ID",reasoning:"PRIVATE_REASONING"},
    {role:"assistant" as const,content:"Here is the visible reply",reasoning:"PRIVATE_THINKING",artifacts:[{content:"PRIVATE_ARTIFACT"}],images:[{dataUrl:"PRIVATE_GENERATED_IMAGE"}],activities:[{title:"PRIVATE_TOOL_ACTIVITY"}],variants:[{content:"PRIVATE_ALTERNATE"}]},
    {role:"assistant" as const,content:"a private calendar entry",calendarEvents:[{title:"personal info"}]},
    {role:"assistant" as const,content:"unfinished response",backgroundStatus:"running"},
  ];
  assert.deepEqual(buildSpaceChatSnapshot(source),{kind:"chat",messages:[
    {role:"user",content:"Share this public question"},
    {role:"assistant",content:"Here is the visible reply"},
  ]});
  assert.equal(source[0].reasoning,"PRIVATE_REASONING");
});

test("hidden inline markers, file/link metadata, contacts and credentials are omitted", () => {
  const text=spaceVisibleText([
    "Visible text",
    "<think>PRIVATE_THINK</think>",
    "<tool_result>PRIVATE_TOOL</tool_result>",
    "```igseek_cast",
    "PRIVATE_CAST",
    "```",
    "[File] PRIVATE_FILE",
    "[Link title](https://private.example/path)",
    "alice@example.test",
    "Bearer abcdefghijkl",
    "api_key: this_is_a_secret",
    "123e4567-e89b-12d3-a456-426614174000",
    "Contact +7 900 000 00 01",
    "/home/user/private.txt",
    "https://private.example",
    "Final line",
  ].join("\n"));
  assert.match(text,/Visible text/);
  assert.match(text,/Link title/);
  assert.match(text,/Final line/);
  assert.doesNotMatch(text,/PRIVATE_|private\.example|@example|abcdefghijkl|this_is_a_secret|123e4567|900 000|private\.txt/);
  assert.equal(spaceVisibleText("Visible\n```igseek_cast\nPRIVATE_UNCLOSED"),"Visible");
});

test("draft bounds refuse over-limit chats rather than hiding or silently cutting text",()=>{
  assert.equal(buildSpaceChatSnapshot([{role:"user",content:"a".repeat(8001)}]),null);
  assert.equal(buildSpaceChatSnapshot(Array.from({length:41},()=>({role:"user",content:"message"}))),null);
  assert.equal(buildSpaceChatSnapshot([{role:"user",content:"<!--IGFILE:x-->private<!--/IGFILE-->"}]),null);
});

test("original Space tab route and strict generated raster source type", () => {
  assert.deepEqual(validateWorkspaceSearch({tab:"space"}),{tab:"space"});
  assert.deepEqual(validateWorkspaceSearch({tab:"cast"}),{});
  assert.equal(workspaceHref("https://igseek.test/app?tab=assistant&mode=plans","space"),"/app?tab=space");
  assert.equal(isSpaceGeneratedRaster("data:image/svg+xml;base64,AAAA"),false);
  assert.equal(isSpaceGeneratedRaster("https://other.invalid/private.png"),false);
  assert.equal(isSpaceGeneratedRaster("data:image/webp;base64,AAAA"),true);
});

test("Engine source preflight permits exact public HTML, blocks secret fields and private URLs",()=>{
  const html=`<html><head><script src="https://cdn.tailwindcss.com"></script></head><body><h1>My app</h1><button onclick="this.textContent='Hi'">Test</button></body></html>`;
  assert.deepEqual(buildSpaceAppSnapshot(html),{kind:"app",html});
  assert.equal(buildSpaceAppSnapshot('<h1>App</h1><script>const api_key = "private_api_key_12345"</script>'),null);
  assert.equal(buildSpaceAppSnapshot('<script src="https://private.example/app.js"></script>'),null);
  assert.equal(buildSpaceAppSnapshot('<script src="data:text/javascript;charset=utf-8,const%20api_key%20%3D%20%22veryprivate%22"></script>'),null);
  assert.equal(buildSpaceAppSnapshot('<p>account.uid</p>','account.uid'),null);
});
test("incomplete or broken attachment markup fails closed; owner IDs are omitted",()=>{
  assert.equal(spaceVisibleText("Visible text <!--IGFILE:metadata-->PRIVATE_TEXT"),"Visible text");
  assert.deepEqual(buildSpaceChatSnapshot([{role:"user",content:"Owner: owner.private.1234"}],"owner.private.1234"),
    {kind:"chat",messages:[{role:"user",content:"Owner: [identifier omitted]"}]});
});
