import {test} from 'node:test';
import assert from 'node:assert/strict';
import {acceptRecommendation as accept,recommendedTabFor as choose,readTabRecommendation as read,recommendationTool as schema} from '../src/lib/tab-recommendation.ts';
for(const [origin,ask,target] of [
  ['assistant','Собери full-stack приложение с базой данных.','engine'],
  ['chat','Build a full stack project for my studio','engine'],
  ['assistant','Crée une application full-stack','engine'],
  ['assistant','Crea una aplicación full-stack','engine'],
  ['assistant','أنشئ تطبيقًا متكاملاً','engine'],
  ['chat','Открой сайт в браузере Chromium и нажми кнопку','assistant'],
  ['engine','Open chat','chat'], ['chat','Перейди в ассистента','assistant'],
  ['engine','Ouvre la bibliothèque','library'],['engine','Abre la biblioteca','library'],
  ['engine','افتح المكتبة','library'],['assistant','Open assistant plans','flow'],
  ['chat','Открой сохранённое','saved'],['chat','Open chat',null],
  ['assistant','Объясни что такое full-stack приложение',null],
  ['chat','Build a full-stack app, but stay here',null],
  ['chat',"Don't build a full stack project",null],['assistant','Что такое engine?',null],
  ['chat','Напиши письмо',null],['assistant','Open https://example.com/engine',null],
])test(origin+': '+ask,()=>assert.equal(choose(origin,ask),target));
test('one target, no repeated calls, same-tab call, URL or invented action',()=>{
  assert.equal(accept('engine','chat',false),null);assert.equal(accept('engine','engine',true),null);
  assert.equal(accept(null,'engine',false),null);assert.deepEqual(accept('engine','engine',false),{targetTab:'engine'});
  assert.equal(read({targetTab:'data:text/html,test'},'chat'),null);assert.equal(read({targetTab:'chat'},'chat'),null);
  assert.deepEqual(read({targetTab:'assistant',suggestedPrompt:'private',title:'bad',reason:'bad',url:'/private',payload:{run:true}},'engine'),{targetTab:'assistant'});
  const params=schema('engine').function.parameters;assert.deepEqual(params.properties.target_tab.enum,['engine']);
  assert.equal(params.additionalProperties,false);assert.deepEqual(Object.keys(params.properties),['target_tab']);
});
