// Drives the shipped handler with its normal auth verifier and a synthetic
// provider. The fixture authenticates only to its own injected JWKS.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const project = "zip-loopback-fixture";
const provider = "http://127.0.0.1:1/zip-fixture-provider";
const jwks = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
process.env.FIREBASE_PROJECT_ID = project;
process.env.AIKEYS_API_KEY = "local-zip-fixture-only";
process.env.AIKEYS_BASE_URL = provider;
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const { POST } = await import("../../api/index.mjs");
const expires = Math.floor(Date.now() / 1000) + 3600;
const json64 = value => Buffer.from(JSON.stringify(value)).toString("base64url");
function tokenFor(owner) {
  const part = json64({alg:"RS256",kid:"local-zip-fixture"}) + "." + json64({
    iss: "https://securetoken.google.com/" + project, aud: project, sub:owner, exp:expires, iat:expires-3600,
  });
  return part + "." + sign("RSA-SHA256", Buffer.from(part), privateKey).toString("base64url");
}
const scope = owner => "chat_" + createHash("sha256").update(owner).digest("hex").slice(0,59);
const workspaceOf = owner => resolve("/tmp/igseek_debian/home", scope(owner), "workspace");
const stream = chunk => new Response("data: "+JSON.stringify({choices:[chunk]})+"\n\ndata: [DONE]\n\n",
  {headers:{"content-type":"text/event-stream"}});
export const decodeFrames = s => Array.from(s.matchAll(/^event: ([\w_]+)\ndata: (.+)$/gm), m => ({type:m[1],data:JSON.parse(m[2])}));

export async function makeFixture(t) {
  const owner = "local_zip_" + randomUUID();
  const other = "local_zip_other_" + randomUUID();
  const file = "Проект Ёж 你好.zip";
  const directory = workspaceOf(owner);
  t.after(() => rm(dirname(directory), {recursive:true,force:true}));
  // A real ZIP produced by a Linux command from harmless fixture text.
  await mkdir(resolve(directory,"output"), {recursive:true});
  await writeFile(resolve(directory,"output","readme.txt"), "binary handoff fixture\nЕщё строка 🚲\n");
  const zipped = spawnSync("python3", ["-m","zipfile","-c", file, "readme.txt"], {
    cwd:resolve(directory,"output"), encoding:"utf8",
  });
  assert.equal(zipped.status, 0, zipped.error?.message || zipped.stderr);
  const bytes = await readFile(resolve(directory,"output",file));
  const requests = [];
  async function send({path="output/"+file, guest=false, user=owner, body, claimWithoutReceipt=false, forceNoToolsRetry=false}={}) {
    const previous = globalThis.fetch;
    try {
      globalThis.fetch = async (target, options) => {
        if (String(target) === jwks) return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"local-zip-fixture",alg:"RS256",use:"sig"}]});
        assert.equal(String(target), provider+"/chat/completions", "no external provider or account calls");
        const input = JSON.parse(options.body);
        const tools = input.tools?.map(x=>x.function.name) || [];
        requests.push({ tools, messages: input.messages });
        if (forceNoToolsRetry && tools.length) return new Response("Unsupported function format",{status:422});
        const prior = input.messages.find(m=>m.role==="tool"&&m.tool_call_id==="zip_call");
        const latestUser=input.messages.filter(m=>m.role==="user").at(-1)?.content || "";
        if (!prior && tools.includes("share_workspace_zip")) return stream({finish_reason:"tool_calls",delta:{...(claimWithoutReceipt ? {content:"I attached a giant file before it existed."} : {}),tool_calls:[{
          index:0, id:"zip_call", type:"function",function:{name:"share_workspace_zip",arguments:JSON.stringify({path})},
        }]}});
        if (!prior && input.stream === false) return Response.json({choices:[{message:{content:'{"tool":"none"}'}}]});
        if (prior) {
          const result = JSON.parse(prior.content);
          assert.deepEqual(Object.keys(result).sort(), ["ok",result.ok?"message":"error"].sort(), "only a metadata receipt reaches the model");
          assert.doesNotMatch(JSON.stringify(input.messages), new RegExp(bytes.toString("base64").slice(0,24).replace(/[.*+?^\${}()|[\]\\]/g,"\\$&")));
        }
        assert.ok(latestUser.length);
        return stream({finish_reason:"stop",delta:{content:claimWithoutReceipt ? "Attached 99999 GB of imaginary data." : prior && JSON.parse(prior.content).ok ? "Archive attached." : "No archive was attached."}});
      };
      const response = await POST(new Request("http://127.0.0.1/api/index?__path=chat", {
        method:"POST",
        headers:{"content-type":"application/json",...(guest?{}:{authorization:"Bearer "+tokenFor(user)})},
        body: JSON.stringify(body || {workspace:"assistant",model:"chat",messages:[{role:"user",content:"Attach the ZIP from the Chat terminal."}]}),
      }));
      assert.equal(response.status,200);
      const text = await response.text();
      return {text, events:decodeFrames(text)};
    } finally { globalThis.fetch = previous; }
  }
  return { owner, other, directory, file, bytes, requests, send };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const { test } = await import("node:test");
  const { symlink, link, copyFile } = await import("node:fs/promises");
  test("Assistant dispatcher returns a genuine owner-only terminal ZIP, never sends model data", async t => {
    const fx = await makeFixture(t);
    const good=await fx.send({body:{workspace:"assistant",model:"chat",messages:[
      {role:"user",content:"Собери ZIP и прикрепи архив."},
      {role:"assistant",content:"Как его собрать?"},
      {role:"user",content:"Используй свой терминал."},
    ]}});
    const [frame] = good.events.filter(x=>x.type==="workspace_zip");
    assert.equal(frame.data.filename,fx.file);
    assert.deepEqual(Buffer.from(frame.data.bytesBase64,"base64"),fx.bytes);
    assert.equal(frame.data.byteLength, fx.bytes.length);
    assert.equal(good.events.some(e=>e.type==="artifact"),false);
    assert.equal(good.events.filter(e=>e.type==="delta").map(e=>e.data).join(""),"Архив прикреплён. Нажми «Скачать» в карточке.");
    assert.ok(fx.requests[0].tools.includes("share_workspace_zip"));
    assert.ok(fx.requests[0].tools.includes("debian_terminal"));
    const checkLiveGuide = requests => {
      for (const {tools,messages} of requests.filter(r=>r.messages.some(m=>m.role==="system" && /^TOOL GUIDE \(this call\)/m.test(m.content)))) {
        const guide=messages.find(m=>m.role==="system" && /^TOOL GUIDE \(this call\)/m.test(m.content)).content;
        assert.deepEqual([...guide.matchAll(/^- (\w+) \(/gm)].map(m=>m[1]),tools);
      }
    };
    assert.ok(fx.requests[0].messages.some(m=>m.role==="system" && m.content.includes("TOOL GUIDE (this call):")));
    checkLiveGuide(fx.requests);
    fx.requests.length = 0;
    const fake=await fx.send({path:"output/missing.zip",claimWithoutReceipt:true});
    assert.equal(fake.events.some(e=>e.type==="workspace_zip"),false);
    assert.match(fake.events.filter(e=>e.type==="delta").map(e=>e.data).join(""),/^No file was attached/);
    assert.doesNotMatch(fake.text,/99999|before it existed/);
    fx.requests.length = 0;
    const noTools=await fx.send({forceNoToolsRetry:true,claimWithoutReceipt:true});
    // Assistant requires the tool contract; a gateway rejecting the catalog
    // must not make it retry as unverified, plain prose.
    assert.ok(fx.requests.length>0&&fx.requests.every(r=>r.tools.includes("share_workspace_zip")));
    checkLiveGuide(fx.requests);
    assert.ok(noTools.events.some(e=>e.type==="error"&&/Unsupported function format/.test(e.data)));
    assert.ok(!noTools.events.some(e=>e.type==="workspace_zip"));
    assert.doesNotMatch(noTools.text,/99999/);

    fx.requests.length = 0;
    await fx.send({body:{workspace:"assistant",model:"chat",messages:[
      {role:"user",content:"Расскажи о Linux."},
      {role:"assistant",content:"Могу показать."},
      {role:"user",content:"Используй свой терминал."},
    ]}});
    assert.equal(fx.requests.some(r=>r.tools.includes("share_workspace_zip")),false,"an unrelated terminal request never opens the ZIP pipeline");
    for (const content of ["Что такое ZIP-архив?", "Как создать ZIP самостоятельно?", "Не прикрепляй ZIP.", "Cancel the ZIP download."]) {
      fx.requests.length = 0;
      const ignored = await fx.send({body:{workspace:"assistant",model:"chat",messages:[{role:"user",content}]}});
      assert.equal(ignored.events.some(e=>e.type==="workspace_zip"),false);
      assert.equal(fx.requests.some(r=>r.tools.includes("share_workspace_zip")),false);
    }
    fx.requests.length = 0;
    for (const opts of [{guest:true},{user:fx.other},{path:"/tmp/elsewhere.zip"},{path:"../elsewhere.zip"}]) {
      const bad = await fx.send(opts);
      assert.equal(bad.events.some(e=>e.type==="workspace_zip"),false);
      if (opts.guest) assert.equal(fx.requests.some(r=>r.tools.includes("share_workspace_zip")),false);
    }
    await symlink(resolve(fx.directory,"output",fx.file), resolve(fx.directory,"symlink.zip"));
    assert.equal((await fx.send({path:"symlink.zip"})).events.some(x=>x.type==="workspace_zip"),false);
    // Keep the accepted fixture itself single-link for earlier positive tests.
    await copyFile(resolve(fx.directory,"output",fx.file),resolve(fx.directory,"copy.zip"));
    await link(resolve(fx.directory,"copy.zip"), resolve(fx.directory,"hardlink.zip"));
    assert.equal((await fx.send({path:"hardlink.zip"})).events.some(x=>x.type==="workspace_zip"),false);
    await writeFile(resolve(fx.directory,"forged.zip"),"PK\x03\x04"+"not a ZIP");
    await writeFile(resolve(fx.directory,"too-large.zip"),Buffer.alloc(1024*1024+1));
    for (const path of ["forged.zip","too-large.zip"]) {
      assert.equal((await fx.send({path})).events.some(x=>x.type==="workspace_zip"),false);
    }
  });
}
