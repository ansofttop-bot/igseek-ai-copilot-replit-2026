import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, CircleHelp, FileSpreadsheet, RotateCcw, Scale, X } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { compare, limits, start, type Origin, type Comparison } from '@/lib/live-conclusions';
import './assistant-living-conclusion.css';
import { AssistantInlineTool } from './AssistantInlineTool';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  en: boolean;
  /** Only a CSV deliberately selected by the user, never inferred from model prose. */
  initialCSV?: string;
  restoreFocus?: () => void;
  inline?: boolean;
};
type Claim = 'sum' | 'count' | 'threshold';
const claims: readonly Claim[] = ['sum', 'count', 'threshold'];
const sample = (en: boolean) => en ? 'id,group,qty\na,North,5\nb,South,8\nc,North,3' : 'id,group,qty\na,Север,5\nb,Юг,8\nc,Север,3';

export function AssistantLivingConclusion({ open, onOpenChange, en, initialCSV, restoreFocus, inline = false }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  if (inline) return open ? <AssistantInlineTool kind="living" title={en ? 'Living conclusion' : 'Живой вывод'}
    description={en ? 'Compare fixed conclusions when your data changes.' : 'Сверяйте зафиксированные выводы, когда меняются исходные данные.'}
    closeLabel={en ? 'Close comparison' : 'Закрыть сверку'} icon={<Scale size={18}/>} bodyClass="ig-living"
    onClose={() => { onOpenChange(false); restoreFocus?.(); }}>
    <LivingSession en={en} initialCSV={initialCSV} inline />
  </AssistantInlineTool> : null;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="ig-living-dialog" onOpenAutoFocus={event => {
      event.preventDefault();
      title.current?.focus({ preventScroll: true });
    }} onCloseAutoFocus={event => {
      if (restoreFocus) { event.preventDefault(); restoreFocus(); }
    }}>
      <div className="ig-living">
        <header className="ig-living__header">
          <div className="ig-living__icon"><Scale aria-hidden="true" size={22} /></div>
          <DialogTitle ref={title} tabIndex={-1}>{en ? 'Living conclusion' : 'Живой вывод'}</DialogTitle>
          <DialogClose asChild><button type="button" className="ig-living__close" aria-label={en ? 'Close comparison' : 'Закрыть сверку'}><X size={20} aria-hidden="true" /></button></DialogClose>
        </header>
        <DialogDescription>{en ? 'Compare fixed conclusions when your data changes.' : 'Сверяйте зафиксированные выводы, когда меняются исходные данные.'}</DialogDescription>
        {open && <LivingSession en={en} initialCSV={initialCSV} />}
      </div>
    </DialogContent>
  </Dialog>;
}

function LivingSession({ en, initialCSV = '', inline = false }: { en: boolean; initialCSV?: string; inline?: boolean }) {
  const t = (english: string, russian: string) => en ? english : russian;
  const id = useId();
  const [a, setA] = useState(initialCSV);
  const [b, setB] = useState('');
  const [group, setGroup] = useState('');
  const [threshold, setThreshold] = useState('');
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [result, setResult] = useState<Comparison | null>(null);
  const [errorA, setErrorA] = useState('');
  const [errorB, setErrorB] = useState('');
  const [reading, setReading] = useState<'a' | 'b' | null>(null);
  const [filename, setFilename] = useState({ a: '', b: '' });
  const tickets = useRef({ a: 0, b: 0 });
  const baselineHeading = useRef<HTMLHeadingElement>(null);
  const sourceHeading = useRef<HTMLHeadingElement>(null);
  const focusNext = useRef<'source' | 'next' | null>(null);
  const aFile = useRef<HTMLInputElement>(null);
  const bFile = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => () => { tickets.current.a++; tickets.current.b++; }, []);
  useLayoutEffect(() => {
    if (focusNext.current === 'next' && origin) baselineHeading.current?.focus();
    if (focusNext.current === 'source' && !origin) sourceHeading.current?.focus();
    focusNext.current = null;
  }, [origin]);
  const fmt = (value: number | boolean | null) => value === null ? t('Not in group', 'Нет в группе') : typeof value === 'boolean' ?
    value ? t('Yes', 'Да') : t('No', 'Нет') : value.toLocaleString(en ? 'en' : 'ru');
  const label = (key: Claim) => key === 'sum' ? t('Quantity total', 'Сумма количества') :
    key === 'count' ? t('Matching rows', 'Число строк в группе') :
    t('Total ≥ threshold?', 'Сумма ≥ порога?');
  const invalidate = (side: 'a' | 'b') => {
    tickets.current[side]++;
    setReading(null);
    if (side === 'a') setErrorA('');
    else { setResult(null); setErrorB(''); }
  };
  const setText = (side: 'a' | 'b', text: string) => {
    invalidate(side);
    setFilename(old => ({ ...old, [side]: '' }));
    const file = side === 'a' ? aFile : bFile;
    if (file.current) file.current.value = '';
    if (text.length > limits.bytes || new TextEncoder().encode(text).length > limits.bytes) {
      const message = t('CSV must not exceed 64 KiB.', 'CSV должен быть не больше 64 КиБ.');
      if (side === 'a') { setA(''); setErrorA(message); } else { setB(''); setErrorB(message); }
      return;
    }
    if (side === 'a') setA(text); else setB(text);
  };
  const loadFile = async (side: 'a' | 'b', file: File) => {
    // Clearing the text first prevents an old table from remaining selected if the new file fails.
    invalidate(side);
    const mine = tickets.current[side];
    setFilename(old => ({ ...old, [side]: file.name }));
    if (side === 'a') setA(''); else setB('');
    setReading(side);
    try {
      if (file.size > limits.bytes) throw new Error(t('The file is larger than 64 KiB.', 'Размер файла больше 64 КиБ.'));
      const bytes = await file.arrayBuffer();
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (mine !== tickets.current[side]) return;
      if (side === 'a') setA(text); else setB(text);
    } catch (e) {
      if (mine !== tickets.current[side]) return;
      const message = file.size > limits.bytes && e instanceof Error ? e.message :
        t('Could not read the file. Choose a UTF-8 CSV.', 'Не удалось прочитать файл. Выберите CSV в UTF-8.');
      if (side === 'a') setErrorA(message); else setErrorB(message);
      setFilename(old => ({ ...old, [side]: '' }));
    } finally { if (mine === tickets.current[side]) setReading(null); }
  };
  const freeze = () => {
    if (reading || origin) return;
    try {
      const fixed = start(a, group, threshold, en);
      tickets.current.a++; setErrorA(''); setErrorB('');
      focusNext.current = 'next'; setOrigin(fixed); setB(''); setResult(null);
    } catch (e) { setErrorA(e instanceof Error ? e.message : t('Could not check the source.', 'Не удалось проверить исходную таблицу.')); }
  };
  const recheck = () => {
    if (!origin || reading) return;
    setResult(null); setErrorB('');
    try { setResult(compare(origin, b, en)); }
    catch (e) { setErrorB(e instanceof Error ? e.message : t('Comparison not completed.', 'Сверка не выполнена.')); }
  };
  const reset = () => {
    tickets.current.a++; tickets.current.b++;
    focusNext.current = 'source';
    setOrigin(null); setResult(null); setA(''); setB(''); setGroup(''); setThreshold('');
    setErrorA(''); setErrorB(''); setReading(null); setFilename({ a: '', b: '' });
  };
  const fileInput = (side: 'a' | 'b') => {
    const ref = side === 'a' ? aFile : bFile;
    const labelText = side === 'a' ? t('Choose original CSV', 'Выбрать исходный CSV') : t('Choose updated CSV', 'Выбрать обновлённый CSV');
    return <div className="ig-living__file">
      <input type="file" id={id + side + '-file'} className="hidden" ref={ref} aria-label={labelText}
        accept=".csv,text/csv" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void loadFile(side, file);
        }} />
      <button type="button" className="ig-living__button" onClick={() => ref.current?.click()}><FileSpreadsheet size={16} aria-hidden="true"/>{labelText}</button>
      {filename[side] && <span className="ig-living__muted ig-living__filename" dir="auto">{filename[side]}</span>}
    </div>;
  };
  return <>
    <p className="ig-living__notice">{t('Three local calculations only: total, row count and threshold. This checks the supplied table, not real-world facts or claims in an AI answer. Nothing is sent to the model, uploaded or saved. Closing the tool discards the comparison.',
      'Только три локальных расчёта: сумма, число строк и порог. Проверяются данные таблицы, а не факты о мире или утверждения ответа ИИ. Данные не отправляются модели, не загружаются и не сохраняются. При закрытии инструмента сверка сбрасывается.')}</p>
    <details className="ig-living__rules">
      <summary>{t('What your CSV must contain', 'Требования к CSV')}</summary>
      <p>{t('UTF-8, comma-separated, up to 64 KiB and 1,000 data rows (32 columns at most). Use the headers id, group, qty. IDs must be unique; quantity and threshold must be whole numbers from 0 to 1,000,000,000. Group names match exactly after trimming and Unicode normalization. Missing quantities make the total and threshold unverifiable; an ambiguous ID can invalidate the whole comparison.',
        'UTF-8, разделитель — запятая, до 64 КиБ и 1000 строк данных (не более 32 столбцов). Заголовки id, group, qty. Уникальные id, количество и порог — целые числа от 0 до 1 000 000 000. Группа сопоставляется точно после удаления крайних пробелов и нормализации Unicode. Без количества нельзя проверить сумму и порог; неоднозначный id может сделать невозможной всю сверку.')}</p>
    </details>
    {!origin ? <form className="ig-living__step" onSubmit={event => { event.preventDefault(); freeze(); }}>
      <h3 ref={sourceHeading} tabIndex={-1}>{t('1. Original table and rules', '1. Исходная таблица и правила')}</h3>
      <div className="ig-living__file">
        {fileInput('a')}
        <button type="button" className="ig-living__button" disabled={!!a || reading === 'a'} onClick={() => {
          setText('a', sample(en)); setGroup(en ? 'North' : 'Север'); setThreshold('9');
        }}>{t('Try sample', 'Подставить пример')}</button>
      </div>
      <label htmlFor={id + 'a'}>{t('Original CSV text', 'Текст исходного CSV')}</label>
      <textarea id={id + 'a'} rows={inline ? 3 : 4} value={a} spellCheck={false} onChange={e => setText('a', e.target.value)}
        placeholder={'id,group,qty'} className="ig-living__csv" />
      {reading === 'a' && <p role="status">{t('Reading file…', 'Чтение файла…')}</p>}
      <div className="ig-living__fields">
        <div><label htmlFor={id + 'group'}>{t('Group', 'Группа')}</label>
          <input id={id + 'group'} maxLength={80} required value={group} onChange={e => { setGroup(e.target.value); setErrorA(''); }} /></div>
        <div><label htmlFor={id + 'threshold'}>{t('Threshold', 'Порог суммы')}</label>
          <input id={id + 'threshold'} inputMode="numeric" maxLength={10} required value={threshold} onChange={e => { setThreshold(e.target.value); setErrorA(''); }} /></div>
      </div>
      {errorA && <p role="alert" className="ig-living__error">{errorA}</p>}
      <button type="submit" className="ig-living__button ig-living__primary" disabled={!a.trim() || !group.trim() || !threshold.trim() || reading !== null}>
        {t('Check and fix baseline', 'Проверить и зафиксировать')} <ArrowRight size={16} aria-hidden="true"/>
      </button>
    </form> : <>
      <section className="ig-living__step ig-living__baseline" aria-label={t('Fixed baseline', 'Зафиксированный исходный вывод')}>
        <div className="ig-living__split">
          <h3 ref={baselineHeading} tabIndex={-1}><CheckCircle2 size={17} aria-hidden="true"/>{t('Original conclusion', 'Исходный вывод')}</h3>
          <span className="ig-living__badge">{t('Fixed', 'Зафиксирован')}</span>
        </div>
        <p>{t('Group:', 'Группа:')} <bdi>{origin.spec.group}</bdi> · {t('Threshold:', 'Порог:')} {fmt(origin.spec.threshold)}</p>
        <dl className="ig-living__values">{claims.map(key => <div key={key}>
          <dt>{label(key)}</dt><dd>{fmt(origin.claims[key].value)}</dd>
        </div>)}</dl>
        <details><summary>{t('Original contributing rows', 'Исходные опорные строки')}</summary>
          <ul className="ig-living__rows">{origin.claims.sum.support.map(([key, qty]) =>
            <li key={key}><bdi>{key}</bdi>: {fmt(qty)}</li>)}{origin.claims.sum.support.length === 0 && <li>{t('None', 'Нет')}</li>}</ul>
        </details>
      </section>
      <form className="ig-living__step" onSubmit={event => { event.preventDefault(); recheck(); }}>
        <h3>{t('2. Updated table', '2. Обновлённая таблица')}</h3>
        <p className="ig-living__muted">{t('Choose changed data. Every check uses the fixed original and the same rules.', 'Выберите изменившиеся данные. Каждая сверка использует зафиксированный исходник и те же правила.')}</p>
        {fileInput('b')}
        <label htmlFor={id + 'b'}>{t('Updated CSV text', 'Текст обновлённого CSV')}</label>
        <textarea id={id + 'b'} rows={inline ? 3 : 4} value={b} spellCheck={false} onChange={e => setText('b', e.target.value)}
          placeholder={'id,group,qty'} className="ig-living__csv"/>
        {reading === 'b' && <p role="status">{t('Reading file…', 'Чтение файла…')}</p>}
        {errorB && <p role="alert" className="ig-living__error">{errorB}</p>}
        <button type="submit" className="ig-living__button ig-living__primary" disabled={!b.trim() || reading !== null}>
          {t('Recheck conclusions', 'Перепроверить выводы')} <ArrowRight size={16} aria-hidden="true"/>
        </button>
      </form>
      <p role="status" className="ig-living__status">{result ?
        t('Changed: ', 'Изменились: ') + claims.filter(k => result[k].status === 'changed').length + '. ' +
        t('Same: ', 'Прежние: ') + claims.filter(k => result[k].status === 'same').length + '. ' +
        t('Unverifiable: ', 'Не проверить: ') + claims.filter(k => result[k].status === 'unknown').length + '.' :
        errorB ? t('Comparison not completed.', 'Сверка не выполнена.') : t('Updated data has not been checked.', 'Новые данные ещё не проверены.')}</p>
      {result && <section className="ig-living__results" aria-label={t('Comparison result', 'Результаты сверки')}>
        {claims.map(key => {
          const claim = result[key];
          return <article className="ig-living__claim" key={key} data-claim={key} data-status={claim.status}>
            <div className="ig-living__split"><h3>{label(key)}</h3><span className="ig-living__badge">
              {claim.status === 'unknown' ? <CircleHelp size={15} aria-hidden="true"/> : claim.status === 'changed' ? <ArrowRight size={15} aria-hidden="true"/> : <CheckCircle2 size={15} aria-hidden="true"/>}
              {claim.status === 'changed' ? t('Changed', 'Изменился') : claim.status === 'same' ? t('Same', 'Прежний') : t('Unverifiable', 'Не проверить')}</span></div>
            <p>{t('Before:', 'Было:')} <strong>{fmt(claim.before)}</strong>{claim.status !== 'unknown' && <> · {t('Now:', 'Стало:')} <strong>{fmt(claim.after)}</strong>
              {typeof claim.before === 'number' && typeof claim.after === 'number' && claim.before !== claim.after && <span> ({claim.after > claim.before ? '+' : ''}{fmt(claim.after - claim.before)})</span>}</>}</p>
            {claim.status === 'unknown' ? <p>{claim.reason}</p> : <>
              {claim.status === 'same' && claim.changed.length > 0 && <p className="ig-living__muted">{t('The result is the same, but its supporting data changed.', 'Вывод прежний, но опорные данные изменились.')}</p>}
              <details><summary>{claim.changed.length ? t('Changed contributing rows: ', 'Изменившиеся опорные строки: ') + claim.changed.length : t('Show contributing rows', 'Показать опорные строки')}</summary>
                {claim.changed.length > 0 && <ul className="ig-living__rows">{claim.changed.map(change => <li key={change.id}><bdi>{change.id}</bdi>: {key === 'count' ? change.before === null ? t('Entered group', 'Добавилась в группу') : t('Left group', 'Выбыла из группы') : <>{fmt(change.before)} → {fmt(change.after)}</>}</li>)}</ul>}
                <p>{t('Current contributing IDs:', 'Текущие опорные id:')} {claim.support.length ? claim.support.map((row, i) => <span key={row}><bdi>{row}</bdi>{i < claim.support.length - 1 ? ', ' : ''}</span>) : t('none', 'нет')}</p>
              </details>
            </>}
          </article>;
        })}
      </section>}
      <button type="button" className="ig-living__button ig-living__reset" onClick={reset}><RotateCcw size={16} aria-hidden="true"/>{t('Start over (discard fixed baseline)', 'Начать заново (сбросить исходник)')}</button>
    </>}
  </>;
}
