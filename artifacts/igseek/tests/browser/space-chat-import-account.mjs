import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';
const root=fileURLToPath(new URL('../../',import.meta.url));
let server,browser,origin;
before(async()=>{server=await createServer({root,configFile:root+'vite.config.ts',logLevel:'error',server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false}});await server.listen();origin='http://127.0.0.1:'+server.httpServer.address().port;browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});});
after(async()=>{await browser?.close();await server?.close();});
const uid='fixture_space_recipient',stamp='2026-01-02T10:00:00Z';
const copyId='37da9c77-ef00-4ee7-860f-d0ee0ab94f05',postId='b209d4d0-0012-4c62-832f-8b78af140200',chatId='space-'+copyId;
const o={priceMinor:0,currency:null,buyerLimit:1,copyLimit:1,terms:'Credit original author',buyers:1,sold:1,remaining:0,soldOut:true,checkoutAvailable:false,rootId:postId,rootTitle:'A public story',rootAuthor:'Hazel',rootCreatedAt:stamp,rootPriceMinor:0,rootCurrency:null,sourceId:null,history:[{id:postId,title:'A public story',authorName:'Hazel',createdAt:stamp,priceMinor:0,currency:null,terms:'Credit original author'}]};
const copy={id:copyId,postId,title:'My copy',kind:'chat',authorName:'Hazel',acquiredAt:stamp,priceMinor:0,quantity:1,remainingQuantity:1,offer:o};
const messages=[{role:'user',content:'Where does this chapter begin?'},{role:'assistant',content:'In the library beneath the lighthouse.'}];
test('mobile buyer opens actual My copies button in ordinary chat, reloads without a model call',async t=>{
 const ctx=await browser.newContext({locale:'en-US',viewport:{width:393,height:852},hasTouch:true,isMobile:true,serviceWorkers:'block',reducedMotion:'reduce'});t.after(()=>ctx.close());
 await ctx.addInitScript(()=>{localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1');localStorage.setItem('igseek:lang','en');});
 const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),token=enc({alg:'none',typ:'JWT'})+'.'+enc({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now})+'.local-fixture';
 const store={chats:[],chat_messages:[]},imports=[],publications=[],provider=[];
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url()),body=r.request().postData()||'';
   if(u.hostname==='identitytoolkit.googleapis.com'){
     const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'*'};
     if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});const who={localId:uid,email:'review@example.invalid',displayName:'Fixture',emailVerified:true,providerUserInfo:[{providerId:'password',rawId:'review@example.invalid',email:'review@example.invalid'}]};
     if(u.pathname.endsWith('accounts:signInWithPassword'))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:'fixture-refresh',expiresIn:'3600',registered:true}});if(u.pathname.endsWith('accounts:lookup'))return r.fulfill({headers,json:{users:[who]}});if(u.pathname.endsWith('/recaptchaConfig'))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
   }
   if(u.origin!==origin)return r.abort();
   if(u.pathname==='/__branch_sign_in')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'});
   if(u.pathname==='/api/space'){
     assert.equal(r.request().headers().authorization,'Bearer '+token);if(r.request().method()==='POST'){publications.push(r.request().postDataJSON());return r.fulfill({status:503,json:{code:'fixture_publication_stopped'}});}
     const plain={kind:'chat',messages};
     return r.fulfill({json:u.searchParams.has('library')?{ok:true,items:[copy]}:u.searchParams.get('copy')===copyId?{ok:true,copy:{...copy,snapshot:plain,originalSnapshot:plain}}:{ok:true,items:[],canModerate:false,nextCursor:null}});
   }
   if(u.pathname==='/api/sync'){
     if(r.request().method()==='GET'){const col=u.searchParams.get('collection'),chat=u.searchParams.get('chatId');return r.fulfill({json:{ok:true,durable:true,docs:(store[col]||[]).filter(row=>!chat||row.chat_id===chat)}});}
     const input=JSON.parse(body);
     if(input.action==='import_space_chat'){
       imports.push(input);assert.deepEqual(input,{action:'import_space_chat',copyId});assert.equal(r.request().headers().authorization,'Bearer '+token);
       const account={user_id:uid,userId:uid,created_at:stamp,updated_at:stamp};
       store.chats=[{...account,id:chatId,title:copy.title,chat_type:'chat',is_saved:false}];
       store.chat_messages=messages.map((m,position)=>({...m,...account,id:'imported-'+position,chat_id:chatId,chatId,position}));
       return r.fulfill({json:{ok:true,durable:true,copyId,chatId}});
     }return r.fulfill({json:{ok:true,durable:true}});
   }
   if(['/api/chat','/api/background-chat'].includes(u.pathname)){if(r.request().method()!=='GET')provider.push({path:u.pathname,method:r.request().method(),body});return r.fulfill({status:503,json:{code:'fixture_forbidden'}});}
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
   return r.continue();
 });
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/__branch_sign_in');await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.signInWithEmailAndPassword(f.auth,'review@example.invalid','fixture-only');});
 await page.goto(origin+'/app?tab=space',{waitUntil:'domcontentloaded',timeout:90000});
 await page.locator('[data-space-scope="library"]').click({timeout:60000});
 await page.locator('[data-space-library-copy="'+copyId+'"]').click();
 await page.getByRole('button',{name:/open.*chat/i}).click();
 await page.getByText(messages[1].content,{exact:true}).waitFor({timeout:30000});
 assert.equal(imports.length,1);assert.equal(new URL(page.url()).searchParams.get('tab'),'chat');
 await page.reload({waitUntil:'domcontentloaded'});await page.getByText(messages[0].content,{exact:true}).waitFor({timeout:30000});
 await page.getByRole('button',{name:'More',exact:true}).first().click();await page.locator('[data-space-publish="chat"]').click();
 await page.locator('[data-space-draft-dialog]').waitFor();await page.locator('[data-space-draft-consent]').check();await page.locator('button[data-space-publish]').click();await page.waitForTimeout(100);
 assert.equal(publications.length,1);assert.equal(publications[0].sourceCopyId,copyId);assert.deepEqual(publications[0].snapshot.messages,messages);assert.equal(publications[0].offer.terms,'Credit original author');
 assert.equal(imports.length,1);assert.deepEqual(provider,[]);assert.deepEqual(errors,[]);
});
