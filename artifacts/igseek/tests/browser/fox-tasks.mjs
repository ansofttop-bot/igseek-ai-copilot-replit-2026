// Production /app entry point with a synthetic Firebase identity and Firestore
// Flow snapshot. All requests stay local; no cloud account or data is touched.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("../../", import.meta.url));
const uid = "fox_fixture";
const stamp = "2026-07-14T12:00:00Z";
const row = (id, status, title, userId = uid) => ({id, status, title, userId,
  createdAt: stamp, updatedAt: stamp, goal: "Fixture plan goal", autonomy: "assist", steps: [], logs: []});
const tasks = [
  row("pending-approval", "waiting_approval", "Review proposal"),
  row("stale-run", "running", "Previous task"),
  row("saved-report", "completed", "Saved report"),
  row("another-owner", "completed", "Other account secret", "fox_fixture_other"),
];

let vite, browser, origin;
before(async () => {
  vite = await createServer({root, configFile:root + "vite.config.ts", logLevel:"error", server:{host:"127.0.0.1",port:0,hmr:false},
    plugins:[{name:"fox-local-flow-snapshot",enforce:"pre",transform(code,id){
      if (!id.endsWith("/src/lib/firebase.ts")) return;
      return code.replace("  onSnapshot,", "  onSnapshot as firebaseSnapshot,") + `
        function onSnapshot(...args) {
          const [q, options, third] = args;
          const state = window.__foxFixture;
          if (!state || q?._query?.path?.canonicalString() !== "flow_tasks") return firebaseSnapshot(...args);
          state.queries.push({ filters:q._query.filters.map(f=>[f.field.canonicalString(),f.value.stringValue]), limit:q._query.limit });
          const next = typeof options === "function" ? options : third;
          const failure = typeof options === "function" ? third : args[3];
          const timer = setTimeout(()=> {
            if (state.offline) return failure({code:"unavailable"});
            next({metadata:{fromCache:false},docs:state.tasks.map(r=>({id:r.id,data:()=>r}))});
          }, 120);
          return () => {clearTimeout(timer);state.closed++};
        }`;
    }}],
  });
  await vite.listen(); origin = "http://127.0.0.1:" + vite.httpServer.address().port;
  browser = await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args:["--disable-dev-shm-usage","--disable-gpu","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
}, {timeout: 110_000});
after(async()=>{ await browser?.close(); await vite?.close(); });

async function fixture(t, {offline=false,mobile=false}={}) {
  const ctx=await browser.newContext({...(mobile ? devices["Pixel 7"] : {viewport:{width:1280,height:800}}),
    locale:"en-US", serviceWorkers:"block", reducedMotion:"reduce"});
  t.after(()=>ctx.close());
  await ctx.addInitScript(({offline,tasks})=>{
    localStorage.setItem("igseek:clean_slate_v6","1");
    localStorage.setItem("igseek:lang","en");
    localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:flow_tasks",JSON.stringify(tasks));
    window.__foxFixture = {offline,tasks,queries:[],closed:0};
  }, {offline,tasks});
  const now=Math.floor(Date.now()/1000);
  const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
  const token=enc({alg:"none",typ:"JWT"})+"."+enc({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now})+".local-fixture";
  let flowPosts=0;
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());
    if (url.hostname==="identitytoolkit.googleapis.com"){
      const headers={"access-control-allow-origin":origin,"access-control-allow-methods":"POST,GET,OPTIONS",
        "access-control-allow-headers":route.request().headers()["access-control-request-headers"] || "*"};
      if(route.request().method()==="OPTIONS") return route.fulfill({status:204,headers});
      const who={localId:uid,email:"fox@example.invalid",displayName:"Fox fixture",emailVerified:true,
        providerUserInfo:[{providerId:"password",rawId:"fox@example.invalid",email:"fox@example.invalid"}]};
      if(url.pathname.endsWith("accounts:signInWithPassword")) return route.fulfill({headers,json:{...who,idToken:token,refreshToken:"fixture-refresh",expiresIn:"3600",registered:true}});
      if(url.pathname.endsWith("accounts:lookup")) return route.fulfill({headers,json:{users:[who]}});
      if(url.pathname.endsWith("/recaptchaConfig")) return route.fulfill({headers,json:{recaptchaEnforcementState:[]}});
    }
    if(url.origin!==origin) return route.abort("blockedbyclient");
    if(url.pathname==="/__fox_login") return route.fulfill({contentType:"text/html",body:"<!doctype html><title>Local fixture</title>"});
    if(url.pathname.startsWith("/api/")){
      if(url.pathname==="/api/flow" && route.request().method()==="POST") flowPosts++;
      return route.fulfill({json:{ok:true,data:{},items:[],files:[],projects:[]}});
    }
    return route.continue();
  });
  const page=await ctx.newPage(); page.setDefaultTimeout(22_000);
  await page.goto(origin+"/__fox_login");
  await page.evaluate(async()=>{
    const m=await import("/src/lib/firebase.ts");
    await m.signInWithEmailAndPassword(m.auth,"fox@example.invalid","test-only");
  });
  await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded",timeout:90_000});
  return {page, flowPosts:()=>flowPosts};
}

test("fox opens a scoped task read only on demand; keyboard close stops it; selecting a card opens that plan without running", {timeout:160_000}, async t=>{
  const {page,flowPosts}=await fixture(t);
  const fox=page.getByRole("button",{name:"Open Assistant menu",exact:true});
  await fox.waitFor();
  assert.equal(await page.evaluate(()=>window.__foxFixture.queries.length),0);
  await fox.focus(); await page.keyboard.press("Enter");
  const dialog=page.getByRole("dialog",{name:"Assistant menu",exact:true});
  await dialog.getByText("Review proposal",{exact:true}).waitFor();
  assert.equal(await dialog.getAttribute("data-testid"),"fox-tasks-dialog");
  assert.equal(await dialog.getByText("Other account secret").count(),0);
  assert.equal(await dialog.getByText("Last status: running",{exact:true}).count(),1);
  assert.equal(await dialog.getByText("Running now",{exact:true}).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.__foxFixture.queries),[{filters:[["userId",uid]],limit:24}]);
  await page.keyboard.press("Escape"); await dialog.waitFor({state:"detached"});
  await page.waitForFunction(()=>window.__foxFixture.closed===1);
  assert.equal(await fox.evaluate(el=>document.activeElement===el),true);
  assert.equal(flowPosts(),0);
  await fox.click();
  await dialog.getByRole("button",{name:/Saved report/}).click();
  await page.waitForURL(/mode=plans/);
  await page.getByRole("heading",{name:"Saved report",exact:true}).waitFor();
  assert.equal(await dialog.isVisible(),false);
  await fox.waitFor();
  await page.locator("header [data-workspace-menu]").waitFor();
  assert.equal(flowPosts(),0);
});

test("mobile fox displays only the exact owner’s local cache and a clear offline label", {timeout:150_000},async t=>{
  const {page,flowPosts}=await fixture(t,{offline:true,mobile:true});
  await page.getByRole("button",{name:"Open Assistant menu",exact:true}).tap();
  const dialog=page.getByRole("dialog",{name:"Assistant menu",exact:true});
  await dialog.getByText("Local copy. Current statuses haven’t been verified.",{exact:true}).waitFor();
  await dialog.getByText("Review proposal",{exact:true}).waitFor();
  assert.equal(await dialog.getByText("Other account secret").count(),0);
  assert.equal(await dialog.getByText("Running now",{exact:true}).count(),0);
  const box=await dialog.boundingBox();
  assert.ok(box && box.x>=0 && box.x+box.width<=page.viewportSize().width+1 && box.width>260);
  assert.equal(flowPosts(),0);
});
