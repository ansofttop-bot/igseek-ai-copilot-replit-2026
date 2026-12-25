// Build the Vercel handlers before running this test.
// Loopback fixture: exercises the real Chat dispatcher and file transfer;
// only model responses and auth authority are synthetic.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createRequire } from "node:module";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const { chromium, webkit, devices } = createRequire(import.meta.url)("playwright");
const useWebKit = process.env.IGSEEK_TEST_WEBKIT === "1";
const root = fileURLToPath(new URL("../../", import.meta.url));
const project = "terminal-file-loopback";
const provider = "http://127.0.0.1:1/terminal-file-fixture";
const jwks = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
process.env.NODE_ENV = "test";
process.env.IGSEEK_LOCAL_TERMINAL = "1"; // isolated local fixture, never a deployment setting
process.env.FIREBASE_PROJECT_ID = project;
process.env.AIKEYS_API_KEY = "local-terminal-file-fixture";
process.env.AIKEYS_BASE_URL = provider;
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const { POST } = await import("../../api/index.mjs");
let vite, browser, origin;

const prompt = "Сгенерируй мне много денег в текстовом файле используя свой терминал";
const filename = "money.txt";
const phrase = "Учебный пример: 5000 ₽.\n";
const line = Buffer.from(phrase);
const count = Math.floor(18 * 1024 * 1024 / line.length);
const expectedBytes = line.length * count;
const expectedHash = createHash("sha256").update(phrase.repeat(count)).digest("hex");
const command = "node -e " + "'" + `require("node:fs").writeFileSync("${filename}", ${JSON.stringify(phrase)}.repeat(${count}))` + "'";
const json64 = value => Buffer.from(JSON.stringify(value)).toString("base64url");
function tokenFor(owner) {
  const now = Math.floor(Date.now() / 1000);
  const part = json64({alg:"RS256",kid:"local-file-flow"}) + "." + json64({
    iss: "https://securetoken.google.com/" + project, aud: project, sub:owner, exp:now+600, iat:now,
  });
  return part + "." + sign("RSA-SHA256", Buffer.from(part), privateKey).toString("base64url");
}
function upstream(chunk) {
  return new Response("data: "+JSON.stringify({choices:[chunk]})+"\n\ndata: [DONE]\n\n",
    {headers:{"content-type":"text/event-stream"}});
}
const toolCall = (id,name,args) => upstream({finish_reason:"tool_calls",delta:{tool_calls:[{
  index:0, id, type:"function",function:{name,arguments:JSON.stringify(args)},
}]}});
const say = content => upstream({finish_reason:"stop",delta:{content}});
const imageTools = ["generate_image", "edit_image", "find_web_image"];

async function endToEndDispatcher(body, owner) {
  const previous = globalThis.fetch;
  try {
    globalThis.fetch = async (target, options) => {
      if (String(target) === jwks) return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"local-file-flow",alg:"RS256",use:"sig"}]});
      assert.equal(String(target), provider+"/chat/completions", "no external requests, including image providers");
      const input = JSON.parse(options.body);
      const tools = input.tools?.map(x=>x.function.name) || [];
      assert.ok(imageTools.every(name=>!tools.includes(name)), "no image tool offered for the text-file turn");
      const terminal = input.messages.find(m=>m.role==="tool"&&m.tool_call_id==="file_terminal_call");
      const receipt = input.messages.find(m=>m.role==="tool"&&m.tool_call_id==="file_export_call");
      if (receipt) {
        const result = JSON.parse(receipt.content);
        assert.equal(result.ok,true,receipt.content);
        assert.ok(receipt.content.length < 2000, "the model gets a metadata receipt, not the file");
        return say("Файл прикреплён.");
      }
      if (terminal) {
        const result = JSON.parse(terminal.content);
        assert.equal(result.ok,true,terminal.content);
        assert.ok(tools.includes("share_workspace_file"));
        return toolCall("file_export_call","share_workspace_file",{path:filename});
      }
      if (input.stream === false) return Response.json({choices:[{message:{content:'{"tool":"none"}'}}]});
      assert.ok(tools.includes("debian_terminal"));
      return toolCall("file_terminal_call","debian_terminal",{command});
    };
    const response = await POST(new Request("http://127.0.0.1/api/index?__path=chat", {
      method:"POST",
      headers:{"content-type":"application/json",authorization:"Bearer "+tokenFor(owner)},
      body: JSON.stringify(body),
    }));
    assert.equal(response.status,200);
    return await response.text();
  } finally { globalThis.fetch = previous; }
}

before(async () => {
  vite = await createServer({root, configFile:root+"vite.config.ts", logLevel:"error",
    server:{host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
  await vite.listen();
  origin = "http://127.0.0.1:"+vite.httpServer.address().port;
  browser = useWebKit ? await webkit.launch() : await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args:["--disable-dev-shm-usage","--disable-gpu","--disable-background-networking","--disable-component-update",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
});
after(async () => { await browser?.close(); await vite?.close(); });

test((useWebKit ? "iPhone-profile WebKit" : "Android-profile Chromium") + ": the reported text-file request downloads 18 MiB, without a picture", {timeout:120_000}, async t => {
  const owner = "chat_file_fixture_" + randomUUID();
  const context = await browser.newContext({...devices[useWebKit ? "iPhone 13" : "Pixel 7"],
    locale:"en-US",reducedMotion:"reduce",serviceWorkers:"block"});
  t.after(() => context.close());
  await context.addInitScript(uid => {
    localStorage.setItem("igseek:local_user", JSON.stringify({uid,email:"file@example.invalid",displayName:"File fixture",token:"local_file_fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");
    localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:lang","en");
  },owner);
  const page = await context.newPage();
  const errors = [];
  let requests = 0;
  let dispatcherError;
  page.on("pageerror", e => errors.push(e.message));
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort("blockedbyclient");
    if (url.pathname === "/api/chat") {
      try {
        requests++;
        const body = route.request().postDataJSON();
        assert.equal(body.messages.filter(m=>m.role==="user").at(-1)?.content,prompt);
        const wire = await endToEndDispatcher({...body,model:"instinct",agent:"coder"},owner);
        assert.doesNotMatch(wire, /^event: (?:image|generated_image|web_image|error)$/m);
        assert.doesNotMatch(wire, /"tool":"(?:generate_image|edit_image|find_web_image)"/);
        assert.match(wire,/"tool":"debian_terminal","state":"complete"/);
        assert.match(wire,/^event: workspace_file/m);
        assert.match(wire,/Файл прикреплён/);
        return route.fulfill({ contentType:"text/event-stream",body:wire });
      } catch (error) {
        dispatcherError = error;
        return route.fulfill({status:500,json:{error:"terminal file test fixture failed"}});
      }
    }
    if (url.pathname.startsWith("/api/")) return route.fulfill({
      json:{ok:true,data:{},items:[],files:[],messages:[],projects:[]},
    });
    return route.continue();
  });
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded",timeout:60_000});
  const composer = page.getByRole("textbox",{name:"Message text",exact:true});
  await composer.fill(prompt);
  await page.getByRole("button",{name:"Send",exact:true}).click();
  const card = page.getByTestId("workspace-file-card");
  await card.waitFor({timeout:25_000}).catch(error=>{throw dispatcherError || error});
  const expectedFilename = card.getByText(filename,{exact:true});
  await expectedFilename.waitFor();
  assert.equal(requests,1);
  const started = page.waitForEvent("download");
  await card.getByRole("button",{name:/^Download/i}).click();
  const download = await started;
  assert.equal(download.suggestedFilename(),filename);
  const actualHash = createHash("sha256");
  let size=0;
  for await (const chunk of await download.createReadStream()) {
    size += chunk.length;
    actualHash.update(chunk);
  }
  assert.equal(size,expectedBytes);
  assert.equal(actualHash.digest("hex"),expectedHash);
  assert.equal(await page.evaluate(data=>JSON.stringify(localStorage).includes(data),line.toString("base64").slice(0,20)),false);
  assert.deepEqual(errors,[]);
});
