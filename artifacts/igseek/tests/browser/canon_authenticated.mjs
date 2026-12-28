/** Synthetic Firebase SDK owner in an isolated Vite-rendered Kitsun tab; no external auth/provider request. */
import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const root=resolve(process.env.IGSEEK_CHECKOUT||process.cwd(),'artifacts/igseek'),require=createRequire(root+'/package.json');
const {chromium}=require('playwright-core'),{createServer,loadConfigFromFile}=await import(pathToFileURL(require.resolve('vite')).href);
const config=await loadConfigFromFile({command:'serve',mode:'development'},root+'/vite.config.ts');
const server=await createServer({...config.config,root,configFile:false,plugins:config.config.plugins.filter(p=>p?.name!=='runtime-error-plugin'),logLevel:'error',server:{...config.config.server,host:'127.0.0.1',port:0,strictPort:false,hmr:false}});
await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
const b=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-dev-shm-usage','--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
try {
 const ctx=await b.newContext({locale:'en',viewport:{width:420,height:880},serviceWorkers:'block'});ctx.setDefaultTimeout(15000);
 await ctx.addInitScript(()=>{localStorage.setItem('igseek:lang','en');localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1')});
 const uid='qa_fiction_owner',email='fixture@example.invalid',now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const token=enc({alg:'none',typ:'JWT'})+'.'+enc({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now})+'.local-fixture';
 const ordinary=[],canons=[],errors=[];
 const a='World is green. Selected excerpt',reply='Unselected private scene QA_EXCLUDED_SCENE.';
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url());
  if(u.hostname==='identitytoolkit.googleapis.com'){
   const h={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':q.headers()['access-control-request-headers']||'*'};
   if(q.method()==='OPTIONS')return r.fulfill({status:204,headers:h});
   const who={localId:uid,email,emailVerified:true,displayName:'Fixture',providerUserInfo:[{providerId:'password',rawId:email,email}]};
   if(u.pathname.endsWith('accounts:signInWithPassword'))return r.fulfill({headers:h,json:{...who,idToken:token,refreshToken:'local-fixture-only',expiresIn:'3600',registered:true}});
   if(u.pathname.endsWith('accounts:lookup'))return r.fulfill({headers:h,json:{users:[who]}});
   return r.fulfill({headers:h,json:{recaptchaEnforcementState:[]}});
  }
  if(u.origin!==origin)return r.abort();
  if(u.pathname==='/__qa_sign_in')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Local fixture</title>'});
  if(u.pathname==='/api/background-chat')return r.fulfill({status:q.method()==='POST'?503:404,json:{code:'background_unavailable'}});
  if(u.pathname==='/api/chat'&&u.searchParams.get('purpose')==='canon'){canons.push({body:q.postDataJSON(),headers:await q.allHeaders()});return r.fulfill({json:{changes:[{id:'f0',text:'World is blue. Selected excerpt'}]}})}
  if(u.pathname==='/api/chat'){ordinary.push(q.postData());return r.fulfill({contentType:'text/event-stream',body:'event: delta\ndata: '+JSON.stringify(reply)+'\n\nevent: done\ndata: {}\n\n'})}
  if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
  return r.continue();
 });
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
 await p.goto(origin+'/__qa_sign_in');await p.evaluate(async email=>{const f=await import('/src/lib/firebase.ts');await f.signInWithEmailAndPassword(f.auth,email,'fixture-only');},email);
 await p.goto(origin+'/app?tab=assistant',{waitUntil:'domcontentloaded'});
 const v=p.locator('.ig-assistant-view'),msg=v.locator('form.seek-compose textarea');
 async function send(s){await msg.fill(s);await v.locator('form.seek-compose button[type=submit]').click()}
 await send(a);await v.getByText(reply,{exact:true}).waitFor();await send('/canon');
 const c=p.locator('[data-igseek-local-tool="canon"] [data-igseek-canon]');await c.getByLabel('Current fact').fill('World is green');
 await c.getByRole('button',{name:'Link excerpts',exact:true}).click();
 const opts=c.getByLabel('From the current material');await opts.waitFor();const val=await opts.locator('option').nth(1).getAttribute('value');
 await opts.selectOption(val);assert.equal(await c.locator('.ig-canon-before').textContent(),a);
 await c.getByRole('button',{name:'Link selected excerpt',exact:true}).click();
 await c.getByLabel('New version of the fact').fill('World is blue');
 await c.getByRole('button',{name:'Preview the impact'}).click();assert.equal(canons.length,0);
 console.log('PASS authenticated Kitsun: selecting and previewing an owned excerpt does not send anything');
 await c.getByRole('button',{name:'Suggest edits with AI'}).click();await c.getByLabel('AI suggestion').waitFor();
 assert.equal(canons.length,1);const q=canons[0];assert.equal(q.headers.authorization,'Bearer '+token);
 assert.equal(q.headers.cookie,undefined);assert.equal(q.headers['x-google-access-token'],undefined);
 assert.deepEqual(q.body,{oldFact:'World is green',newFact:'World is blue',fragments:[{id:'f0',kind:'dialogue',text:a,basis:'World is green'}]});
 assert.ok(!JSON.stringify(q.body).includes('QA_EXCLUDED_SCENE'));assert.equal(await c.locator('input[type=checkbox]').isChecked(),false);
 console.log('PASS one opt-in provider call: opaque handle and only chosen excerpt; no included excluded reply or credentials in body');
 await c.locator('input[type=checkbox]').check();await c.getByRole('button',{name:'Apply (1)',exact:true}).click();
 assert.equal(await v.locator('[data-assistant-bubble="user"]').first().textContent(),a);assert.equal(await v.locator('[data-assistant-bubble="assistant"]').first().textContent(),reply);
 assert.ok(!await p.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('igseek:canon:v1:'))));
 await c.getByRole('button',{name:'Save on device',exact:true}).click();
 await p.waitForFunction(()=>Object.keys(localStorage).filter(k=>k.startsWith('igseek:canon:v1:')).length===1);
 assert.ok(await p.evaluate(uid=>Object.keys(localStorage).filter(k=>k.startsWith('igseek:canon:v1:')).every(k=>k.includes(uid)),uid));
 console.log('PASS model proposal changed selected copy only; original chat unchanged; persistence occurs on explicit save under owner and scope');
 assert.equal(ordinary.length,1);assert.deepEqual(errors,[]);
} finally {await b.close();await server.close()}
