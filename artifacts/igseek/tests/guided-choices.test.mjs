import test from 'node:test';
import assert from 'node:assert/strict';
import {isGuidedRequest,guidedGoal,isGuidedChatBody,parseGuidedTurn,parseGuidedStep,guidedStepFromCompletion} from '../src/lib/guided-choices.ts';
const goal='Подготовить открытие';
const draft='Начну с истории ученика.',question='Как перейти к цифрам?',options=[{label:'Сравнить',impact:'Показать контраст.'},{label:'Задать вопрос',impact:'Сначала вовлечь зал.'}];
const first={goal,decisions:[],finish:false};
test('explicit only: native names + natural commands RU/EN, inert negatives',()=>{
 for(const s of ['Перемотка решения: '+goal,'Запусти перемотку решения: '+goal,'Давай разыграем два варианта моего выступления','Разыграй две версии разговора','Decision Rewind: '+goal,'Guide me step by step: '+goal,"Let’s rehearse two versions of my opening"])assert.equal(isGuidedRequest(s),true,s);
 assert.equal(guidedGoal('Перемотка решения: '+goal),goal);
 assert.equal(guidedGoal('Давай разыграем два варианта выступления'),'Давай разыграем два варианта выступления');
 assert.equal(guidedGoal('Перемотка решения'),'');
 for(const s of ['Перемотка решения?','Что такое перемотка решения?','Не запускай перемотку решения: '+goal,'Переведи: «Перемотка решения»','Я разыграл два варианта', 'What is Decision Rewind?', 'Compare two plans','Покажи два варианта','«Давай разыграем два варианта»',{},null])assert.equal(isGuidedRequest(s),false);
});
test('strict turn and stage shape, complete terminal receipt, no sibling context, last selected branch only',()=>{
 assert.deepEqual(parseGuidedTurn(first),first);
 const head=guidedStepFromCompletion(first,JSON.stringify({draft,question,options}));
 assert.ok(head);assert.equal(parseGuidedStep(JSON.stringify(head)).goal,goal);
 const decision={question,answer:options[0].label};const turn={goal,previousDraft:draft,decisions:[decision],finish:false};
 assert.deepEqual(parseGuidedTurn(turn),turn);
 for(const wrong of [{...turn,sibling:{}},{...turn,decisions:[decision,decision]},{...turn,previousDraft:undefined},{...turn,finish:null},{...turn,goal:'z'.repeat(1201)}, {...first,previousDraft:draft}])assert.equal(parseGuidedTurn(wrong),null);
 assert.equal(guidedStepFromCompletion(turn,JSON.stringify({draft,question:'Next?',options})),null); // must change draft
 for(const result of [{draft,question,options:[]},{draft,question,options:[options[0],options[0]]},{draft,question:'',options}, {draft,question,options,tool_calls:[]},{draft,question,options,decisions:[]},{draft:'[file:x]',question,options}])assert.equal(guidedStepFromCompletion(first,JSON.stringify(result)),null);
 const final=guidedStepFromCompletion({...turn,finish:true},JSON.stringify({draft:'Готовый результат.',question:'',options:[]}));
 assert.equal(final.final,true);assert.deepEqual(final.decisions,[decision]);
});
test('only latest user opt-in routes to guarded path; any explicit malformed guidedTurn fails closed',()=>{
 const message={role:'user',content:'Перемотка решения: '+goal};
 assert.equal(isGuidedChatBody({messages:[message],workspace:'assistant'}),true);
 assert.equal(isGuidedChatBody({messages:[message,{role:'user',content:'Обычный вопрос'}],workspace:'chat'}),false);
 assert.equal(isGuidedChatBody({messages:[message],workspace:'engine'}),false);
 assert.equal(isGuidedChatBody({messages:[],guidedTurn:null,workspace:'engine'}),true);
});
