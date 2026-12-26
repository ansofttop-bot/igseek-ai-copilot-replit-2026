import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';
const root=fileURLToPath(new URL('../../',import.meta.url));
let server,browser,origin;
before(async()=>{server=await createServer({root,configFile:root+'vite.config.ts',logLevel:'error',server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false}});await server.listen();origin='http://127.0.0.1:'+server.httpServer.address().port;browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});});
after(async()=>{await browser?.close();await server?.close();});
const uid='fixture_branch_account',stamp='2026-01-02T10:00:00Z'; 
const account={user_id:uid,userId:uid};
const chats=[{id:'original',...account,title:'Original branch fixture',chat_type:'chat',chatType:'chat',updated_at:stamp,is_saved:false}];
const original=['Earlier question','Earlier answer','Original question','Original answer'].map((content,position)=>({id:'m'+position,...account,chat_id:'original',chatId:'original',role:position%2?'assistant':'user',content,position,created_at:stamp}));
test('signed-in mobile edit fork: uncertain sync response, exact retry, no model call and original preserved',async t=>{
 const ctx=await browser.newContext({locale:'en-US',viewport:{width:393,height:852},hasTouch:true,isMobile:true,serviceWorkers:'block',reducedMotion:'reduce'});t.after(()=>ctx.close());
 await ctx.addInitScript(()=>{localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1');localStorage.setItem('igseek:lang','en');});
 const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),token=enc({alg:'none',typ:'JWT'})+'.'+enc({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now})+'.local-fixture';
 const store={chats:structuredClone(chats),chat_messages:structuredClone(original)},forks=[],provider=[];
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url()),body=r.request().postData()||'';
   if(u.hostname==='identitytoolkit.googleapis.com'){
     const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'*'};
     if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});const who={localId:uid,email:'review@example.invalid',displayName:'Fixture',emailVerified:true,providerUserInfo:[{providerId:'password',rawId:'review@example.invalid',email:'review@example.invalid'}]};
     if(u.pathname.endsWith('accounts:signInWithPassword'))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:'fixture-refresh',expiresIn:'3600',registered:true}});if(u.pathname.endsWith('accounts:lookup'))return r.fulfill({headers,json:{users:[who]}});if(u.pathname.endsWith('/recaptchaConfig'))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
   }
   if(u.origin!==origin)return r.abort();
   if(u.pathname==='/__branch_sign_in')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'});
   if(u.pathname==='/api/sync'){
    if(r.request().method()==='GET'){const c=u.searchParams.get('collection'),chat=u.searchParams.get('chatId'),id=u.searchParams.get('docId');return r.fulfill({json:{ok:true,durable:true,docs:(store[c]||[]).filter(d=>(!chat||d.chat_id===chat)&&(!id||d.id===id))}});}
    const req=JSON.parse(body);
    if(req.action==='fork_chat'){
      assert.equal(r.request().headers().authorization,'Bearer '+token);forks.push(req);
      if(forks.length===1)return r.fulfill({status:503,json:{code:'branch_storage_unconfirmed'}});
      assert.deepEqual(req,forks[0]);store.chats.push({...account,...req.header,chat_type:'chat',chatType:'chat',is_saved:false});
      for(const [position,id]of req.rowIds.entries()){const {role,content}=req.source[position];store.chat_messages.push({...account,id,chat_id:req.header.id,chatId:req.header.id,position,role,content,created_at:stamp});}
      return r.fulfill({json:{ok:true,durable:true,branchId:req.header.id,rowIds:req.rowIds}});
    }
    return r.fulfill({json:{ok:true,durable:true}});
   }
   if(['/api/chat','/api/background-chat'].includes(u.pathname)){if(r.request().method()!=='GET')provider.push({path:u.pathname,method:r.request().method(),body});return r.fulfill({status:503,json:{code:'fixture_forbidden'}});}
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
   return r.continue();
 });
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/__branch_sign_in');await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.signInWithEmailAndPassword(f.auth,'review@example.invalid','fixture-only');});
 await page.evaluate(async ({chats,original})=>{const svc=await import('/src/lib/firebase-service.ts');svc.writeLocalCollection('chats',Object.fromEntries(chats.map(x=>[x.id,x])));svc.writeLocalCollection('chat_messages',Object.fromEntries(original.map(x=>[x.id,x])));},{chats,original});
 await page.goto(origin+'/app?tab=chat',{waitUntil:'domcontentloaded',timeout:90_000});
 await page.getByRole('button',{name:'Menu',exact:true}).click();
 await page.getByRole('button',{name:'Original branch fixture',exact:true}).click({timeout:25_000});
 const msg=page.getByText('Original question',{exact:true});await msg.waitFor({timeout:30_000}).catch(async e=>{throw Error((await page.locator('body').innerText()).slice(-1800),{cause:e})});
 await msg.scrollIntoViewIfNeeded();const box=await msg.boundingBox(),cdp=await ctx.newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});await page.waitForTimeout(650);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
 await page.getByRole('button',{name:'Edit',exact:true}).click();await page.locator('.seek-feed textarea').fill('Edited question\nNext paragraph unique body');
 await page.getByRole('button',{name:'Save & regenerate',exact:true}).click();const modal=page.getByRole('alertdialog');await modal.waitFor();await modal.getByRole('button',{name:'Continue in a new chat'}).click();await modal.getByRole('alert').waitFor();
 assert.equal(forks.length,1);assert.equal(store.chats.length,1);assert.deepEqual(store.chat_messages,original);assert.deepEqual(provider,[]);
 await modal.getByRole('button',{name:'Continue in a new chat'}).click();await modal.waitFor({state:'detached'});
 assert.equal(await page.getByRole('textbox',{name:'Message text',exact:true}).inputValue(),'Edited question\nNext paragraph unique body');assert.deepEqual(provider,[]);assert.equal(forks.length,2);
 assert.deepEqual(forks[0].source.map(x=>x.content),['Earlier question','Earlier answer','Original question']);assert.ok(!JSON.stringify(forks[0].source).includes('Next paragraph unique body'));assert.equal(await page.getByText('Original answer',{exact:true}).count(),0);
 await page.getByRole('button',{name:'Menu',exact:true}).click();await page.getByRole('button',{name:'Original branch fixture',exact:true}).click();await page.getByText('Original answer',{exact:true}).waitFor();assert.deepEqual(store.chat_messages.filter(x=>x.chat_id==='original'),original);assert.deepEqual(errors,[]);
});
