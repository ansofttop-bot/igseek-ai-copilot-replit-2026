// Build the actual server with `node artifacts/api-server/build.mjs --vercel-only`
// before running. The provider is mocked; no external model or account access.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {fixture as micro} from './micro-tool-fixture.mjs';
const quiz=(evidence)=>({title:'Учебный тест',questions:[1,2,3].map(d=>({topic:'Сложение',difficulty:d,question:`${d}+1 = ?`,options:[String(d+1),String(d+2),'0'],correctIndex:0,explanation:`${d}+1 = ${d+1}`,...(evidence?{evidence}:{}),followUp:{question:`Начни с ${d} и прибавь один. Что получилось?`,options:[String(d+2),String(d+1),'0'],correctIndex:1,explanation:`1+${d} = ${d+1}`,...(evidence?{evidence}:{})}}))});
const source='Правило: число увеличивается на единицу при прибавлении 1.';
const doc='Пчёлы важны. Пчёлы важны. Нужен вывод.';
const editor={title:'Пчёлы',findings:[{kind:'clarity',quote:'Пчёлы важны. Пчёлы важны.',comment:'Повтор.',rephrase:'Пчёлы важны.'}],sections:[{heading:'Введение',paragraphs:['Пчёлы важны.','Нужен вывод.']}],references:[],missing:['Добавить источник.']};
const contract='7. Компенсация: 100 руб. за каждый день просрочки.';
const audit={version:1,documentType:'contract',findings:[{category:'penalty',severity:'high',quote:contract,interpretation:'Проверить соразмерность.',revision:'Согласовать ограничение.'},{category:'risk',severity:'high',quote:'Несуществующая гарантия 9999 руб.',interpretation:'Выдумка.',revision:'Изменить.'}],marketQuotes:[{quote:contract}]};
const pic='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=';
const wrap=(name,text)=>'<!--IGFILE:'+encodeURIComponent(JSON.stringify({name}))+'-->\n[Document] **'+name+'** (1 KB)\n```text\n'+text+'\n```\n<!--/IGFILE-->';
const frames=(raw)=>raw.split(/\n\n/).flatMap(chunk=>{const event=chunk.match(/^event: (.+)/m)?.[1];const data=chunk.match(/^data: (.+)/m)?.[1];if(!event)return [];try{return [{event,data:JSON.parse(data)}]}catch{return [{event,data}]}});
test('actual chat handler both workspaces; receipts are typed and grounded; provider once, no other tools',async t=>{
 process.env.AIKEYS_API_KEY='local-feature-fixture';process.env.AIKEYS_BASE_URL='https://provider.invalid/v1';
 const {handleChatPost}=await import('../server/_handlers.mjs');let calls=[],answer;
 t.mock.method(globalThis,'fetch',async(url,init)=>{assert.equal(String(url),'https://provider.invalid/v1/chat/completions');calls.push(JSON.parse(String(init.body)));return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]});});
 const ask=async(content,workspace='chat',more={})=>{calls=[];const resp=await handleChatPost(new Request('https://test.invalid/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:[{role:'user',content}],workspace,...more})}));assert.equal(resp.status,200);return frames(await resp.text());};
 const delivered=(r,lang)=>{const a=r.filter(x=>x.event==='artifact');assert.equal(a.length,1,JSON.stringify(r));assert.equal(a[0].data.language,lang);assert.equal(r.at(-1).event,'done');assert.ok(r.some(x=>x.event==='tool_activity'&&x.data.state==='complete'));assert.equal(calls.length,1);assert.equal(calls[0].stream,false);assert.equal(calls[0].tools,undefined);return JSON.parse(a[0].data.content);};
 answer=quiz();delivered(await ask('Сделай тест по сложению','assistant'),'igseek_quiz');
 answer=quiz(source);delivered(await ask('Создай тест по этому тексту: '+source,'assistant'),'igseek_quiz');assert.ok(JSON.stringify(calls[0].messages).includes(source));
 answer=quiz(source);delivered(await ask('Сгенерируй тест по PDF\n'+wrap('math.pdf',source)),'igseek_quiz');assert.ok(JSON.stringify(calls[0].messages).includes(source));
 answer=quiz('Неизвестный материал');let r=await ask('Создай тест по PDF\n'+wrap('math.pdf',source));assert.equal(r.filter(x=>x.event==='artifact').length,0);assert.ok(r.some(x=>x.event==='tool_activity'&&x.data.state==='failed'));
 answer=quiz('Текст с изображения');delivered(await ask('Создай тест по фото','assistant',{assistantSources:[{name:'book.png',text:'[IGseek: selected photo source]'}],userAttachments:[{name:'book.png',dataUrl:pic,type:'image/png'}]}),'igseek_quiz');assert.ok(calls[0].messages.some(x=>Array.isArray(x.content)&&x.content.some(p=>p.type==='image_url'&&p.image_url.url===pic)));
 r=await ask('Создай тест по видео https://www.youtube.com/watch?v=abc');assert.equal(calls.length,0);assert.ok(!r.some(x=>x.event==='artifact'));
 answer=editor;const ed=delivered(await ask('Оформи реферат по ГОСТу: '+doc,'assistant'),'igseek_document');assert.equal(ed.source,doc);
 answer=audit;const ar=delivered(await ask('Проверь договор: '+contract),'igseek_audit');assert.equal(ar.findings[0].source,1);assert.equal(ar.findings[1].source,null);assert.equal(ar.marketQuotes.length,0);
 answer=micro;for(const workspace of ['chat','assistant'])delivered(await ask('Создай калькулятор расчёта плитки для клиентов с полем заявки',workspace),'igseek_microtool');
 r=await ask('Создай полноценный full-stack калькулятор с backend и CRM');assert.equal(calls.length,0);assert.ok(r.some(x=>x.event==='tab_transition_event'&&x.data.targetTab==='engine'));assert.ok(!r.some(x=>x.event==='artifact'));
 answer={unexpected:true};r=await ask('Создай калькулятор');assert.ok(!r.some(x=>x.event==='artifact'));assert.ok(r.some(x=>x.event==='tool_activity'&&x.data.state==='failed'));
});
