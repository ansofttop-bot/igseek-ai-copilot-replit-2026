import { useId, useLayoutEffect, useRef, useState } from 'react';
import { UsersRound, X } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { createSenseSession, senseLimits, validSenseSetup, type Action, type Choice, type Screen } from '@/lib/sense-check';
import './assistant-sense-check.css';

type Props = {open:boolean;onOpenChange:(open:boolean)=>void;en:boolean;restoreFocus:()=>void};
type Active = Exclude<Screen,{stage:'closed'}>;
type Send = (action:Action)=>boolean;
const b=(en:boolean,a:string,r:string)=>en?a:r;

export function AssistantSenseCheck({open,onOpenChange,en,restoreFocus}:Props){
  const title=useRef<HTMLHeadingElement>(null);
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="ig-sense-dialog" overlayClassName="ig-sense-scrim"
      onOpenAutoFocus={e=>{e.preventDefault();title.current?.focus({preventScroll:true});}}
      onCloseAutoFocus={e=>{e.preventDefault();restoreFocus();}}>
      <div className="ig-sense">
        <header className="ig-sense-header">
          <DialogTitle ref={title} tabIndex={-1}>{b(en,'Meaning check','Сверка смыслов')}</DialogTitle>
          <DialogClose asChild><button type="button" className="ig-sense-close" aria-label={b(en,'Close without saving','Закрыть без сохранения')}><X size={21} aria-hidden="true"/></button></DialogClose>
        </header>
        <DialogDescription>{b(en,'Compare interpretations with another person on this device.','Сравните понимание с другим человеком на этом устройстве.')}</DialogDescription>
        {open&&<Session en={en} close={()=>onOpenChange(false)} />}
      </div>
    </DialogContent>
  </Dialog>;
}

function Session({en,close}:{en:boolean;close:()=>void}){
  const t=(a:string,r:string)=>b(en,a,r);
  const id=useId();
  const [brief,setBrief]=useState(''),[quote,setQuote]=useState(''),[example,setExample]=useState('');
  const [ack,setAck]=useState(false),[error,setError]=useState('');
  const [frame,setFrame]=useState<{screen:Active;send:Send}|null>(null);
  const owner=useRef<ReturnType<typeof createSenseSession>|null>(null),alive=useRef(true);
  useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false;owner.current?.dispose();owner.current=null;};},[]);
  const startSession=()=>{
    if(owner.current||!ack)return;
    if(!validSenseSetup(brief,quote,example)){setError(t('Use a brief, an exact quote from it and a concrete example. Check the character limits.','Укажите бриф, точную цитату из него и конкретный пример. Проверьте ограничения длины.'));return;}
    try{
      owner.current=createSenseSession({brief,quote,example,lifecycle:window,render:(screen,dispatch)=>{
        if(!alive.current)return;
        if(screen.stage==='closed'){owner.current=null;setFrame(null);close();return;}
        if(dispatch)setFrame({screen,send:dispatch});
      }});
      setBrief('');setQuote('');setExample('');setAck(false);setError('');
    }catch{setError(t('Could not start. Check the fields.','Не удалось начать. Проверьте поля.'));}
  };
  if(frame)return <Stage key={frame.screen.frame} screen={frame.screen} send={frame.send} en={en}/>;
  return <form className="ig-sense-stack" autoComplete="off" onSubmit={e=>{e.preventDefault();startSession();}}>
    <div className="ig-sense-panel ig-sense-warning">
      <h3>{t('Before you share the device','Перед передачей устройства')}</h3>
      <p>{t('This is not a private or anonymous vote. Anyone holding your signed-in device can close this tool and access your account. Do not enter secrets. Use only if both real participants agree. The AI does not choose, judge meaning or verify identities; nothing here is sent or saved.','Это не приватное или анонимное голосование. Другой человек, которому вы передадите устройство с открытым аккаунтом, может закрыть инструмент и получить доступ к аккаунту. Не вводите секретные данные. Используйте только по согласию двух реальных участников. ИИ не выбирает ответы, не оценивает смысл и не проверяет личности; здесь ничего не отправляется и не сохраняется.')}</p>
    </div>
    <div className="ig-sense-panel ig-sense-stack">
      <h3>{t('Set up a shared brief','Задайте общий бриф')}</h3>
      <p>{t('Paste a short brief, select an exact quoted rule from it and invent a concrete boundary example. Each participant decides whether the example satisfies that rule.','Вставьте короткий бриф, точную цитату с условием из него и конкретный пограничный пример. Каждый участник решит, отвечает ли пример условию.')}</p>
      <button type="button" className="ig-sense-button" disabled={!!(brief||quote||example)}
        onClick={()=>{const s=t('The mockup must be ready by Friday.','Макет должен быть готов к пятнице.');setBrief(s);setQuote(s);setExample(t('The mockup is clickable but uses placeholder images.','Макет кликабельный, но изображения временные.'));}}>
        {t('Try an example','Подставить пример')}
      </button>
      <label htmlFor={id+'brief'}>{t('Brief','Бриф')} ({senseLimits.brief})</label>
      <textarea id={id+'brief'} rows={4} maxLength={senseLimits.brief} value={brief} onChange={e=>{setBrief(e.target.value);setError('');}} required spellCheck={false}/>
      <label htmlFor={id+'quote'}>{t('Exact quote from the brief','Точная цитата из брифа')} ({senseLimits.quote})</label>
      <textarea id={id+'quote'} rows={3} maxLength={senseLimits.quote} value={quote} onChange={e=>{setQuote(e.target.value);setError('');}} required spellCheck={false}/>
      <label htmlFor={id+'example'}>{t('Boundary example','Пограничный пример')} ({senseLimits.case})</label>
      <textarea id={id+'example'} rows={3} maxLength={senseLimits.case} value={example} onChange={e=>{setExample(e.target.value);setError('');}} required spellCheck={false}/>
      <label className="ig-sense-check"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/>{t('We both understand the device-sharing limitation.','Мы оба понимаем ограничения при передаче устройства.')}</label>
      {error&&<p role="alert" className="ig-sense-error">{error}</p>}
      <button type="submit" className="ig-sense-button ig-sense-primary" disabled={!ack||!brief.trim()||!quote.trim()||!example.trim()}>{t('Start with participant 1','Начать с первого участника')}</button>
    </div>
  </form>;
}

function Stage({screen:s,send,en}:{screen:Active;send:Send;en:boolean}){
  const t=(a:string,r:string)=>b(en,a,r);
  const [choice,setChoice]=useState<Choice|null>(null),[consent,setConsent]=useState(false);
  const [draft,setDraft]=useState(''),[error,setError]=useState('');
  const h=useRef<HTMLHeadingElement>(null);
  const id=useId();
  useLayoutEffect(()=>{h.current?.focus({preventScroll:true});const panel=h.current?.closest('.ig-sense-dialog');if(panel)panel.scrollTop=0;},[]);
  const label=(v:Choice)=>v==='yes'?t('Yes','Да'):v==='no'?t('No','Нет'):t('Depends','Зависит');
  const act=(action:Action,message?:string)=>{
    if(!send(action))setError(message??t('This step is unavailable.','Этот шаг недоступен.'));
  };
  const button=(label:string,action:Action,disabled=false)=><button type="button" className="ig-sense-button ig-sense-primary" disabled={disabled} onClick={()=>act(action)}>{label}</button>;
  const heading=(a:string,r:string)=><h3 ref={h} tabIndex={-1}>{t(a,r)}</h3>;
  if(s.stage==='handover'||s.stage==='ready'||s.stage==='confirmHandback'){
    // This branch deliberately has no brief, previous answers, controls, or history.
    return <section className="ig-sense-panel ig-sense-neutral">
      <UsersRound size={32} aria-hidden="true"/>
      {s.stage==='ready'?<>{heading('Ready to look together?','Готовы посмотреть вместе?')}<p>{t('Both choices are in. Show them only when both participants are ready.','Оба выбора сделаны. Покажите их, когда оба участника готовы.')}</p>{button(t('Reveal both choices','Показать оба ответа'),{kind:'show'})}</>:
        <>{heading('Pass the device','Передайте устройство')}<p>{t('Previous inputs are not displayed here. This is not a private session.','Предыдущие ответы здесь не отображаются. Это не защищённая сессия.')}</p>{button(s.stage==='handover'?t('I am participant 2','Я второй участник'):t('I am participant 2; continue confirmation','Я второй участник; продолжить подтверждение'),{kind:s.stage==='handover'?'take':'takeConfirmation'})}</>}
    </section>;
  }
  const context=<div className="ig-sense-panel ig-sense-stack">
    <details><summary>{t('Original brief','Исходный бриф')}</summary><blockquote><bdi>{s.brief}</bdi></blockquote></details>
    <h4>{t('Exact quote','Точная цитата')}</h4><blockquote><bdi>{s.quote}</bdi></blockquote>
    {s.rule!==s.quote&&<><h4>{t('Current rule','Текущая формулировка')}</h4><blockquote><bdi>{s.rule}</bdi></blockquote></>}
    {s.stage!=='newCase'&&<><h4>{t('Example','Пример')}</h4><p><bdi>{s.example}</bdi></p></>}
  </div>;
  if(s.stage==='A'||s.stage==='B'){
    return <form className="ig-sense-stack" autoComplete="off" onSubmit={e=>{e.preventDefault();if(choice)act({kind:'answer',slot:s.stage,value:choice,allowReveal:consent});}}>
      {heading(s.stage==='A'?'Participant 1':'Participant 2',s.stage==='A'?'Первый участник':'Второй участник')}
      {s.mode==='retest'&&<p className="ig-sense-message">{t('Recheck the same disputed example using the revised rule.','Повторная проверка того же спорного примера по уточнённой формулировке.')}</p>}
      {s.mode==='new'&&<p className="ig-sense-message">{t('A different example, the same rule.','Другой пример, та же формулировка.')}</p>}
      {context}
      <fieldset className="ig-sense-panel ig-sense-stack">
        <legend>{t('Does the example satisfy the rule?','Соответствует ли пример формулировке?')}</legend>
        {(['yes','no','depends'] as const).map(v=><label key={v} className="ig-sense-check"><input type="radio" name={id} autoComplete="off" checked={choice===v} onChange={()=>setChoice(v)}/>{label(v)}</label>)}
        <label className="ig-sense-check"><input type="checkbox" autoComplete="off" checked={consent} onChange={e=>setConsent(e.target.checked)}/>{t('I allow my choice to be shown after both have answered.','Разрешаю показать мой выбор, когда оба ответят.')}</label>
        <button type="submit" className="ig-sense-button ig-sense-primary" disabled={!choice||!consent}>{t('Confirm my choice','Подтвердить мой выбор')}</button>
      </fieldset>
    </form>;
  }
  if(s.stage==='newCase')return <form autoComplete="off" className="ig-sense-stack" onSubmit={e=>{e.preventDefault();act({kind:'case',example:draft},t('Use a different concrete example, not just punctuation or capitalization.','Нужен другой конкретный пример, а не только другие знаки препинания или регистр.'));}}>
    {heading('A new boundary example','Новый пограничный пример')}{context}
    <p>{t('Keep the same rule. Both people answer a genuinely different example independently.','Формулировка остаётся прежней. Оба независимо ответят на действительно другой пример.')}</p>
    <label htmlFor={id+'new'}>{t('New example','Новый пример')}</label>
    <textarea id={id+'new'} maxLength={senseLimits.case} rows={4} value={draft} required onChange={e=>{setDraft(e.target.value);setError('');}}/>
    {error&&<p role="alert" className="ig-sense-error">{error}</p>}
    <button type="submit" className="ig-sense-button ig-sense-primary" disabled={!draft.trim()}>{t('Check new example','Проверить новый пример')}</button>
  </form>;
  // Only consented, revealed phases can reach these fields.
  const final=s.stage==='matched';
  return <section className="ig-sense-stack">
    {heading(final?'Both confirmed these examples':s.stage==='confirmB'?'Participant 2: confirmation':'Compare the choices',
      final?'Оба подтвердили эти примеры':s.stage==='confirmB'?'Второй участник: подтверждение':'Сравните ответы')}
    {context}
    <div className="ig-sense-panel ig-sense-stack">
      <dl className="ig-sense-values">
        <div><dt>{t('Participant 1','Первый участник')}</dt><dd>{label(s.answers.A)}</dd></div>
        <div><dt>{t('Participant 2','Второй участник')}</dt><dd>{label(s.answers.B)}</dd></div>
      </dl>
      {s.disputed?<><p role="status">{t('There is a difference or an unresolved condition. You cannot replace this example to obtain a match.','Есть расхождение или неясное условие. Нельзя заменить спорный пример, чтобы получить совпадение.')}</p>
        <p>{t('Clarify the wording together; both must re-answer this exact example. The tool does not infer what you meant.','Уточните формулировку вместе; оба должны ответить на тот же пример заново. Инструмент не определяет, что вы имели в виду.')}</p>
        {s.editsLeft>0?<form autoComplete="off" className="ig-sense-stack" onSubmit={e=>{e.preventDefault();act({kind:'revise',rule:draft,acknowledged:consent},t('Change the wording, not just punctuation, whitespace or letter case.','Измените слова формулировки, а не только пунктуацию, пробелы или регистр.'));}}>
          <label htmlFor={id+'rule'}>{t('Clarified rule','Уточнённая формулировка')}</label>
          <textarea id={id+'rule'} maxLength={senseLimits.rule} rows={4} value={draft} required onChange={e=>{setDraft(e.target.value);setConsent(false);setError('');}}/>
          <label className="ig-sense-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>{t('We have discussed the difference and changed the wording.','Мы обсудили расхождение и изменили формулировку.')}</label>
          {error&&<p role="alert" className="ig-sense-error">{error}</p>}
          <button type="submit" className="ig-sense-button ig-sense-primary" disabled={!draft.trim()||!consent}>{t('Recheck the same example','Проверить тот же пример')}</button>
        </form>:<p>{t('Revision limit reached. Close without claiming agreement.','Достигнут предел уточнений. Закройте без вывода о согласии.')}</p>}
      </>:<>
        <p>{t('Both chose the same answer for this particular example.','Оба выбрали одинаковый ответ на этом конкретном примере.')}</p>
        {s.anchor&&s.canConfirm&&<div className="ig-sense-panel">
          <h4>{t('Earlier matching example, same current rule','Предыдущий совпавший пример, та же текущая формулировка')}</h4>
          <p><bdi>{s.anchor.example}</bdi></p><p>{t('Both chose: ','Оба выбрали: ')}{label(s.anchor.choice)}</p>
        </div>}
        {final?<p role="status">{t('Both participants separately confirmed these two examples under the current wording. This does not establish agreement on the entire brief, earlier rules, other cases, or identity.','Оба участника отдельно подтвердили эти два примера по текущей формулировке. Это не доказывает согласие по всему брифу, прошлым формулировкам, другим ситуациям или личностям.')}</p>:
          s.canConfirm?<><label className="ig-sense-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>{t('I confirm my choices on these two examples only.','Подтверждаю свои ответы только на этих двух примерах.')}</label>
            {button(s.stage==='confirmB'?t('Participant 2: confirm','Второй участник: подтверждаю'):t('Participant 1: confirm','Первый участник: подтверждаю'),{kind:'confirm',slot:s.stage==='confirmB'?'B':'A',acknowledged:consent},!consent)}
          </>:s.casesLeft>0?button(t('Check a new example','Проверить другой пример'),{kind:'next'}):<p>{t('Example limit reached. Only the displayed match is known.','Достигнут предел примеров. Известно только показанное совпадение.')}</p>}
      </>}
    </div>
  </section>;
}
