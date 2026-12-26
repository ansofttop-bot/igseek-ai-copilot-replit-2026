import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {answerLearningQuiz,currentQuizItem,nextLearningQuizItem,parseLearningQuiz,quizProgress,quizReviewCards,quizTopicResults,startLearningQuiz,verifyQuizSource,type QuizDifficulty} from '../src/lib/learning-quiz.ts';
const rawQuiz=()=>({ title:'Math review',questions:['Addition','Multiplication'].flatMap((topic,t)=>[1,2,3].map(d=>({topic,difficulty:d,
  question:`${topic} task ${d}`,options:['Wrong','Correct','Other'],correctIndex:1,explanation:`${topic} explanation ${d}`,
  followUp:{question:`${topic} equivalent ${d}`,options:['Correct','Wrong','Other'],correctIndex:0,explanation:`${topic} equivalent explanation ${d}`}}))) });
const quiz=()=>parseLearningQuiz(rawQuiz())!;
test('strict bounded quiz parser accepts object and JSON; validates all topic difficulty levels',()=>{
  assert.equal(quiz().questions.length,6);assert.deepEqual(parseLearningQuiz(JSON.stringify(rawQuiz())),quiz());
  const bad=rawQuiz();bad.questions[0].difficulty=2;assert.equal(parseLearningQuiz(bad),null);
  assert.equal(parseLearningQuiz('```json\n{}\n```'),null);
  assert.equal(parseLearningQuiz(' '.repeat(33000)),null);
});
test('invalid answers, duplicated prompts, unknown fields, sparse options, and bounded text fail closed',()=>{
  for(const mut of [
    (q:ReturnType<typeof rawQuiz>)=>q.questions[0].correctIndex=3,
    (q:ReturnType<typeof rawQuiz>)=>q.questions[0].followUp.correctIndex=-1,
    (q:ReturnType<typeof rawQuiz>)=>q.questions[0].followUp.question=q.questions[0].question.toUpperCase(),
    (q:ReturnType<typeof rawQuiz>)=>q.questions[0].options=['  A ','a'],
    (q:ReturnType<typeof rawQuiz>)=>delete q.questions[0].options[0],
    (q:ReturnType<typeof rawQuiz>)=>q.questions[0].explanation=' '.repeat(4),
    (q:ReturnType<typeof rawQuiz>)=>q.questions[0].question='x'.repeat(361),
    (q:ReturnType<typeof rawQuiz>)=>Object.assign(q.questions[0],{html:'<script>'}),
  ]){const bad=rawQuiz();mut(bad);assert.equal(parseLearningQuiz(bad),null);}
});
test('text evidence is optional generally but every question must cite an exact source excerpt in source mode',()=>{
  assert.equal(verifyQuizSource(quiz(),['Math notes: 2+2=4']),false);
  const source='Материал\nДва плюс два = четыре.  2+2=4.';
  const withEvidence={...rawQuiz(),questions:rawQuiz().questions.map(q=>({...q,evidence:'Два плюс два = четыре.  2+2=4.',followUp:{...q.followUp,evidence:'2+2=4.'}}))};
  const parsed=parseLearningQuiz(withEvidence)!;assert.ok(parsed);assert.equal(verifyQuizSource(parsed,[source]),true);
  assert.equal(verifyQuizSource(parsed,[source.replace('  ',' ')]),false);assert.equal(verifyQuizSource(parsed,[]),false);
  withEvidence.questions[0].followUp.evidence='not in source';assert.equal(verifyQuizSource(parseLearningQuiz(withEvidence)!,[source]),false);
});
test('actual correct answers increase difficulty, wrong ones decrease it and queue a distinct equivalent',()=>{
  let s=startLearningQuiz(quiz(),'practice',100);assert.equal(s.deadline,null);assert.equal(currentQuizItem(s).difficulty,2);
  assert.strictEqual(answerLearningQuiz(s,null,100),s);assert.strictEqual(answerLearningQuiz(s,99,100),s);
  s=answerLearningQuiz(s,1,100);assert.equal(s.attempts.at(-1)?.correct,true);assert.equal(s.difficultyByTopic.Addition,3);
  assert.strictEqual(answerLearningQuiz(s,0,100),s);s=nextLearningQuizItem(s,100);assert.equal(currentQuizItem(s).difficulty,3);
  const missed=currentQuizItem(s);s=answerLearningQuiz(s,0,100);assert.equal(s.difficultyByTopic.Addition,2);
  s=nextLearningQuizItem(s,100);assert.equal(currentQuizItem(s).kind,'followup');assert.notEqual(currentQuizItem(s).question,missed.question);assert.equal(currentQuizItem(s).difficulty,missed.difficulty);assert.equal(currentQuizItem(s).topic,missed.topic);
  s=answerLearningQuiz(s,0,100);assert.equal(s.difficultyByTopic.Addition,3);s=nextLearningQuizItem(s,100);assert.equal(currentQuizItem(s).topic,'Multiplication');
});
test('blitz timeouts use actual deadline and consume exactly one life per wrong answer',()=>{
  let s=startLearningQuiz(quiz(),'blitz',100);assert.equal(s.deadline,25100);assert.equal(s.lives,3);
  assert.strictEqual(answerLearningQuiz(s,null,25099),s);s=answerLearningQuiz(s,1,25100);assert.equal(s.lives,2);assert.equal(s.attempts[0].timedOut,true);assert.equal(s.attempts[0].choice,null);
  assert.strictEqual(answerLearningQuiz(s,0,50000),s);s=nextLearningQuizItem(s,50000);assert.equal(s.deadline,75000);assert.equal(currentQuizItem(s).kind,'followup');
  s=answerLearningQuiz(s,1,50001);assert.equal(s.lives,1);s=nextLearningQuizItem(s,50002);assert.equal(currentQuizItem(s).difficulty,1);
  const q=currentQuizItem(s);s=answerLearningQuiz(s,(q.correctIndex+1)%q.options.length,50003);assert.equal(s.lives,0);assert.equal(s.phase,'feedback');s=nextLearningQuizItem(s,50004);assert.equal(s.phase,'finished');assert.equal(s.deadline,null);assert.equal(s.attempts.length,3);
  assert.ok(quizTopicResults(s).some(r=>r.attempts===0));assert.equal(quizReviewCards(s).length,3);
});
test('practice finishes without repeating an id, tracks true per-topic attempts, and reviews exactly 3 bank-backed cards',()=>{
  let s=startLearningQuiz(quiz(),'practice',0);let wrong=false;
  while(s.phase!=='finished'){
    const item=currentQuizItem(s);const choose=wrong?item.correctIndex:(item.correctIndex+1)%item.options.length;wrong=true;
    s=answerLearningQuiz(s,choose,1);s=nextLearningQuizItem(s,2);assert.ok(s.attempts.length<=12);
  }
  assert.equal(new Set(s.attempts.map(a=>a.questionId)).size,s.attempts.length);assert.deepEqual(quizProgress(s),{attempted:6,total:6,correct:6,attempts:7});
  assert.ok(quizTopicResults(s).some(r=>r.topic==='Addition'&&r.incorrect===1));const cards=quizReviewCards(s);assert.equal(cards.length,3);assert.equal(new Set(cards.map(c=>c.item.id)).size,3);assert.equal(cards[0].reason,'gap');
  for(const {item} of cards)assert.ok(s.bank.includes(item));
  const fresh=startLearningQuiz(quiz(),'practice',0);assert.equal(fresh.attempts.length,0);assert.equal(fresh.lives,3);
});
test('wrong medium answer without eventual upgrade adapts to a genuinely easier primary after the equivalent retry',()=>{
  let s=startLearningQuiz(quiz(),'practice',0);s=answerLearningQuiz(s,0,1);s=nextLearningQuizItem(s,2);s=answerLearningQuiz(s,1,3);s=nextLearningQuizItem(s,4);
  assert.equal(currentQuizItem(s).difficulty,1 as QuizDifficulty);assert.equal(currentQuizItem(s).kind,'primary');
});
