// Dev React catches duplicate keys; use the actual Chat route, mocked transport only.
import assert from "node:assert/strict";
import test from "node:test";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
import {chromium} from "playwright-core";

test("Chat and workspace drawer have disjoint component identity keys", async (t) => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const server = await createServer({root, configFile: root+"vite.config.ts", logLevel:"error", cacheDir:"node_modules/.vite-key-test",
    server:{host:"127.0.0.1",port:0,hmr:false}});
  t.after(() => server.close());
  await server.listen();
  const origin = "http://127.0.0.1:"+server.httpServer.address().port;
  const browser = await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args:["--disable-gpu","--disable-dev-shm-usage"]});
  t.after(() => browser.close());
  const ctx=await browser.newContext({locale:"en-US",viewport:{width:360,height:800},hasTouch:true,isMobile:true,reducedMotion:"reduce",serviceWorkers:"block"});
  await ctx.addInitScript(()=>{
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"air_key_qa",email:"qa@example.invalid",displayName:"QA",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");
    localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:lang","en");
  });
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();const warnings=[];
  page.on("console",m=>{if(/same key|duplicate key/i.test(m.text())) warnings.push(m.text())});
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded",timeout:90000});
  const composer=page.getByRole("textbox",{name:"Message text",exact:true});
  await composer.waitFor({timeout:90000});
  assert.equal(await composer.isVisible(),true);
  assert.deepEqual(warnings,[]);
});
