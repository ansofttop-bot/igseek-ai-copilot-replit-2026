import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {preview} from 'vite';
const root=fileURLToPath(new URL('../../',import.meta.url));let browser,server,origin=process.env.IGSEEK_TEST_URL;
before(async()=>{if(!origin){server=await preview({root,configFile:root+'vite.config.ts',logLevel:'error',build:{outDir:process.env.IGSEEK_TEST_OUT_DIR||root+'dist/public'},preview:{host:'127.0.0.1',port:0}});origin=`http://127.0.0.1:${server.httpServer.address().port}`;}
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking']});});
after(async()=>{await browser?.close();await server?.close();});
// Correct explanations and answers, with a topic-balanced distinct bank.
const bank={title:'Арифметика',questions:['Сложение','Умножение'].flatMap((topic,t)=>[1,2,3].map(d=>{
 const a=3*d,b=d+1,op=t?'×':'+',answer=t?a*b:a+b, alt=t?(a+1)*b:a+1+b;
 return {topic,difficulty:d,question:`${a} ${op} ${b} = ?`,options:[String(answer-1),String(answer),String(answer+2)],correctIndex:1,explanation:`${a} ${op} ${b} = ${answer}`,
   followUp:{question:`${a+1} ${op} ${b} = ?`,options:[String(alt),String(alt+2),String(alt-1)],correctIndex:0,explanation:`${a+1} ${op} ${b} = ${alt}`}};
}))};
const artifact={id:'quiz_browser_fixture',title:bank.title,language:'igseek_quiz',content:JSON.stringify(bank)};
const frame=(event,data)=>`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
async function open(t,{tab,mobile,ru,wrongArtifact=false,sourceText}) {
 const ctx=await browser.newContext({locale:ru?'ru-RU':'en-US',viewport:mobile?{width:360,height:800}:{width:1100,height:850},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',reducedMotion:'reduce'});t.after(()=>ctx.close());
 await ctx.addInitScript(({ru})=>{localStorage.setItem('igseek:local_user',JSON.stringify({uid:'local_quiz_browser',displayName:'Fixture',email:'quiz@example.invalid',token:'fixture'}));for(const [k,v] of Object.entries({clean_slate_v6:'1',has_logged_in:'1',lang:ru?'ru':'en',theme:ru?'dark':'light'}))localStorage.setItem('igseek:'+k,v);},{ru});
 const supplied=sourceText?{...artifact,content:JSON.stringify({...bank,questions:bank.questions.map(q=>({...q,evidence:sourceText,followUp:{...q.followUp,evidence:sourceText}}))})}:artifact;
 const page=await ctx.newPage();page.setDefaultTimeout(16000);const calls=[],errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
 await ctx.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
  if(url.pathname==='/api/background-chat')return route.fulfill({status:503,json:{code:'background_unavailable'}});
  if(url.pathname==='/api/chat'){calls.push(route.request().postDataJSON());return route.fulfill({contentType:'text/event-stream',body:frame('artifact',wrongArtifact?{...artifact,content:'{"title":"bad","questions":[]}'}:supplied)+frame('delta','Quiz ready.')+frame('done',{})});}
  if(url.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});return route.continue();});
 await page.goto(origin+'/app?tab='+tab,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!document.getElementById('ig-launch'));
 const input=page.locator('form.seek-compose textarea').last();await input.waitFor();await input.fill(sourceText?`Сделай интерактивный тест по расшифровке.\nРасшифровка: ${sourceText}`:ru?'Сделай интерактивный тест по арифметике.':'Create an interactive quiz about arithmetic.');
 await page.locator('form.seek-compose button[type=submit]').last().click();await page.getByText('Quiz ready.',{exact:true}).waitFor();
 return {page,card:page.locator('[data-learning-quiz]'),calls};
}
test('mobile Assistant: adaptive practice, explanations, distinct retry, partial topic map and reinforcement, no provider retry',async t=>{
 const {page,card,calls}=await open(t,{tab:'assistant',mobile:true,ru:true});await card.waitFor();assert.equal(calls.length,1);
 await card.getByRole('button',{name:'Начать тренировку'}).click();const q=card.locator('[data-quiz-question]');assert.equal(await q.getAttribute('data-difficulty'),'2');const first=await q.innerText();
 assert.equal(await card.locator('[role=timer]').count(),0);await card.locator('[data-quiz-choice="0"]').click();
 await card.locator('[data-correct=false]').waitFor();assert.match(await card.locator('[data-correct=false]').innerText(),/6 \+ 3 = 9/);
 await card.getByRole('button',{name:'Решить похожее задание'}).click();assert.notEqual(await q.innerText(),first);assert.equal(await q.getAttribute('data-quiz-kind'),'followup');
 await card.locator('[data-quiz-choice="1"]').click();await card.getByRole('button',{name:'Следующий вопрос'}).click();assert.equal(await q.getAttribute('data-difficulty'),'1');
 await card.locator('[data-quiz-choice="1"]').click();await card.getByRole('button',{name:'Завершить и посмотреть результаты'}).click();assert.match(await card.locator('[data-quiz-score]').innerText(),/1 \/ 3/);
 assert.equal(await card.locator('[data-quiz-topic]').count(),2);assert.match(await card.locator('[data-quiz-topic="Умножение"]').innerText(),/Не проверено/);
 assert.equal(await card.locator('[data-quiz-review]').count(),3);await card.locator('[data-quiz-review] summary').first().click();await card.locator('[data-quiz-review] details[open] .ig-quiz-reveal').waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.equal(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
 await page.addStyleTag({content:'html{font-size:200%!important}'});assert.equal(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
 await card.getByRole('button',{name:'Пройти заново'}).click();assert.equal(await q.innerText(),first);assert.equal(calls.length,1);
});
test('desktop Chat: timed blitz expiration, exactly three lives, no repeated model calls, restart',async t=>{
 const {page,card,calls}=await open(t,{tab:'chat',mobile:false,ru:false});await card.waitFor();await page.clock.install();
 await card.getByRole('button',{name:'Start blitz'}).click();assert.equal(await card.locator('[data-life=remaining]').count(),3);await card.locator('[role=timer]').waitFor();
 await page.clock.fastForward(26000);await card.getByText('Time is up',{exact:true}).waitFor();assert.equal(await card.locator('[data-life=remaining]').count(),2);
 await card.getByRole('button',{name:'Try a similar question'}).click();await card.locator('[data-quiz-choice="1"]').click();assert.equal(await card.locator('[data-life=remaining]').count(),1);
 await card.getByRole('button',{name:'Next question'}).click();await card.locator('[data-quiz-choice="0"]').click();assert.equal(await card.locator('[data-life=remaining]').count(),0);
 await card.getByRole('button',{name:'See results',exact:true}).click();assert.match(await card.locator('[data-quiz-score]').innerText(),/0 \/ 3/);assert.match(await card.locator('[data-quiz-gap-map]').innerText(),/timed out: 1/);
 await card.getByRole('button',{name:'Change mode'}).click();await card.getByRole('button',{name:'Start practice'}).click();assert.equal(await card.locator('[role=timer]').count(),0);assert.equal(calls.length,1);
});
test('invalid quiz cannot launch or display a counterfeit graded session',async t=>{
 const {card,calls}=await open(t,{tab:'assistant',mobile:false,ru:false,wrongArtifact:true});assert.equal(await card.count(),0);assert.equal(calls.length,1);
});

test('Assistant source-scoped quiz remains interactive; evidence shown, source not copied into ordinary local transcript',async t=>{
 const sourceText='Сложение объединяет слагаемые, умножение повторяет одно и то же слагаемое.';
 const {page,card,calls}=await open(t,{tab:'assistant',mobile:false,ru:true,sourceText});await card.waitFor();assert.equal(calls.length,1);
 await card.getByRole('button',{name:'Начать тренировку'}).click();await card.locator('[data-quiz-choice="1"]').click();
 assert.match(await card.locator('.ig-quiz-feedback').innerText(),/Сложение объединяет слагаемые/);
 assert.ok(await page.evaluate(text=>!(localStorage.getItem('igseek:assistant-chat:v1:local_quiz_browser')||'').includes(text),sourceText));
 assert.equal(calls.length,1);
});
