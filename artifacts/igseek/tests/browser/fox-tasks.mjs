// Production /app entry point with a synthetic Firebase identity and Firestore
// Flow snapshot. All requests stay local; no cloud account or data is touched.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const { chromium, devices } = createRequire(import.meta.url)("playwright-core");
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
          if (state.manual) {
            state.sample = (mode,rows=[]) => ["server","cache","pending"].includes(mode)
              ? next({metadata:{fromCache:mode==="cache",hasPendingWrites:mode==="pending"},docs:rows.map(r=>({id:r.id,data:()=>r}))})
              : failure({code:mode,message:"PRIVATE_FIXTURE_DIAGNOSTIC",stack:"PRIVATE_FIXTURE_TRACE",details:"PRIVATE_FIXTURE_QUERY"});
            return () => { state.sample = null; state.closed++; };
          }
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

async function fixture(t, {offline=false,mobile=false,manual=false,local=tasks}={}) {
  const ctx=await browser.newContext({...(mobile ? devices["Pixel 7"] : {viewport:{width:1280,height:800}}),
    locale:"en-US", serviceWorkers:"block", reducedMotion:"reduce"});
  t.after(()=>ctx.close());
  await ctx.addInitScript(({offline,tasks,manual,local})=>{
    localStorage.setItem("igseek:clean_slate_v6","1");
    localStorage.setItem("igseek:lang","en");
    localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:flow_tasks",JSON.stringify(local));
    window.__foxFixture = {offline,tasks,manual,queries:[],closed:0};
  }, {offline,tasks,manual,local});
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

test("owner can export a plan reminder without running it; draft cancellation is local", {timeout:160_000}, async t=>{
  const {page,flowPosts}=await fixture(t,{mobile:true});
  await page.getByRole("button",{name:"Open Assistant menu",exact:true}).tap();
  const dialog=page.getByRole("dialog",{name:"Assistant menu",exact:true});
  const toggle=dialog.getByRole("button",{name:"Remind me about a task",exact:true});
  await toggle.tap();
  await dialog.getByRole("button",{name:"Download .ics"}).tap();
  await dialog.getByText("Choose a task.",{exact:true}).waitFor();
  await dialog.getByRole("combobox").selectOption("pending-approval");
  const field=dialog.locator('input[type="datetime-local"]');
  await field.fill("2000-01-01T10:00");
  await dialog.getByRole("button",{name:"Download .ics"}).tap();
  await dialog.getByText("Choose a future time.",{exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Close form"}).tap();
  await toggle.tap();
  assert.equal(await dialog.getByRole("combobox").inputValue(),"");
  await dialog.getByRole("combobox").selectOption("pending-approval");
  const year=new Date().getFullYear()+2;
  await field.fill(year+"-02-01T10:15");
  const wait=page.waitForEvent("download");
  await dialog.getByRole("button",{name:"Download .ics"}).tap();
  const file=await wait;
  assert.equal(file.suggestedFilename(),"igseek-reminder.ics");
  const {readFile}=await import("node:fs/promises");
  const bytes=await readFile(await file.path(),"utf8");
  assert.match(bytes,/SUMMARY:Review proposal\r\n/);
  assert.match(bytes,/BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:PT0M/);
  assert.doesNotMatch(bytes,/fox_fixture|pending-approval|Other account|Fixture plan goal/);
  await dialog.getByText(/IGseek can’t verify import or delivery/).waitFor();
  assert.equal(flowPosts(),0);
});

async function openManualTasks(t) {
  const { page, flowPosts } = await fixture(t, { manual:true, local:[] });
  const button = page.getByRole("button",{name:"Open Assistant menu",exact:true});
  await button.waitFor();
  await page.clock.install();
  await button.click();
  const dialog=page.getByRole("dialog",{name:"Assistant menu",exact:true});
  const subscribed = n => page.waitForFunction(n => window.__foxFixture.queries.length === n &&
    typeof window.__foxFixture.sample === "function", n);
  await subscribed(1);
  const emit = (mode,rows=[]) => page.evaluate(([mode,rows])=>window.__foxFixture.sample(mode,rows),[mode,rows]);
  return { page, dialog, subscribed, emit, flowPosts };
}

test("an empty cached snapshot stays local after the deadline; retry can receive server tasks", {timeout:140_000},async t=>{
  const {page, dialog, emit, subscribed, flowPosts}=await openManualTasks(t);
  await emit("cache");
  const empty=dialog.getByText("No tasks in the local copy",{exact:true});
  await empty.waitFor();
  await page.clock.fastForward(6500);
  assert.equal(await empty.isVisible(),true);
  assert.equal(await dialog.getByRole("alert").count(),0);
  assert.equal(await dialog.getByText("No tasks yet",{exact:true}).count(),0);
  await emit("unavailable");
  assert.equal(await empty.isVisible(),true);
  await dialog.getByRole("button",{name:"Refresh tasks",exact:true}).click();
  await subscribed(2);
  await emit("server",[row("verified","completed","Verified plan")]);
  await dialog.getByText("Verified plan",{exact:true}).waitFor();
  assert.equal(await empty.count(),0);
  assert.equal(flowPosts(),0);
});

test("no snapshot, denied and signed-out have distinct statuses; cached titles never survive access loss", {timeout:140_000},async t=>{
  const {page, dialog, emit, subscribed, flowPosts}=await openManualTasks(t);
  await page.clock.fastForward(6500);
  await dialog.getByText("Could not load your tasks.",{exact:true}).waitFor();
  assert.equal(await dialog.getByText("No tasks yet",{exact:true}).count(),0);
  await dialog.getByRole("button",{name:"Retry",exact:true}).click();
  await subscribed(2);
  await emit("cache",[row("cached","completed","Local plan")]);
  await dialog.getByText("Local plan",{exact:true}).waitFor();
  await page.evaluate(()=>{window.__foxFixture.late=window.__foxFixture.sample});
  await emit("permission-denied");
  await dialog.getByText("You don’t have access to this task list.",{exact:true}).waitFor();
  assert.equal(await dialog.getByText("Local plan",{exact:true}).count(),0);
  await page.evaluate(record=>window.__foxFixture.late("cache",[record]),row("stale","completed","Late plan"));
  await page.clock.fastForward(6500);
  assert.equal(await dialog.getByText("Late plan",{exact:true}).count(),0);
  await dialog.getByRole("button",{name:"Retry",exact:true}).click();
  await subscribed(3);
  await emit("cache",[row("old","completed","Cached after denial")]);
  await page.clock.fastForward(6500);
  assert.equal(await dialog.getByText("Cached after denial",{exact:true}).count(),0);
  await dialog.getByText("You don’t have access to this task list.",{exact:true}).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"detached"});
  await page.getByRole("button",{name:"Open Assistant menu",exact:true}).click();
  await subscribed(4);
  await page.evaluate(rows=>localStorage.setItem("igseek:flow_tasks",JSON.stringify(rows)),
    [row("stored","completed","Private offline title")]);
  await page.clock.fastForward(6500); // No snapshot on the new subscription.
  await dialog.getByText("You don’t have access to this task list.",{exact:true}).waitFor();
  assert.equal(await dialog.getByText("Private offline title",{exact:true}).count(),0);
  await emit("pending",[row("held","completed","Uncommitted title")]);
  assert.equal(await dialog.getByText("Uncommitted title",{exact:true}).count(),0);
  await dialog.getByText("You don’t have access to this task list.",{exact:true}).waitFor();
  await emit("server",[row("restored","completed","Access restored")]);
  await dialog.getByText("Access restored",{exact:true}).waitFor();
  await emit("unauthenticated");
  await dialog.getByRole("button",{name:"Sign in",exact:true}).waitFor();
  assert.equal(await dialog.getByText("Access restored",{exact:true}).count(),0);
  assert.equal(await dialog.getByText("Local plan",{exact:true}).count(),0);
  assert.equal(flowPosts(),0);
});

test("task-load failures expose distinct safe hints and never render or log raw backend details", {timeout:140_000},async t=>{
  const {page, dialog, emit, subscribed, flowPosts}=await openManualTasks(t);
  const logs=[];
  page.on("console",message=>logs.push(message.text()));
  const error=dialog.getByRole("alert");
  const hint=dialog.getByTestId("fox-task-load-diagnostic");
  let subscriptions=1;
  async function check(reason,text){
    await error.waitFor();
    assert.equal(await error.getAttribute("data-task-read-issue"),reason);
    assert.equal(await hint.innerText(),text);
    assert.equal(await dialog.getByText("No tasks yet",{exact:true}).count(),0);
    assert.doesNotMatch(await dialog.innerText(),/PRIVATE_FIXTURE|fox_fixture/);
    assert.ok(await dialog.getByRole("button",{name:"Retry",exact:true}).isEnabled());
  }
  async function retry(){
    await dialog.getByRole("button",{name:"Retry",exact:true}).click();
    await subscribed(++subscriptions);
    assert.equal(await hint.count(),0);
  }
  await page.clock.fastForward(6500);
  await check("timeout","A task response did not arrive in time. Try again.");
  await retry(); await emit("resource-exhausted");
  await check("resource-limit","The task service has reached a resource limit. Try again later.");
  await retry(); await emit("unavailable");
  await check("temporary-unavailable","The task service is temporarily unavailable. Try again later.");
  await retry(); await emit("deadline-exceeded");
  await check("timeout","A task response did not arrive in time. Try again.");
  await retry(); await emit("failed-precondition"); await subscribed(++subscriptions);
  await emit("failed-precondition");
  await check("query-unavailable","The task list is not available from the service yet. Try again later.");
  await retry(); await emit("raw-PRIVATE_FIXTURE_CODE");
  await check("unknown","Try again later. Your tasks have not been marked empty.");
  await retry(); await emit("failed-precondition"); await subscribed(++subscriptions);
  await emit("unavailable");
  await check("temporary-unavailable","The task service is temporarily unavailable. Try again later.");
  await retry(); await emit("server");
  await dialog.getByText("No tasks yet",{exact:true}).waitFor();
  assert.equal(await hint.count(),0);
  assert.equal(await error.count(),0);
  assert.ok((await page.evaluate(()=>window.__foxFixture.queries)).every(q=>
    q.limit===24 && q.filters.length===1 && q.filters[0][0]==="userId" && q.filters[0][1]===uid));
  assert.equal(flowPosts(),0);
  assert.doesNotMatch(logs.join("\n"),/PRIVATE_FIXTURE/);
});
