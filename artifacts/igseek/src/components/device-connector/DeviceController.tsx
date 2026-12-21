import { useCallback, useEffect, useRef, useState } from 'react';
import { DeviceCompanion } from './DeviceCompanion';

type Device = { id: string; name: string; platform: string; lastSeenAt?: string };
type Task = { id: string; deviceId: string; filename: string; status: string; expiresAt: string; detail?: string };
type Draft = { device: Device; filename: string; text: string };
type Props = {
  accessToken: string | null; ownerKey?: string; en: boolean; initialCode: string; answer: string;
  onSignIn?: () => void; onCodeUsed?: () => void;
};

const field = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
const button = 'min-h-10 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50';
const primary = 'min-h-10 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50';
const card = 'space-y-3 rounded-xl border border-border p-3 sm:p-4';
const note = 'text-xs text-muted-foreground';
const isPending = (t: Task) => t.status === 'queued' || t.status === 'awaiting_confirmation';
const nameValid = (s: string) => s.length <= 100 && /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_. -]*\.(txt|md)$/iu.test(s)
  && !s.includes('..') && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\./iu.test(s);
const targetLabel = (d: Device) => `${d.name} · ${d.platform} · ${d.id.slice(-6)}`;

function statusLabel(task: Task, en: boolean) {
  switch (task.status) {
    case 'queued': return en ? 'Queued; not yet received' : 'В очереди: устройство ещё не получило задачу';
    case 'awaiting_confirmation': return en ? 'Received; waiting for your approval on the device' : 'Получено: ждёт подтверждения на устройстве';
    case 'saved':
      if (task.detail === 'system_write') return en ? 'Saved on the device' : 'Файл записан на устройстве';
      if (task.detail === 'user_confirmed') return en ? 'You confirmed the download on the device' : 'Вы подтвердили скачивание на устройстве';
      return en ? 'Device reported the file saved' : 'Устройство сообщило о сохранении';
    case 'cancelled': return en ? 'Cancelled on the device' : 'Отменено на устройстве';
    case 'expired': return en ? 'Expired without a receipt' : 'Срок задачи истёк без подтверждения';
    case 'revoked': return en ? 'Device access revoked' : 'Доступ к устройству отозван';
    case 'error': return en ? 'Device reported a failure' : 'Устройство сообщило об ошибке';
    default: return en ? 'Unknown state; saving is not confirmed' : 'Неизвестный статус: сохранение не подтверждено';
  }
}

class HttpError extends Error {
  constructor(public readonly status: number) { super('Connector request failed'); }
}

export function DeviceController({ accessToken, ownerKey, en, initialCode, answer, onSignIn, onCodeUsed }: Props) {
  const [local, setLocal] = useState(false);
  const [code, setCode] = useState(initialCode);
  const [devices, setDevices] = useState<Device[]>([]);
  const [selected, setSelected] = useState('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [filename, setFilename] = useState('note.txt');
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<Draft | null>(null);
  const [revoke, setRevoke] = useState<Device | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const lock = useRef(false);
  const session = useRef<AbortController | null>(null);
  const readSerial = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    return () => { controller.abort(); ++readSerial.current; };
  }, []);
  useEffect(() => { if (initialCode) { setCode(initialCode); setLocal(false); } }, [initialCode]);

  const describeError = useCallback((err: unknown) => {
    const status = err instanceof HttpError ? err.status : 0;
    if (status === 401 || status === 403) return en ? 'Your session is not authorized. Sign in again.' : 'Сессия не авторизована. Войдите в IGseek снова.';
    if (status === 404) return en ? 'This code or device is no longer available. Check the code or refresh the list.' : 'Код или устройство недоступны. Проверьте код или обновите список.';
    if (status === 409) return en ? 'A task or pairing request is already in progress. Refresh the list.' : 'Задача или подключение уже в процессе. Обновите список.';
    if (status === 429) return en ? 'Too many requests. Wait before retrying.' : 'Слишком много попыток. Попробуйте позже.';
    if (status === 400 || status === 413) return en ? 'The request was rejected. Check the name, text and code.' : 'Запрос отклонён. Проверьте имя файла, текст и код.';
    return en ? 'Could not verify the result. Refresh the list before trying again.' : 'Не удалось проверить результат. Перед повтором обновите список.';
  }, [en]);

  const api = useCallback(async <T,>(action: string, fields: Record<string, unknown> = {}) => {
    const signal = session.current?.signal;
    if (!accessToken || !signal || signal.aborted) throw new HttpError(401);
    const response = await fetch('/api/device-connector', {
      method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
      body: JSON.stringify({ action, ...fields }),
    });
    if (!response.ok) throw new HttpError(response.status);
    return await response.json() as T;
  }, [accessToken]);

  const refresh = useCallback(async () => {
    if (!accessToken) return;
    const rev = ++readSerial.current;
    setLoading(true);
    try {
      const [d, t] = await Promise.all([api<{devices: Device[]}>('device_list'), api<{tasks: Task[]}>('task_list')]);
      if (rev !== readSerial.current || session.current?.signal.aborted) return;
      if (!Array.isArray(d.devices) || !Array.isArray(t.tasks)) throw new Error('Invalid response');
      setDevices(d.devices);
      setSelected(id => d.devices.some(device => device.id === id) ? id : '');
      setPreview(p => p && d.devices.some(device => device.id === p.device.id) ? p : null);
      setRevoke(p => p && d.devices.some(device => device.id === p.id) ? p : null);
      setTasks(t.tasks);
      setReadError('');
    } catch (e) {
      if (rev === readSerial.current && !session.current?.signal.aborted) setReadError(describeError(e));
    } finally { if (rev === readSerial.current && !session.current?.signal.aborted) setLoading(false); }
  }, [accessToken, api, describeError]);
  useEffect(() => { void refresh(); return () => { ++readSerial.current; }; }, [refresh]);
  const pending = tasks.some(isPending);
  useEffect(() => {
    if (!pending || !accessToken) return;
    const tick = () => { if (!document.hidden && !lock.current) void refresh(); };
    const timer = window.setInterval(tick, 6000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [pending, accessToken, refresh]);

  const act = async (op: () => Promise<void>) => {
    if (lock.current || !accessToken) return;
    lock.current = true; setBusy(true); setFeedback(''); setError('');
    try { await op(); }
    catch (e) { if (!session.current?.signal.aborted) setError(describeError(e)); }
    finally { lock.current = false; if (!session.current?.signal.aborted) setBusy(false); }
  };

  const device = devices.find(d => d.id === selected);
  const bytes = new TextEncoder().encode(text).length;
  const valid = !!device && nameValid(filename) && !!text.trim() && !text.includes('\0') && bytes <= 96 * 1024;
  if (!accessToken) return <div className={card}>
    <p>{en ? 'Sign in to your IGseek account to pair devices. No device has been linked.' : 'Войдите в аккаунт IGseek для подключения устройств. Устройство пока не связано.'}</p>
    {onSignIn && <button type="button" className={primary} onClick={onSignIn}>{en ? 'Sign in' : 'Войти'}</button>}
  </div>;

  return <div className="min-w-0 space-y-3">
    <div role="group" aria-label={en ? 'Connector mode' : 'Режим коннектора'} className="flex flex-wrap gap-2">
      <button type="button" className={local ? button : primary} aria-pressed={!local} disabled={busy} onClick={() => setLocal(false)}>{en ? 'Send a task' : 'Отправить задачу'}</button>
      <button type="button" data-testid="connector-local" className={local ? primary : button} aria-pressed={local} disabled={busy} onClick={() => {setLocal(true); setPreview(null); setRevoke(null);}}>{en ? 'Receive on this device' : 'Принимать на этом устройстве'}</button>
    </div>
    {local ? <DeviceCompanion accessToken={accessToken} ownerKey={ownerKey} en={en} /> : <>
      <section className={card}>
        <h3 className="font-semibold">{en ? 'Pair another device' : 'Подключить другое устройство'}</h3>
        <p className={note}>{en ? 'Sign in to the same IGseek account on both devices. On the other device choose “Receive on this device”. Scan its QR with your camera, or enter its code here. Confirm only a code shown on a device you control.' : 'Войдите на обоих устройствах в один аккаунт IGseek. На другом устройстве выберите «Принимать на этом устройстве». Отсканируйте его QR камерой или введите код здесь. Подтверждайте только код со своего устройства.'}</p>
        <label className="block text-sm">{en ? '8-digit code' : '8-значный код'}
          <input data-testid="connector-code" className={field} inputMode="numeric" autoComplete="off" maxLength={8} spellCheck={false} value={code} disabled={busy}
            onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))} />
        </label>
        <button type="button" data-testid="connector-pair" className={button} disabled={busy || !/^\d{8}$/.test(code)} onClick={() => void act(async () => {
          const result = await api<{deviceId: string; state: string}>('pair_confirm', {code});
          if (result.state !== 'paired' || !result.deviceId) throw new Error('No pairing acknowledgement');
          setCode(''); onCodeUsed?.(); setFeedback(en ? 'Pairing confirmed. Select the destination below.' : 'Подключение подтверждено. Ниже выберите устройство.');
          await refresh();
        })}>{en ? 'Confirm pairing' : 'Подтвердить подключение'}</button>
      </section>
      <section className={card}>
        <h3 className="font-semibold">{en ? 'Save a text file' : 'Сохранить текстовый файл'}</h3>
        <label className="block text-sm">{en ? 'Destination device' : 'Устройство назначения'}
          <select data-testid="connector-devices" className={field} value={selected} disabled={busy || !!preview || !!revoke} onChange={e => setSelected(e.target.value)}>
            <option value="">{en ? 'Choose a device…' : 'Выберите устройство…'}</option>
            {devices.map(d => <option key={d.id} value={d.id}>{targetLabel(d)}</option>)}
          </select>
        </label>
        {!!device && !preview && !revoke && <button type="button" data-testid="connector-revoke" disabled={busy} className={button} onClick={() => setRevoke(device)}>{en ? 'Disconnect device…' : 'Отключить устройство…'}</button>}
        {revoke && <div className="space-y-2 rounded-lg border p-3">
          <p>{en ? 'Revoke access and stop pending tasks for' : 'Отозвать доступ и остановить ожидающие задачи для'} <strong>{targetLabel(revoke)}</strong>?</p>
          <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} className={button} onClick={() => setRevoke(null)}>{en ? 'Keep device' : 'Оставить'}</button>
            <button type="button" data-testid="connector-revoke-confirm" disabled={busy} className={button} onClick={() => void act(async () => {
              const result = await api<{ok: boolean}>('device_revoke', {deviceId: revoke.id});
              if (!result.ok) throw new Error('No acknowledgement');
              setDevices(old => old.filter(d => d.id !== revoke.id)); setRevoke(null); setSelected('');
              setFeedback(en ? 'Device access revoked.' : 'Доступ устройства отозван.'); await refresh();
            })}>{en ? 'Confirm disconnect' : 'Подтвердить отключение'}</button></div>
        </div>}
        <label className="block text-sm">{en ? 'File name (.txt or .md)' : 'Имя файла (.txt или .md)'}
          <input data-testid="connector-filename" className={field} disabled={busy || !!preview} maxLength={100} value={filename} onChange={e => setFilename(e.target.value)} />
        </label>
        <label className="block text-sm">{en ? 'Text to send' : 'Текст для отправки'}
          <textarea data-testid="connector-text" className={field} rows={4} maxLength={98304} value={text} disabled={busy || !!preview} onChange={e => setText(e.target.value)} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" data-testid="connector-use-answer" disabled={busy || !!preview || !answer} className={button} onClick={() => setText(answer)}>{en ? 'Use last assistant answer' : 'Вставить последний ответ ассистента'}</button>
          <span className={note}>{(bytes / 1024).toFixed(1)} / 96 KiB</span>
        </div>
        {(!nameValid(filename) || bytes > 98304 || text.includes('\0')) && <p className={note}>{en ? 'Use a plain file name (.txt or .md) and up to 96 KiB of plain text.' : 'Укажите простое имя файла (.txt или .md) и не более 96 КиБ обычного текста.'}</p>}
        {!preview ? <button type="button" data-testid="connector-send" className={primary} disabled={busy || !!revoke || !valid} onClick={() => { if (device && valid) setPreview({device, filename, text}); }}>{en ? 'Review task' : 'Проверить задачу'}</button> :
          <div className="space-y-2 rounded-lg border p-3">
            <p className="break-words">{en ? 'Send' : 'Отправить'} <strong>{preview.filename}</strong> → <strong>{targetLabel(preview.device)}</strong></p>
            <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2 text-xs">{preview.text}</pre>
            <p className={note}>{en ? 'IGseek will relay the full text and file name to this device before you approve saving there.' : 'IGseek передаст весь показанный текст и имя файла на это устройство до того, как вы подтвердите сохранение на нём.'}</p>
            <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={() => setPreview(null)}>{en ? 'Edit' : 'Изменить'}</button>
              <button type="button" data-testid="connector-send-confirm" className={primary} disabled={busy} onClick={() => void act(async () => {
                const {task} = await api<{task: Task}>('task_create', {deviceId: preview.device.id, filename: preview.filename, text: preview.text});
                if (!task?.id || task.deviceId !== preview.device.id) throw new Error('No acknowledgement');
                setTasks(old => [task, ...old.filter(x => x.id !== task.id)]); setPreview(null); setText('');
                setFeedback(en ? 'Task submitted. Check its receipt below.' : 'Задача отправлена. Статус появится ниже.'); await refresh();
              })}>{en ? 'Confirm and send' : 'Подтвердить и отправить'}</button></div>
          </div>}
      </section>
      {(error || feedback) && <p role={error ? 'alert' : 'status'} className={error ? 'text-sm text-destructive' : 'text-sm'}>{error || feedback}</p>}
      <section className={card} data-testid="connector-tasks">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{en ? 'Task receipts' : 'Задачи и этапы'}</h3>
          <button type="button" className={button} data-testid="connector-refresh" disabled={busy || loading} onClick={() => void refresh()}>{loading ? (en ? 'Refreshing…' : 'Обновление…') : (en ? 'Refresh' : 'Обновить')}</button></div>
        {readError && <p role="alert" className="text-sm text-destructive">{readError}</p>}
        {!tasks.length && !loading && !readError && <p className={note}>{en ? 'No recent tasks.' : 'Недавних задач нет.'}</p>}
        <ul className="space-y-2">{tasks.map(t => <li key={t.id} className="break-words rounded-lg bg-muted/50 p-2 text-sm">
          <span className="font-medium">{t.filename}</span> · {devices.find(d => d.id === t.deviceId)?.name || t.deviceId.slice(-6)}
          <div>{statusLabel(t, en)}</div>
          {isPending(t) && t.expiresAt && !Number.isNaN(Date.parse(t.expiresAt)) && <small className={note}>{en ? 'Expires' : 'Действует до'}: {new Date(t.expiresAt).toLocaleString(en ? 'en-US' : 'ru-RU')}</small>}
        </li>)}</ul>
      </section>
    </>}
  </div>;
}
