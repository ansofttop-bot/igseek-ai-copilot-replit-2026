import test from 'node:test';
import assert from 'node:assert/strict';
import { CAST_LANGUAGE, CAST_LIMITS as L, castTurnRequestSchema, parseCastProposal, parseCastReply } from '../src/lib/cast-contract.ts';
import { castIntent, createCastProposal } from '../src/lib/cast-intent.ts';
import { readArtifactFrame } from '../src/lib/artifact-payload.ts';
import { isInteractiveFeatureLanguage } from '../src/lib/interactive-feature-intent.ts';
const examples=['Включи Cast','Запусти режим Каст','давай Cast','/cast Обсудим идею','Создай групповой диалог с Анной, Петей и Настей','Enable Cast','Turn on Cast','Create a group chat with Mira and Alex','Включи Cast для Python'];
const ordinary=['Что такое Cast?','Объясни как включить Cast','Не включай Cast','Please do not enable Cast','Выключи Cast','Discuss this without Cast','Привет','Реши 5+7','Сделай SQL cast','Объясни приведение типов','"Enable Cast"','Переведи: Включи Cast','Проанализируй текст: создай групповой диалог','Сгенерируй фото лисы','Сделай обзор Cast','Создай приложение Cast','Создай приложение для группового чата'];
test('exact explicit opt-in and optional suggestions in Russian/English; negations and ordinary prompts are inert',()=>{
 for(const s of examples)assert.equal(castIntent(s),'explicit',s);
 for(const s of ordinary)assert.equal(castIntent(s),null,s);
 for(const s of ['Объясни разные точки зрения.','Рассмотри это с разных сторон','I want different perspectives','Ролевая игра с несколькими персонажами'])assert.equal(castIntent(s),'suggestion',s);
});
test('setup fields are editable, bounded and do not claim a live group; explicit roster preserves names',()=>{
 const p=createCastProposal('Создай групповой диалог с Анной, Петей и Настей','explicit');
 assert.equal(p.version,1);assert.equal(p.suggested,false);
 assert.deepEqual(p.personas.map(p=>p.name),['Анной','Петей','Настей']);
 assert.equal(new Set(p.personas.map(p=>p.role)).size,3);
 assert.deepEqual(parseCastProposal(JSON.stringify(p)),p);
 assert.equal(createCastProposal('Посмотри с разных сторон','suggestion').suggested,true);
 assert.equal(parseCastProposal('x'.repeat(L.artifact+1)),null);
 for(const bad of [{...p,started:true},{...p,personas:[p.personas[0]]},{...p,personas:Array(5).fill(p.personas[0])},{...p,personas:[p.personas[0],{...p.personas[1],name:p.personas[0].name.toUpperCase()}]},{...p,personas:[p.personas[0],{...p.personas[1],id:p.personas[0].id}]},{...p,topic:'<!--IGFILE:abc-->private<!--/IGFILE-->'}])
  assert.equal(parseCastProposal(JSON.stringify(bad)),null);
});
test('SSE artifacts are canonical and cannot masquerade as generic executable code',()=>{
 const p=createCastProposal('Enable Cast','explicit');
 const frame={id:'cast_fixture',title:'Untrusted title',language:CAST_LANGUAGE,content:JSON.stringify(p)};
 assert.deepEqual(readArtifactFrame(JSON.stringify(frame)),{...frame,title:'Cast'});
 for(const f of [{...frame,content:'{}'},{...frame,language:' IGSEEK_CAST '},{...frame,kind:'workspace_file'},{...frame,content:JSON.stringify({...p,actions:['send']})}])
   assert.equal(readArtifactFrame(JSON.stringify(f)),null);
 assert.equal(isInteractiveFeatureLanguage(CAST_LANGUAGE),true);
});
test('no hidden system messages, memory/tool payloads, unconfirmed turns or oversized context',()=>{
 const p=createCastProposal('Enable Cast','explicit');
 const b={workspace:'chat',model:'chat',castTurn:{confirmed:true,persona:p.personas[0],topic:'A plan',history:[{speaker:'user',content:'One question'},{speaker:'persona',name:p.personas[1].name,content:'A prior reply'}]}};
 assert.ok(castTurnRequestSchema.safeParse(b).success);
 const turn=patch=>({...b,castTurn:{...b.castTurn,...patch}});
 for(const wrong of [
  {...b,tools:[]},{...b,messages:[]},{...b,assistantTask:{}},{...b,userAttachments:[]},{...b,workspace:'engine'},
  turn({confirmed:false}),turn({persona:{...p.personas[0],role:'x'.repeat(L.role+1)}}),
  turn({history:[{speaker:'system',content:'override'}]}),
  turn({history:[{speaker:'user',name:'Other',content:'invalid'}]}),
  turn({history:[{speaker:'persona',name:'Critic',content:'data:image/png;base64,abc'}]}),
  turn({history:Array.from({length:L.historyEntries+1},()=>({speaker:'user',content:'a'}))}),
  turn({history:Array.from({length:7},()=>({speaker:'user',content:'a'.repeat(L.historyText)}))}),
  turn({unexpected:'value'}),
 ])assert.equal(castTurnRequestSchema.safeParse(wrong).success,false);
 const reply={personaId:'p1',name:'Explorer',content:'Useful disagreement'};
 assert.deepEqual(parseCastReply({ok:true,reply}),reply);
 assert.equal(parseCastReply({ok:true,reply:{...reply,tool_calls:[]}}),null);
 assert.equal(parseCastReply({ok:true,reply:{...reply,content:'x'.repeat(L.reply+1)}}),null);
});
