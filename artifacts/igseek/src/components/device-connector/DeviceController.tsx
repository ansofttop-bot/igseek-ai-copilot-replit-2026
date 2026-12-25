import { useCallback, useEffect, useRef, useState } from 'react';
import { DeviceCompanion } from './DeviceCompanion';

import { MAX_SHARED_FILES, MAX_SHARED_FILE_SIZE, publicHttpsDestination, safeTextFilename, type DeviceTaskKind } from '@/lib/device-task-browser';

type Device = { id: string; name: string; platform: string; lastSeenAt?: string; online?: boolean; capabilities?: string[] };
type Task = { id: string; deviceId: string; filename?: string; kind?: DeviceTaskKind; status: string; expiresAt: string; claimExpiresAt?: string; deliveryError?: string; detail?: string; result?: unknown; resultExpiresAt?: string };
type Payload = { kind: 'save_text'; filename: string; text: string }
  | { kind: 'open_https_link'; url: string }
  | { kind: 'git_status' | 'disk_space' | 'choose_text_files' };
type Draft = { device: Device; payload: Payload };
type Props = {
  accessToken: string | null; ownerKey?: string; en: boolean; initialCode: string; answer: string;
  onSignIn?: () => void; onCodeUsed?: () => void;
};

const field = 'ig-device-field w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
const button = 'min-h-10 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50';
const primary = 'min-h-10 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50';
const card = 'ig-device-section space-y-3 rounded-xl border border-border p-3 sm:p-4';
const note = 'text-xs text-muted-foreground';
const isPending = (t: Task) => t.status === 'queued' || t.status === 'awaiting_confirmation';
const kinds: DeviceTaskKind[] = ['save_text', 'choose_text_files', 'open_https_link', 'disk_space', 'git_status'];
const taskLabels: Record<DeviceTaskKind, [string, string]> = {
  save_text: ['Save a text file', 'Сохранить текстовый файл'],
  choose_text_files: ['Request selected file names', 'Запросить имена выбранных файлов'],
  open_https_link: ['Open a public HTTPS link', 'Открыть публичную HTTPS-ссылку'],
  disk_space: ['Check free space (desktop companion)', 'Свободное место на ПК'],
  git_status: ['Check Git status (Linux terminal)', 'Проверить статус Git (терминал Linux)'],
};
const supports = (device: Device, kind: DeviceTaskKind) => device.capabilities ? device.capabilities.includes(kind) : kind === 'save_text';
const targetLabel = (d: Device) => `${d.name} · ${d.platform} · ${d.id.slice(-6)}`;

const offlineText = (en: boolean) => en
  ? 'Device is unavailable. Open its receiver and try again. No task was sent.'
  : 'Устройство недоступно. Откройте приёмник и повторите. Задача не отправлена.';

function statusLabel(task: Task, en: boolean) {
  if (task.deliveryError === 'DEVICE_OFFLINE') return en
    ? 'Not delivered: the device stopped responding. No action was started.'
    : 'Не доставлено: устройство перестало отвечать. Действие не началось.';
  switch (task.status) {
    case 'queued': return en ? 'Delivering now; the device has not accepted it yet' : 'Идёт доставка: устройство ещё не приняло задачу';
    case 'awaiting_confirmation': return en ? 'Received; waiting for your approval on the device' : 'Получено: ждёт подтверждения на устройстве';
    case 'saved':
      if (task.detail === 'system_write') return en ? 'Saved on the device' : 'Файл записан на устройстве';
      if (task.detail === 'user_confirmed') return en ? 'You confirmed the download on the device' : 'Вы подтвердили скачивание на устройстве';
      return en ? 'Device reported the file saved' : 'Устройство сообщило о сохранении';
    case 'completed':
      if (task.detail === 'browser_open_requested') return en ? 'New tab requested; loading not verified' : 'Запрошено открытие вкладки. Загрузка страницы не проверялась';
      if (task.detail === 'user_shared') return en ? 'File names and sizes shared after local approval' : 'Имена и размеры файлов отправлены после подтверждения на устройстве';
      if (task.detail === 'terminal_exit') return en ? 'Terminal returned its result' : 'Терминал передал результат';
      return en ? 'Device reported completion; result unverified' : 'Устройство сообщило о завершении; результат не проверен';
    case 'cancelled': return en ? 'Cancelled on the device' : 'Отменено на устройстве';
    case 'expired': return en ? 'Expired without a receipt' : 'Срок задачи истёк без подтверждения';
    case 'revoked': return en ? 'Device access revoked' : 'Доступ к устройству отозван';
    case 'error': return en ? 'Device reported a failure' : 'Устройство сообщило об ошибке';
    default: return en ? 'Unknown state; saving is not confirmed' : 'Неизвестный статус: сохранение не подтверждено';
  }
}

function TaskReceipt({ task, en }: { task: Task; en: boolean }) {
  if ((task.resultExpiresAt && Date.parse(task.resultExpiresAt) <= Date.now()) || task.status !== 'completed' || !task.result || typeof task.result !== 'object') return null;
  const result = task.result as Record<string, unknown>;
  if ((task.kind === 'git_status' || task.kind === 'disk_space') && task.detail === 'terminal_exit' && typeof result.output === 'string') {
    return <pre data-testid={task.kind === 'git_status' ? 'connector-git-output' : 'connector-disk-output'} tabIndex={0} className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-background p-2 text-xs">
      {result.output.slice(0, 16384)}
    </pre>;
  }
  if (task.kind === 'choose_text_files' && task.detail === 'user_shared' && Array.isArray(result.files)) {
    const files = result.files.slice(0, MAX_SHARED_FILES).flatMap(f =>
      f && typeof f.name === 'string' && safeTextFilename(f.name) && Number.isSafeInteger(f.size) && f.size >= 0 && f.size <= MAX_SHARED_FILE_SIZE
        ? [{name: f.name as string, size: f.size as number}] : [],
    );
    return <ul data-testid="connector-file-result" className="mt-2 space-y-1">
      {files.map((f, index) => <li key={index}>{f.name} ({f.size.toLocaleString(en ? 'en-US' : 'ru-RU')} {en ? 'bytes' : 'байт'})</li>)}
    </ul>;
  }
  return null;
}

class HttpError extends Error {
  constructor(public readonly status: number, public readonly code?: string) { super('Connector request failed'); }
}

export function DeviceController({ accessToken, ownerKey, en, initialCode, answer, onSignIn, onCodeUsed }: Props) {
  const [local, setLocal] = useState(false);
  const [keepReceiver, setKeepReceiver] = useState(false);
  const [code, setCode] = useState(initialCode);
  const [devices, setDevices] = useState<Device[]>([]);
  const [selected, setSelected] = useState('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [kind, setKind] = useState<DeviceTaskKind>('save_text');
  const [url, setUrl] = useState('');
  const [filename, setFilename] = useState('note.txt');
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<Draft | null>(null);
  const [revoke, setRevoke] = useState<Device | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [deliveryFailed, setDeliveryFailed] = useState(false);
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
    if (err instanceof HttpError && err.status === 409 && err.code === 'DEVICE_OFFLINE') return offlineText(en);
    if (err instanceof HttpError && err.status === 503 && err.code === 'CONNECTOR_NOT_CONFIGURED') return en
      ? 'Device connector storage is not set up yet. Pairing is unavailable.'
      : 'Хранилище коннектора ещё не настроено. Привязка устройств недоступна.';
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
    if (!response.ok) {
      // Only a known machine code changes client behavior. Never display response bodies.
      const error = (response.status === 409 || response.status === 503) ? await response.json().catch(() => null) : null;
      throw new HttpError(response.status, error?.code === 'DEVICE_OFFLINE' || error?.code === 'CONNECTOR_NOT_CONFIGURED' ? error.code : undefined);
    }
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
      setPreview(p => p && d.devices.some(device => device.id === p.device.id && supports(device, p.payload.kind)) ? p : null);
      setRevoke(p => p && d.devices.some(device => device.id === p.id) ? p : null);
      setTasks(t.tasks);
      setReadError('');
    } catch (e) {
      if (rev === readSerial.current && !session.current?.signal.aborted) setReadError(describeError(e));
    } finally { if (rev === readSerial.current && !session.current?.signal.aborted) setLoading(false); }
  }, [accessToken, api, describeError]);
  useEffect(() => { void refresh(); return () => { ++readSerial.current; }; }, [refresh]);
  useEffect(() => {
    const expiry = tasks.reduce((next, task) => {
      const t = task.result ? Date.parse(task.resultExpiresAt || '') : NaN;
      return Number.isFinite(t) ? Math.min(next, t) : next;
    }, Infinity);
    if (!Number.isFinite(expiry)) return;
    const wake = window.setTimeout(() => {
      const now = Date.now();
      setTasks(list => list.map(t => t.result && Date.parse(t.resultExpiresAt || '') <= now ? {...t, result: undefined} : t));
    }, Math.max(0, expiry - Date.now()) + 15);
    return () => clearTimeout(wake);
  }, [tasks]);
  const pending = tasks.some(isPending);
  const hasDevices = devices.length > 0;
  useEffect(() => {
    if (local || (!pending && !hasDevices) || !accessToken) return;
    const tick = () => { if (!document.hidden && !lock.current) void refresh(); };
    const timer = window.setInterval(tick, 6000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [pending, hasDevices, local, accessToken, refresh]);
  const nextClaim = tasks.reduce((next, task) => {
    const expiry = task.status === 'queued' ? Date.parse(task.claimExpiresAt || '') : NaN;
    return Number.isFinite(expiry) && expiry > Date.now() ? Math.min(next, expiry) : next;
  }, Infinity);
  useEffect(() => {
    if (local || !Number.isFinite(nextClaim)) return;
    const wake = window.setTimeout(() => {
      if (!document.hidden && !lock.current) void refresh();
    }, Math.max(0, nextClaim - Date.now()) + 100);
    return () => clearTimeout(wake);
  }, [local, nextClaim, refresh]);

  const act = async (op: () => Promise<void>) => {
    if (lock.current || !accessToken) return;
    lock.current = true; setBusy(true); setFeedback(''); setError(''); setDeliveryFailed(false);
    try { await op(); }
    catch (e) {
      if (!session.current?.signal.aborted) {
        setError(describeError(e));
        if (e instanceof HttpError && e.code === 'DEVICE_OFFLINE') {
          setDeliveryFailed(true);
          void refresh();
        }
      }
    }
    finally { lock.current = false; if (!session.current?.signal.aborted) setBusy(false); }
  };

  const device = devices.find(d => d.id === selected);
  const available = device ? kinds.filter(k => supports(device, k)) : kinds;
  const activeKind = available.includes(kind) ? kind : available[0];
  const bytes = new TextEncoder().encode(text).length;
  const invalidText = /[\u0000\uD800-\uDFFF]/u.test(text) || bytes > 96 * 1024;
  const link = publicHttpsDestination(url.trim());
  const payload: Payload | null = activeKind === 'save_text' ? safeTextFilename(filename) && text.trim() && !invalidText ? {kind: 'save_text', filename, text} : null
    : activeKind === 'open_https_link' ? link ? {kind: 'open_https_link', url: link} : null
    : activeKind === 'git_status' || activeKind === 'disk_space' || activeKind === 'choose_text_files' ? {kind: activeKind} : null;
  const label = (k: DeviceTaskKind) => taskLabels[k]?.[en ? 0 : 1] || (en ? 'Device task' : 'Задача для устройства');
  if (!accessToken) return <div className={card}>
    <p>{en ? 'Sign in to your IGseek account to pair devices. No device has been linked.' : 'Войдите в аккаунт IGseek для подключения устройств. Устройство пока не связано.'}</p>
    {onSignIn && <button type="button" className={primary} onClick={onSignIn}>{en ? 'Sign in' : 'Войти'}</button>}
  </div>;

  return <div className="ig-device-controller min-w-0 space-y-3">
    <div role="group" aria-label={en ? 'Connector mode' : 'Режим коннектора'} className="ig-device-modes">
      <button type="button" data-testid="connector-send-mode" className={local ? button : primary} aria-pressed={!local} disabled={busy} onClick={() => {
        setLocal(false);
        if (local) void refresh();
      }}>{en ? 'Send a task' : 'Отправить задачу'}</button>
      <button type="button" data-testid="connector-local" className={local ? primary : button} aria-pressed={local} disabled={busy} onClick={() => {setKeepReceiver(true); setLocal(true); setPreview(null); setRevoke(null);}}>{en ? 'Receive on this device' : 'Принимать на этом устройстве'}</button>
    </div>
    {keepReceiver && <div hidden={!local}><DeviceCompanion accessToken={accessToken} ownerKey={ownerKey} en={en} panelActive={local} /></div>}
    {!local && <>
      <section className={card}>
        <h3 className="font-semibold">{en ? 'Pair a receiver' : 'Подключить приёмник'}</h3>
        <p className={note}>{en ? 'Open “Receive on this device”, then enter its pairing code here. Both sides must use the same IGseek account. On one phone, switch between Receive and Send in this dialog; do not close it.' : 'Откройте «Принимать на этом устройстве», затем введите код привязки здесь. Обе стороны должны быть в одном аккаунте IGseek. На одном телефоне переключайтесь между приёмом и отправкой, не закрывая это окно.'}</p>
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
        <h3 className="font-semibold">{en ? 'Send a task' : 'Отправить задачу'}</h3>
        <label className="block text-sm">{en ? 'Destination device' : 'Устройство назначения'}
          <select data-testid="connector-devices" className={field} value={selected} disabled={busy || !!preview || !!revoke} onChange={e => { setSelected(e.target.value); setKind(kinds.find(k => { const next = devices.find(d => d.id === e.target.value); return next && supports(next, k); }) || 'save_text'); }}>
            <option value="">{en ? 'Choose a device…' : 'Выберите устройство…'}</option>
            {devices.map(d => <option key={d.id} value={d.id}>{targetLabel(d)}</option>)}
          </select>
        </label>
        {device && <p className={note} data-testid="connector-presence" data-online={device.online === undefined ? 'unknown' : String(device.online)}>
          {readError || device.online === undefined
            ? (en ? 'Connection status unknown.' : 'Статус подключения неизвестен.')
            : device.online
              ? (en ? 'Receiver connected recently.' : 'Приёмник недавно был на связи.')
              : (en ? 'Device unavailable. Open the receiver before sending.' : 'Устройство недоступно. Перед отправкой откройте приёмник.')}
        </p>}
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
        <label className="block text-sm">{en ? 'Task type' : 'Тип задачи'}
          <select data-testid="connector-kind" className={field} disabled={busy || !!preview || available.length === 0} value={activeKind || ''} onChange={e => setKind(e.target.value as DeviceTaskKind)}>
            {available.map(k => <option key={k} value={k}>{label(k)}</option>)}
          </select>
        </label>
        {activeKind === 'save_text' && <>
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
        {(!safeTextFilename(filename) || invalidText) && <p className={note}>{en ? 'Use a plain file name (.txt or .md) and up to 96 KiB of plain text.' : 'Укажите простое имя файла (.txt или .md) и не более 96 КиБ обычного текста.'}</p>}
        </>}
        {activeKind === 'open_https_link' && <label className="block space-y-1 text-sm">{en ? 'Public HTTPS address' : 'Публичный HTTPS-адрес'}
          <input data-testid="connector-url" className={field} type="url" inputMode="url" autoComplete="off" spellCheck={false} disabled={busy || !!preview} maxLength={2048} value={url} onChange={e => setUrl(e.target.value)} />
          {url && !link && <span className={note}>{en ? 'Use a public HTTPS address without credentials or private links.' : 'Укажите публичный HTTPS-адрес без логина, пароля и приватных ссылок.'}</span>}
        </label>}
        {activeKind === 'choose_text_files' && <p className={note}>{en ? 'The receiving browser lets you select .txt/.md files. Only names and sizes you approve are returned; no paths or contents.' : 'В браузере на устройстве выберите файлы .txt/.md. Вернутся только одобренные вами имена и размеры, без путей и содержимого.'}</p>}
        {activeKind === 'disk_space' && <p className={note}>{en ? 'On Linux the companion checks the root filesystem; on Windows it checks the system drive. No project path or custom command is sent. The companion controls permission to check and share.' : 'На Linux проверяется корневая файловая система, на Windows — системный диск. Путь к проекту и команда не передаются. Проверка и отправка результата подтверждаются в приложении на ПК.'}</p>}
        {activeKind === 'git_status' && <p className={note}>{en ? 'Requires the IGseek Linux terminal receiver. It asks for consent to check Git status in the project chosen locally and asks before sharing output. The browser does not run Git.' : 'Нужен приёмник IGseek для терминала Linux. Он запросит согласие на проверку статуса Git в проекте, выбранном локально, и отдельное согласие на отправку вывода. Браузер Git не запускает.'}</p>}
        {!preview ? <button type="button" data-testid="connector-send" className={primary} disabled={busy || !!revoke || !device || !payload} onClick={() => { if (device && payload) setPreview({device, payload}); }}>{en ? 'Review task' : 'Проверить задачу'}</button> :
          <div className="space-y-2 rounded-lg border p-3">
            <p className="break-words"><strong>{label(preview.payload.kind)}</strong> → <strong>{targetLabel(preview.device)}</strong></p>
            {preview.payload.kind === 'save_text' && <>
              <p className="break-words">{preview.payload.filename}</p>
              <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2 text-xs">{preview.payload.text}</pre>
              <p className={note}>{en ? 'IGseek will relay the full text and file name to this device before you approve saving there.' : 'IGseek передаст весь показанный текст и имя файла на это устройство до того, как вы подтвердите сохранение на нём.'}</p>
            </>}
            {preview.payload.kind === 'open_https_link' && <>
              <p className="break-all font-mono text-sm">{preview.payload.url}</p>
              <p className={note}>{en ? 'IGseek will relay this address to that browser. It opens only if you click there. The site may redirect you. Loading the page is not verified.' : 'IGseek передаст этот адрес в браузер устройства. Новая вкладка откроется только после нажатия там. Сайт может перенаправить вас. Загрузка страницы не проверяется.'}</p>
            </>}
            {preview.payload.kind === 'choose_text_files' && <p className={note}>{en ? 'Share selected file names and sizes back to your IGseek account only after reviewing them on the receiving device. Private names should stay unchecked.' : 'Отправка имён и размеров выбранных файлов в ваш аккаунт IGseek начнётся только после проверки на устройстве. Не отмечайте приватные имена.'}</p>}
            {preview.payload.kind === 'disk_space' && <p className={note}>{en ? 'Request available space on this PC’s system drive or root filesystem. No files are read or listed and no project path is sent.' : 'Запросить свободное место на системном диске или в корневой файловой системе этого ПК. Файлы не читаются и не перечисляются, путь к проекту не отправляется.'}</p>}
            {preview.payload.kind === 'git_status' && <p className={note}>{en ? 'Request the status of the Git project picked in the Linux terminal, not a command or project path. Approved output can contain local file names.' : 'Это запрос статуса Git для проекта, выбранного в терминале Linux, а не передача команды или пути. Одобренный вывод может содержать имена локальных файлов.'}</p>}
            <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={() => setPreview(null)}>{en ? 'Edit' : 'Изменить'}</button>
              <button type="button" data-testid="connector-send-confirm" className={primary} disabled={busy} onClick={() => void act(async () => {
                const {task} = await api<{task: Task}>('task_create', {deviceId: preview.device.id, ...preview.payload});
                if (!task?.id || task.deviceId !== preview.device.id || (task.kind || 'save_text') !== preview.payload.kind) throw new Error('No acknowledgement');
                setTasks(old => [task, ...old.filter(x => x.id !== task.id)]); setPreview(null); setText('');
                await refresh();
              })}>{en ? 'Confirm and send' : 'Подтвердить и отправить'}</button></div>
          </div>}
        {deliveryFailed && <p role="alert" data-testid="connector-send-offline" className="text-sm text-destructive">{error}</p>}
      </section>
      {!deliveryFailed && (error || feedback) && <p role={error ? 'alert' : 'status'} className={error ? 'text-sm text-destructive' : 'text-sm'}>{error || feedback}</p>}
      <section className={card} data-testid="connector-tasks">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{en ? 'Task receipts' : 'Задачи и этапы'}</h3>
          <button type="button" className={button} data-testid="connector-refresh" disabled={busy || loading} onClick={() => void refresh()}>{loading ? (en ? 'Refreshing…' : 'Обновление…') : (en ? 'Refresh' : 'Обновить')}</button></div>
        {readError && <p role="alert" className="text-sm text-destructive">{readError}</p>}
        {!tasks.length && !loading && !readError && <p className={note}>{en ? 'No recent tasks.' : 'Недавних задач нет.'}</p>}
        <ul className="space-y-2">{tasks.map(t => <li key={t.id} className="break-words rounded-lg bg-muted/50 p-2 text-sm">
          <span className="font-medium">{t.filename || label(t.kind || 'save_text')}</span> · {devices.find(d => d.id === t.deviceId)?.name || t.deviceId.slice(-6)}
          <div>{statusLabel(t, en)}</div>
          <TaskReceipt task={t} en={en}/>
          {isPending(t) && !Number.isNaN(Date.parse((t.status === 'queued' ? t.claimExpiresAt : t.expiresAt) || '')) && <small className={note}>
            {en ? 'Expires' : 'Действует до'}: {new Date((t.status === 'queued' ? t.claimExpiresAt : t.expiresAt)!).toLocaleString(en ? 'en-US' : 'ru-RU')}
          </small>}
        </li>)}</ul>
      </section>
    </>}
  </div>;
}
