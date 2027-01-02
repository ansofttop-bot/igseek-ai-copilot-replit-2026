import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve} from 'node:path';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from 'playwright-core';
const root=fileURLToPath(new URL('../../',import.meta.url));let server,browser,origin,cacheDir;
before(async()=>{cacheDir=await mkdtemp(resolve(tmpdir(),'origin9-milan-vite-'));server=await createServer({root,cacheDir,configFile:false,logLevel:'error',plugins:[react()],resolve:{alias:[{find:'@/hooks/useVoiceInput',replacement:resolve(root,'tests/browser/origin14-voice-fixture.ts')},{find:'@/lib/firebase',replacement:resolve(root,'tests/browser/creator-cabinet-test-auth.ts')},{find:'@',replacement:resolve(root,'src')}]},server:{host:'127.0.0.1',port:0}});await server.listen();origin='http://127.0.0.1:'+server.httpServer.address().port;browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']})});
after(async()=>{await browser?.close();await server?.close();if(cacheDir)await rm(cacheDir,{recursive:true,force:true})});
async function setup(t,allowed,configured){const ctx=await browser.newContext({viewport:{width:360,height:800},serviceWorkers:'block'});t.after(()=>ctx.close());await ctx.routeWebSocket('**/*',ws=>{if(new URL(ws.url()).host===new URL(origin).host)ws.connectToServer();else ws.close()});let calls=[];await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();if(u.pathname==='/api/chat'){assert.equal(u.searchParams.get('purpose'),'origin9-milan-preview');assert.equal(r.request().headers().authorization,'Bearer fixture-token');const body=r.request().postDataJSON();calls.push(body);if(!allowed)return r.fulfill({status:403,json:{ok:false,code:'origin_forbidden'}});if(body.action==='status')return r.fulfill({json:{ok:true,model:'igseek-origin-9b-v5',experimental:true,configured}});assert.equal(configured,true);assert.equal(body.messages.at(-1).role,'user');return r.fulfill({json:{ok:true,model:'igseek-origin-9b-v5',text:body.messages.at(-1).content.startsWith('/convert')?'20 m/s':'4',...(body.messages.at(-1).content.startsWith('/convert')?{toolReceipt:{name:'convert_units',ok:true}}:{})}});}return r.continue()});const page=await ctx.newPage();await page.goto(origin+'/tests/browser/origin9-milan-fixture.html');return {page,calls};}

test("unauthorized model never appears in picker",async t=>{const {page,calls}=await setup(t,false,false);await page.waitForFunction(()=>window.setCreatorTestOwner);await page.waitForTimeout(300);assert.equal(calls.length,1);assert.equal(await page.getByTestId("origin9-milan-model-choice").count(),0)});
test("authorized offline model is disabled",async t=>{const {page,calls}=await setup(t,true,false);const row=page.getByTestId("origin9-milan-model-choice");await row.waitFor();assert.equal(await row.isEnabled(),false);assert.equal(calls.length,1)});
test("normal picker selects model and actual client sends verified text",async t=>{const {page,calls}=await setup(t,true,true);await page.getByTestId("origin9-milan-model-choice").click();await page.getByRole("textbox",{name:/Message|Текст/i}).fill("2+2");await page.getByRole("button",{name:/^Send$|^Отправить$/i}).click();await page.getByRole("log").getByText("4",{exact:true}).waitFor();assert.deepEqual(calls.at(-1),{action:"chat",messages:[{role:"user",content:"2+2"}]});await page.getByRole("button",{name:"Choose model"}).click();assert.equal(await page.getByTestId("origin9-milan-model-choice").getAttribute("aria-pressed"),"true")});

test("mobile Origin tool menu only prefills; one send, correct authenticated route, and a real receipt label",async t=>{const {page,calls}=await setup(t,true,true);await page.getByTestId("origin9-milan-model-choice").click();await page.getByRole("button",{name:/^Tools$|^Инструменты$/i,exact:true}).click();await page.getByRole("button",{name:"Convert units",exact:true}).click();assert.equal(await page.getByRole("textbox").inputValue(),"/convert 72 km/h to m/s");assert.equal(calls.length,1);await page.getByRole("button",{name:/^Send$|^Отправить$/i}).click();await page.getByRole("log").getByText("20 m/s",{exact:true}).waitFor();assert.equal(await page.getByTestId("tool-receipt").textContent(),"convert_units: done");assert.equal(calls.length,2);assert.deepEqual(calls.at(-1),{action:"chat",messages:[{role:"user",content:"/convert 72 km/h to m/s"}]})});

test("staff picker keeps legacy and new model choices visibly separate, with only V5 selected",async t=>{
 const {page,calls}=await setup(t,true,true);
 assert.equal(await page.getByTestId("origin14-model-choice").count(),1);
 assert.equal(await page.getByTestId("origin-model-choice").count(),1);
 await page.getByTestId("origin9-milan-model-choice").click();
 await page.getByRole("button",{name:"Choose model"}).click();
 assert.equal(await page.getByTestId("origin9-milan-model-choice").getAttribute("aria-pressed"),"true");
 assert.equal(await page.getByTestId("origin14-model-choice").getAttribute("aria-pressed"),"false");
 assert.equal(await page.getByTestId("origin-model-choice").getAttribute("aria-pressed"),"false");
 assert.equal(calls.length,1);
});
