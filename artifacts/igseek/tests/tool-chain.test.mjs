import test from "node:test";
import assert from "node:assert/strict";
import { ToolChain } from "../src/lib/tool-chain.ts";
import { compoundToolIntent } from "../src/lib/compound-tool-turn.ts";

test("short, actionable data workflows are routed without unrelated integrations", () => {
  for (const prompt of [
    "Скачай https://example.com/data.csv и посчитай строки",
    "Скачай файл в браузере и выполни команду",
    "Download https://example.com/data.csv and run wc -l",
  ]) assert.deepEqual([...compoundToolIntent(prompt)], ["debian_browser","debian_terminal"]);
  assert.deepEqual([...compoundToolIntent("Переведи 36 км/ч в м/с и сохрани в result.txt")],
    ["convert_units","debian_files","share_workspace_file"]);
  assert.deepEqual([...compoundToolIntent("Найди в интернете данные и запиши в report.md")],
    ["web_search","debian_files","share_workspace_file"]);
  for (const prompt of ["Как скачать в браузере и выполнить команду?", "Скачай в браузере и не запускай терминал",
    "«Скачай файл в браузере и выполни команду»", "Open a website", "Не скачивай файл и не запускай команду"])
    assert.equal(compoundToolIntent(prompt),null,prompt);
});

test("data references can be chained, but never become executable input or authorization", () => {
  const c = new ToolChain();
  c.remember("lookup","web_search",{ok:true,results:[{url:"https://example.com", snippet:'$(echo no)'}]});
  const ref = "{{result:web_search.results.0.snippet}}";
  assert.deepEqual(c.prepare("debian_browser",{action:"open",url:"{{result:web_search.results.0.url}}"}).args,
    {action:"open",url:"https://example.com"});
  assert.equal(c.prepare("debian_files",{action:"write",content:ref}).args.content, '$(echo no)');
  assert.equal(c.prepare("debian_terminal",{command:'cat "$IGSEEK_INPUT"',input_text:"{{result:web_search.results}}"}).args.input_text,
    JSON.stringify([{url:"https://example.com", snippet:'$(echo no)'}]));
  for (const [name,args] of [
    ["debian_terminal",{command:ref}], ["debian_terminal",{command:"echo "+ref}],
    ["debian_files",{action:ref}], ["manage_gmail",{action:"send",to:ref}],
    ["spawn_subagent",{use_debian:ref}], ["debian_terminal",{command:"wc",input_path:ref}],
    ["debian_terminal",{command:"wc",input_text:ref,input_path:"foo"}],
    ["debian_files",{action:"write",path:"empty.txt"}], ["debian_browser",{action:"open",url:"{{result:web_search.constructor.name}}"}],
  ]) assert.equal(c.prepare(name,args).ok,false);
  const c2 = new ToolChain();
  assert.equal(c2.prepare("create_artifact",{content:ref}).code,"tool_dependency_failed");
});

test("missing, stale and unsynchronized results cannot be passed to another tool", () => {
  const c = new ToolChain();
  const read = path => c.prepare("debian_files",{action:"read",path});
  const path = "{{result:debian_browser.savedPath}}";
  assert.equal(read(path).ok,false);
  c.remember("good","debian_browser",{ok:true,savedPath:"/workspace/downloads/x.csv"});
  assert.equal(read(path).args.path,"/workspace/downloads/x.csv");
  c.remember("bad","debian_browser",{ok:false,savedPath:"/workspace/downloads/y.csv"});
  assert.equal(read(path).ok,false);
  assert.equal(read("{{result:@good.savedPath}}").args.path,"/workspace/downloads/x.csv");
  c.remember("sync","debian_terminal",{ok:true,exitCode:0,workspaceSync:false,stdout:"partial"});
  assert.equal(c.prepare("create_artifact",{content:"{{result:debian_terminal.stdout}}"}).ok,false);
  c.remember("literal","convert_units",{ok:true,value:path});
  assert.equal(c.prepare("create_artifact",{content:"{{result:convert_units.value}}"}).args.content,path);
  c.remember("tooLarge","debian_files",{ok:true,content:"a".repeat(65537)});
  assert.equal(c.prepare("create_artifact",{content:"{{result:debian_files.content}}"}).ok,false);
});
