import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import vm from "node:vm";

// Run the actual card handlers and API adapters without signing in or modifying user data.
test("Assistant confirmation dispatches the intended Google HTTP request only", async () => {
  const { build } = createRequire(new URL("../../api-server/package.json", import.meta.url))("esbuild");
  const src = new URL("../src/", import.meta.url).pathname;
  const bundle = await build({
    entryPoints: [src + "components/assistant/AssistantWorkspaceCard.tsx"],
    alias: { "@": src }, bundle: true, write: false, format: "iife", globalName: "cards",
    jsx: "transform", jsxFactory: "element", jsxFragment: "fragment",
    plugins: [{
      name: "test-ui",
      setup(builder: any) {
        builder.onResolve({filter: /^(react|lucide-react|.*\/(plugins-store|google-workspace-auth))$/},
          ({path}: any) => ({path, namespace:"fixture"}));
        builder.onLoad({filter: /.*/, namespace:"fixture"}, () => ({contents:"module.exports = globalThis.fixture"}));
      }
    }],
  });
  const calls: any[] = [];
  let click: any;
  let responseStatus = 200;
  const states: any[] = [];
  const context: any = {
    Headers, Response, URLSearchParams, Date, fragment: "fragment",
    // Keyboard activation supplies a MouseEvent with detail 0 (no pointer focus transfer).
    element: (tag: string, props: any) => { if (tag === "button") click = () => props.onClick({ detail: 0 }); },
    window: { sessionStorage: (() => { const map = new Map<string,string>(); return {getItem:(k:string)=>map.get(k) ?? null, setItem:(k:string, v:string)=>map.set(k,v),removeItem:(k:string)=>map.delete(k)}; })() },
    fixture: {
      useRef: (v: any) => ({current:v}),
      useEffect() {}, parseGoogleApiError:(r:Response)=>`Fixture HTTP ${r.status}`, getGitHubConnection: () => null, getWorkspaceAccessToken: () => "fixture",
      getWorkspaceUserEmail: () => "demo@example.com",
      useState: (v: any) => [typeof v === "function" ? v() : v, (state: any) => states.push(state)],
    },
    fetch: async (url: string, init: RequestInit) => {
      calls.push([init.method || "GET", new URL(url).pathname, init.body && JSON.parse(String(init.body)),
        new Headers(init.headers).get("Authorization")]);
      return Response.json({id:"abc", calendars:{primary:{busy:[]}}}, {status:responseStatus});
    },
  };
  vm.runInNewContext(bundle.outputFiles[0].text, context);
  async function run(card: any, method?: string, suffix?: string, body?: any) {
    calls.length = states.length = 0;
    click = null;
    context.cards.AssistantWorkspaceCard({card, isEn:true});
    click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(states.filter(v => ["running","done","error"].includes(v)), ["running", method ? "done" : "error"], JSON.stringify(states));
    assert.equal(calls.length, method ? 1 : 0);
    if (!method) return;
    assert.equal(calls[0][0], method);
    assert.ok(calls[0][1].endsWith(suffix), calls[0][1]);
    assert.equal(calls[0][3], "Bearer fixture");
    if (body) assert.deepEqual(calls[0][2], body);
  }
  await run({kind:"calendar",action:"update",eventId:"abc",location:"Room"}, "PATCH", "/events/abc", {location:"Room"});
  await run({kind:"calendar",action:"check_free_busy"}, "POST", "/freeBusy");
  await run({kind:"tasks",action:"update",taskId:"abc",description:"Note"}, "PATCH", "/tasks/abc", {notes:"Note"});
  await run({kind:"tasks",action:"complete",taskId:"abc"}, "PATCH", "/tasks/abc");
  await run({kind:"gmail",action:"read",messageId:"abc"}, "GET", "/messages/abc");
  await run({kind:"gmail",action:"trash",messageId:"abc"}, "POST", "/messages/abc/trash");
  await run({kind:"gmail",action:"trash",to:"demo@example.com"});
  await run({kind:"tasks",action:"delete"});
  await run({kind:"calendar",action:"update"});
  await run({kind:"calendar",action:"create",summary:"fixture"});
  await run({kind:"calendar",action:""});
  await run({kind:"tasks",action:"create",title:"   "});
  await run({kind:"calendar",action:"create",summary:"fixture", startTime:"2027-01-03T10:00:00Z",endTime:"2027-01-03T09:30:00Z"});
  const card = {id:"c1",kind:"calendar",action:"create",summary:"Fixture meeting",startTime:"2027-01-03T10:00:00Z",endTime:"2027-01-03T10:30:00Z"};
  await run(card, "POST", "/events", {summary:card.summary,start:{dateTime:card.startTime},end:{dateTime:card.endTime}});
  calls.length = 0;
  const render = (turnScope: string) => context.cards.AssistantWorkspaceCard({card,isEn:true,turnScope});
  render("owner:turn1"); click(); click(); // same tick before React renders disabled
  await new Promise(resolve => setImmediate(resolve));
  click(); render("owner:turn1"); click(); // even a remount in the same tab
  assert.equal(calls.length, 1, 'one reviewed write, one request');
  responseStatus = 503;
  render("owner:turn2"); click(); await new Promise(resolve => setImmediate(resolve));
  render("owner:turn2"); click(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 2, 'an ambiguous Google error must not repeat the write');
  responseStatus = 200;
  context.cards.AssistantWorkspaceCard({card:{id:"r1",kind:"tasks",action:"list"},isEn:true,turnScope:"owner:turn3"});
  click(); await new Promise(resolve => setImmediate(resolve)); click(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 4, 'explicit read-only refresh remains available');
  responseStatus = 429;
  render("owner:turn4"); click(); await new Promise(resolve => setImmediate(resolve));
  responseStatus = 200;
  render("owner:turn4"); click(); await new Promise(resolve => setImmediate(resolve));
  render("owner:turn4"); click(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 6, 'a definitely rejected request can be explicitly retried once it is fixed');
});
