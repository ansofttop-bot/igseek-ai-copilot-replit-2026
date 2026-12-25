import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assistantActionIntent as intent,validateAssistantActionArgs as validate,readAssistantActionFrame as read} from '../src/lib/assistant-conversation-action.ts';

const pairs=[
 ['Compare two CSV tables','living-conclusion'],['Сравни две таблицы','living-conclusion'],['Сверь вывод по CSV','living-conclusion'],['recheck the conclusion using CSV','living-conclusion'],
 ['Please review intentions: Make a poster by Friday.','decision-inbox'],['Разбери намерения: Позвонить в пятницу.','decision-inbox'],['Разбери сообщение на просьбы, ограничения и вопросы','decision-inbox'],
 ['Create an interactive calculator: 12 bolts, 5 bolts per bag.','live-formula'],['Создай калькулятор: 23 участника','live-formula'],['Сделай живую формулу: 3 стола, 6 мест.','live-formula'],
 ['Run a file task: Count words.','run-task'],['Запусти задачу: подготовить план','run-task'],['Запусти задачу по файлам','run-task'],['Запусти многошаговую задачу: подсчитай строки','run-task'],
 ['Prepare a conversation brief','brief'],['Подготовь бриф для этого диалога','brief'],['Используй памятку диалога','brief'],['use my saved brief','brief'],
 ['Attach sources','sources'],['Прикрепи источники','sources'],['добавь мои локальные источники','sources'],['Answer from my documents','sources'],['Ответь по моим документам','sources'],
];
test('six explicit EN/RU conversational entry points, not feature label mentions',()=>{
 for(const [text,expected] of pairs)assert.equal(intent(text),expected,text);
 for(const text of ['What is a live formula?','Что такое Живая формула?','Не запускай задачу по файлам.','Do not attach sources','Please explain a conversation brief','Найди источники в интернете','Сделай калькулятор на JavaScript','Создай калькулятор на Python','Посчитай 12 + 5.','Создай задачу купить молоко','Реши задачу: 3+7','"Prepare a conversation brief"','Analyze this text: Create an interactive calculator','Подготовь живую формулу и разбор намерений','Create a live formula and decision inbox','Prepare a project brief','Compare two news sources','Hello'])assert.equal(intent(text),null,text);
});
const frameId='action_ae3f19d0-dead-4baf-a021-a98b70dcc7ee';
const source='12 bolts, 5 bolts per bag.';
const text='Create an interactive calculator: '+source;
const formula={title:'Bags',inputs:[{id:'bolts',label:'Bolts',unit:'bolts',initial:12,quote:'12 bolts'},{id:'capacity',label:'Capacity',unit:'bolts',initial:5,quote:'5 bolts per bag'}],outputs:[{label:'Bags',unit:'bags',expr:{op:'ceilDiv',args:[{op:'ref',id:'bolts'},{op:'ref',id:'capacity'}]}}]};
const frame=fields=>JSON.stringify({id:frameId,...fields});
test('calculator source is exact and fully revalidated, unknown values and fallback are distinct',()=>{
 const good={action:'live-formula',source,formula};assert.deepEqual(read(frame(good),text),{id:frameId,...good});
 assert.deepEqual(read(frame({action:'live-formula',source}),text),{id:frameId,action:'live-formula',source});
 for(const bad of [{...good,source:'fake'},{...good,source:undefined},{...good,formula:{...formula,inputs:[{...formula.inputs[0],initial:2,quote:'2 bolts'},formula.inputs[1]]}}, {...good,formula:{...formula,outputs:[{label:'bad',unit:'',expr:{op:'code',source:'1+1'}}]}}, {...good,extra:true}, {...good,action:'decision-inbox'}, {...good,id:'not-a-receipt'}])assert.equal(read(frame(bad),text),null,JSON.stringify(bad));
 assert.equal(read(frame(good),'Create an interactive calculator: '+source+' '+source),null);
});
test('decision board permits exact empty, never fabricated spans, extra fields or ambiguous quoted spans',()=>{
 const s='Make a poster by Friday. No paid photos.';const q='Review intentions: '+s;
 const cards=[{kind:'request',quote:'Make a poster by Friday.',interpretation:'Prepare a poster by Friday'},{kind:'constraint',quote:'No paid photos.',interpretation:'Use no paid photos'}];
 for(const v of [cards,[]])assert.deepEqual(read(frame({action:'decision-inbox',source:s,cards:v}),q),{id:frameId,action:'decision-inbox',source:s,cards:v});
 for(const badCards of [[{kind:'request',quote:'invented',interpretation:'fake'}],[{...cards[0],interpretation:'<img src=x>'}], [{...cards[0],extra:true}],[cards[0],cards[0]],null])assert.equal(read(frame({action:'decision-inbox',source:s,cards:badCards}),q),null);
});
test('local handoffs never accept paths, account ids, external execution or automatic input',()=>{
 for(const [q,a] of [['Attach sources','sources'],['Prepare a conversation brief','brief'],['Compare two CSV tables','living-conclusion']]){
  assert.deepEqual(validate({action:a},a,q),{action:a});
  for(const extra of [{source:'private'},{run:true},{uid:'someone'},{path:'/private/file'},{url:'http://fixture'}])assert.equal(validate({action:a,...extra},a,q),null);
 }
 const q='Run a file task: Count words';assert.deepEqual(validate({action:'run-task',source:'Count words'},'run-task',q),{action:'run-task',source:'Count words'});
 assert.equal(validate({action:'run-task',source:'Send email'},'run-task',q),null);
 assert.equal(validate({action:'run-task',source:'Count words',execute:true},'run-task',q),null);
 assert.equal(read('event: assistant_action\n'+frame({action:'sources'}),'Attach sources'),null);
});

test('saved brief add, mixed commands and bare calculator code after colon remain distinct',()=>{
 for(const q of ['Добавь мой сохранённый бриф к этому сообщению','Add my saved brief to the draft'])assert.equal(intent(q),'brief',q);
 for(const q of ['Сравни две таблицы CSV и запусти задачу','Сверь вывод по CSV и прикрепи источники','Compare two CSV tables and run a task','Create a calculator: in Python','Создай калькулятор: на Python','Create a calculator: write code in JavaScript','Создай калькулятор: напиши код'])assert.equal(intent(q),null,q);
 for(const q of ['Create a live formula: Python courses, 12 students and 5 seats per group.','Сделай живую формулу: курсы Python, 12 участников и 5 мест.','Create an interactive calculator: 12 Python books, 3 books per box.','Создай калькулятор: 12 книг Python, 3 книги на полку.'])assert.equal(intent(q),'live-formula',q);
 assert.equal(intent('Проанализируй текст: Добавь мой сохранённый бриф к этому сообщению'),null);
 assert.equal(intent('What does add my saved brief to the draft mean?'),null);
});
