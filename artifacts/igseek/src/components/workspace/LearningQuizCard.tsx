import {useEffect, useMemo, useRef, useState} from 'react';
import {Check, Clock3, Heart, X, BookOpen, RotateCcw, ChevronDown} from 'lucide-react';
import {QUIZ_LIMITS,answerLearningQuiz,currentQuizItem,nextLearningQuizItem,parseLearningQuiz,quizProgress,quizReviewCards,quizTopicResults,startLearningQuiz,
  type LearningQuiz,type QuizMode,type QuizReviewCard,type QuizSession} from '@/lib/learning-quiz';
import './learning-quiz-card.css';

type Localize=(en:string,ru:string)=>string;
function Reinforcement({card,index,l}:{card:QuizReviewCard;index:number;l:Localize}) {
  const {item,reason}=card;
  return <article className="ig-quiz-review" data-quiz-review={reason}>
    <header><span>{index+1}. {item.topic}</span><small>{reason==='gap'?l('Review a gap','Устранить пробел'):reason==='untested'?l('Not tested yet','Ещё не проверено'):l('Extra practice','Дополнительная практика')}</small></header>
    <p>{item.question}</p>
    <details><summary>{l('Reveal answer','Показать ответ')} <ChevronDown size={16} aria-hidden="true"/></summary>
      <div className="ig-quiz-reveal"><strong>{item.options[item.correctIndex]}</strong><p>{item.explanation}</p>{item.evidence&&<p className="ig-quiz-muted">{l('Source excerpt (if image-transcribed, not independently verified): ' ,'Фрагмент источника (если распознан с изображения, независимо не проверен): ')}{item.evidence}</p>}</div>
    </details>
  </article>;
}
function QuizRun({quiz,ru}:{quiz:LearningQuiz;ru:boolean}) {
  const l:Localize=(en,r)=>ru?r:en;
  const [session,setSession]=useState<QuizSession|null>(null), [clock,setClock]=useState(Date.now);
  const heading=useRef<HTMLHeadingElement>(null), focusAfterAction=useRef(false), card=useRef<HTMLElement>(null);
  const running=session?.phase==='question', timerDeadline=running?session.deadline:null, currentId=session?.currentId;
  useEffect(()=>{
    if(timerDeadline==null||!currentId)return;
    const tick=()=>{
      const now=Date.now();setClock(now);
      if(now<timerDeadline)return;
      if(card.current?.contains(document.activeElement))focusAfterAction.current=true;
      setSession(s=>s&&s.currentId===currentId&&s.deadline===timerDeadline?answerLearningQuiz(s,null,now):s);
    };
    tick();const id=window.setInterval(tick,200);
    return ()=>window.clearInterval(id);
  },[timerDeadline,currentId]);
  useEffect(()=>{
    if(focusAfterAction.current){focusAfterAction.current=false;heading.current?.focus({preventScroll:true});}
  },[session?.phase,currentId]);
  const start=(mode:QuizMode)=>{const now=Date.now();focusAfterAction.current=true;setClock(now);setSession(startLearningQuiz(quiz,mode,now));};
  const restart=()=>{focusAfterAction.current=true;setSession(null);};
  const submit=(choice:number)=>{focusAfterAction.current=true;setSession(s=>s?answerLearningQuiz(s,choice,Date.now()):s);};
  const next=()=>{const now=Date.now();focusAfterAction.current=true;setClock(now);setSession(s=>s?nextLearningQuizItem(s,now):s);};
  const finish=()=>{focusAfterAction.current=true;setSession(s=>s?{...s,phase:'finished',deadline:null}:s);};
  const stats=session?quizProgress(session):null;
  const q=session?currentQuizItem(session):null;
  const feedback=session?.phase==='feedback'?session.attempts.at(-1):undefined;
  const seconds=timerDeadline==null?null:Math.max(0,Math.ceil((timerDeadline-clock)/1000));
  const difficulty=q?.difficulty===1?l('Easy','Лёгкая'):q?.difficulty===2?l('Medium','Средняя'):l('Hard','Сложная');
  return <section ref={card} className="ig-quiz-card" data-learning-quiz="" aria-label={`${l('Interactive quiz','Интерактивный тест')}: ${quiz.title}`}>
    <header className="ig-quiz-header"><BookOpen size={18} aria-hidden="true"/><strong>{l('Interactive quiz','Интерактивный тест')}</strong>{session&&<span className="ig-quiz-mode">{session.mode==='blitz'?l('Blitz','Блиц'):l('Practice','Тренировка')}</span>}</header>
    {!session?<>
      <h3 ref={heading} tabIndex={-1}>{quiz.title}</h3>
      <p className="ig-quiz-muted">{ru?`${quiz.questions.length} основных вопросов. Сложность подстраивается по ответам, ошибки разбираются на похожих примерах.`:`${quiz.questions.length} core questions. Difficulty adapts to your answers; mistakes are reviewed with similar examples.`}</p>
      <div className="ig-quiz-start"><button className="ig-quiz-primary" type="button" onClick={()=>start('practice')}>{l('Start practice','Начать тренировку')}</button>
        <button type="button" onClick={()=>start('blitz')}><Clock3 size={17} aria-hidden="true"/>{l('Start blitz','Начать блиц')}</button></div>
      <p className="ig-quiz-muted ig-quiz-note">{ru?`Блиц: ${QUIZ_LIMITS.lives} жизни и ${QUIZ_LIMITS.blitzSeconds} секунд на каждый вопрос. Тренировка — без ограничений по времени. Оценка по ключам созданного ИИ теста.`:`Blitz: ${QUIZ_LIMITS.lives} lives and ${QUIZ_LIMITS.blitzSeconds} seconds per question. Practice has no time limit. Grading uses the AI-generated answer key.`}</p>
    </>:session.phase==='finished' ? <>
      <h3 ref={heading} tabIndex={-1}>{l('Your results','Твои результаты')}</h3>
      {session.mode==='blitz'&&session.lives===0&&<p role="status" className="ig-quiz-muted">{l('All three lives used. You can try again without a time limit.','Все три жизни потрачены. Можно потренироваться без таймера.')}</p>}
      <p className="ig-quiz-score" data-quiz-score="">{stats!.attempts?<>{stats!.correct} / {stats!.attempts} <span>{l('correct answers','верных ответов')}</span></>:<span>{l('No answers yet','Пока нет ответов')}</span>}</p>
      <p className="ig-quiz-muted">{ru?`Основных вопросов пройдено: ${stats!.attempted} из ${stats!.total}. В счёт также входят попытки на похожих заданиях.`:`Core questions completed: ${stats!.attempted} of ${stats!.total}. Score also includes similar-question attempts.`}</p>
      <h4>{l('Topic gap map','Карта пробелов по темам')}</h4>
      <ul className="ig-quiz-topics" data-quiz-gap-map="">{quizTopicResults(session).map(r=><li key={r.topic} data-quiz-topic={r.topic}>
        <div><strong>{r.topic}</strong><span>{r.attempts?`${r.correct}/${r.attempts}`:l('Not tested','Не проверено')}</span></div>
        {r.attempts>0&&<><progress value={r.correct} max={r.attempts} aria-label={`${r.topic}: ${r.correct}/${r.attempts}`}/><span className="ig-quiz-muted">{r.incorrect?ru?`Ошибок: ${r.incorrect}${r.timedOut?`, время истекло: ${r.timedOut}`:''}`:`Mistakes: ${r.incorrect}${r.timedOut?`, timed out: ${r.timedOut}`:''}`:l('No mistakes in these attempts','В этих попытках без ошибок')}{r.primary<r.primaryTotal&&` · ${l('Partly tested','Проверено частично')}`}</span></>}
      </li>)}</ul>
      <h4>{l('3 reinforcement cards','3 карточки для закрепления')}</h4><div className="ig-quiz-reviews">{quizReviewCards(session).map((review,index)=><Reinforcement key={review.item.id} card={review} index={index} l={l}/>)}</div>
      <div className="ig-quiz-start"><button type="button" className="ig-quiz-primary" onClick={()=>start(session.mode)}><RotateCcw size={16} aria-hidden="true"/>{l('Try again','Пройти заново')}</button><button type="button" onClick={restart}>{l('Change mode','Другой режим')}</button></div>
    </>: <>
      <div className="ig-quiz-meta"><span>{l('Core questions','Основные вопросы')}: {stats!.attempted}/{stats!.total}</span>{session.mode==='blitz'&&<span className="ig-quiz-lives" aria-label={`${l('Lives','Жизни')}: ${session.lives} / ${QUIZ_LIMITS.lives}`}>{Array.from({length:QUIZ_LIMITS.lives},(_,i)=><Heart key={i} size={16} fill={i<session.lives?'currentColor':'none'} aria-hidden="true" data-life={i<session.lives?'remaining':'spent'}/>)}<span aria-hidden="true">{session.lives}/{QUIZ_LIMITS.lives}</span></span>}</div>
      <progress value={stats!.attempted} max={stats!.total} aria-label={l('Core questions completed','Пройдено основных вопросов')}/>
      <div className="ig-quiz-meta"><span>{q!.topic} · {difficulty}</span>{seconds!==null&&<span role="timer" aria-live="off" aria-label={`${l('Seconds left','Осталось секунд')}: ${seconds}`} data-quiz-time={seconds}><Clock3 size={15} aria-hidden="true"/> {seconds} {l('s','с')}</span>}</div>
      {seconds!==null&&<progress className="ig-quiz-time-progress" value={seconds} max={QUIZ_LIMITS.blitzSeconds} aria-label={l('Time left','Оставшееся время')}/>}
      {q!.kind==='followup'&&<p className="ig-quiz-retry">{l('Try a different example of the same skill','Попробуй похожее задание на тот же навык')}</p>}
      <h3 ref={heading} tabIndex={-1} data-quiz-question="" data-difficulty={q!.difficulty} data-quiz-kind={q!.kind}>{q!.question}</h3>
      <div className="ig-quiz-options" role="group" aria-label={l('Choose an answer','Выбери ответ')}>{q!.options.map((option,i)=>{
        const result=feedback?(i===q!.correctIndex?'correct':i===feedback.choice?'incorrect':undefined):undefined;
        return <button type="button" key={`${q!.id}:${i}`} data-quiz-choice={i} data-result={result} className="ig-quiz-option" disabled={!!feedback} onClick={()=>submit(i)}><span className="ig-quiz-option-letter" aria-hidden="true">{String.fromCharCode(65+i)}</span><span>{option}</span>{result==='correct'?<Check size={18} aria-label={l('Correct answer','Верный ответ')}/>:result==='incorrect'?<X size={18} aria-label={l('Incorrect answer','Неверный ответ')}/>:null}</button>;
      })}</div>
      {feedback&&<div className="ig-quiz-feedback" data-correct={feedback.correct} role="status"><strong>{feedback.correct?l('Correct!','Верно!'):feedback.timedOut?l('Time is up','Время истекло'):l('Not quite','Не совсем')}</strong><p>{l('Correct answer: ','Правильный ответ: ')}{q!.options[q!.correctIndex]}</p><p>{q!.explanation}</p>{q!.evidence&&<p className="ig-quiz-muted">{l('Source excerpt (if image-transcribed, not independently verified): ' ,'Фрагмент источника (если распознан с изображения, независимо не проверен): ')}{q!.evidence}</p>}</div>}
      <footer className="ig-quiz-controls">{feedback&&<button type="button" className="ig-quiz-primary" onClick={next}>{(session.mode==='blitz'&&session.lives===0)||(!q!.equivalentId||feedback.correct)&&stats!.attempted===stats!.total?l('See results','Посмотреть результаты'):!feedback.correct&&q!.equivalentId?l('Try a similar question','Решить похожее задание'):l('Next question','Следующий вопрос')}</button>}
        <button type="button" className="ig-quiz-quiet" onClick={finish}>{l('Finish and see results','Завершить и посмотреть результаты')}</button></footer>
    </>}
  </section>;
}
export function LearningQuizCard({content,ru}:{content:string;ru:boolean}) {
  const quiz=useMemo(()=>parseLearningQuiz(content),[content]);
  if(!quiz)return <p className="ig-quiz-invalid" role="status">{ru?'Не удалось открыть тест. Попросите создать его ещё раз.':'Could not open this quiz. Ask to create it again.'}</p>;
  return <QuizRun key={content} quiz={quiz} ru={ru}/>;
}
