import { useEffect, useRef, useState } from "react";
import { downloadBrowserFile } from "@/lib/download-browser-file";
import {
  detectDevicePlatform, devicePairUrl, deviceRequest, DeviceResponseError, getDeviceSavePicker,
  readDevicePair, readDevicePairStatus, readDeviceTokenExpiry, readBrowserTask, secureDeviceOrigin, writeDeviceTask,
  type DeviceOutcome, type DevicePair, type BrowserTask,
} from "@/lib/device-companion";
import { BROWSER_DEVICE_TASKS, TERMINAL_DEVICE_TASKS, MAX_SHARED_FILES, publicHttpsDestination, selectedTextFileMetadata, type SharedTextFile } from "@/lib/device-task-browser";

type Props = { accessToken: string; en: boolean; ownerKey?: string; panelActive?: boolean };
type Mode = "ready" | "fallback" | "receipt";
type Notice = "pair" | "expired" | "connection" | "revoked" | "withdrawn" | "save" | "report" | "no-picker";
const POLL = 2_500;
const FRESH = POLL * 3;
const DEVICE_NAME = /^[\p{L}\p{M}\p{N} ()_.-]{1,64}$/u;
const button = "inline-flex min-h-10 items-center justify-center rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted focus-visible:ring-2 disabled:opacity-50";
const sameTask = (a: BrowserTask, b: BrowserTask | null) => b && a.id === b.id && a.kind === b.kind && a.expiresAt === b.expiresAt &&
  (a.kind !== "save_text" || (b.kind === "save_text" && a.filename === b.filename && a.text === b.text)) &&
  (a.kind !== "open_https_link" || (b.kind === "open_https_link" && a.url === b.url));
const revoked = (e: unknown) => e instanceof DeviceResponseError && (e.status === 401 || e.status === 403);
const withdrawn = (e: unknown) => e instanceof DeviceResponseError && (e.status === 404 || e.status === 409);

export function DeviceCompanion(props: Props) {
  return <CompanionSession key={props.ownerKey ?? "device"} {...props} />;
}

function CompanionSession({ accessToken, en, panelActive = true }: Props) {
  const platform = detectDevicePlatform(typeof navigator === "undefined" ? "" : navigator.userAgent);
  const [name, setName] = useState(platform === "browser" ? "" : platform === "macos" ? "Mac" : platform === "android" ? "Android" : platform === "linux" ? "Linux PC" : "Windows PC");
  const [pair, setPair] = useState<DevicePair | null>(null);
  const [paired, setPaired] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [task, setTask] = useState<BrowserTask | null>(null);
  const [receiver, setReceiver] = useState<"browser" | "terminal" | "windows">("browser");
  const [enabled, setEnabled] = useState<string[]>([...BROWSER_DEVICE_TASKS]);
  const [terminalEnabled, setTerminalEnabled] = useState<string[]>(["disk_space"]);
  const [tokenExpiry, setTokenExpiry] = useState<number>();
  const [revealed, setRevealed] = useState(false);
  const [copyState, setCopyState] = useState<"copied" | "unavailable" | null>(null);
  const [chosen, setChosen] = useState<SharedTextFile[]>([]);
  const [checked, setChecked] = useState<number[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [verified, setVerified] = useState(0);
  const [mode, setMode] = useState<Mode>("ready");
  const [useDownload, setUseDownload] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [outcome, setOutcome] = useState<DeviceOutcome | null>(null);
  const [reported, setReported] = useState<DeviceOutcome | null>(null);
  const operation = useRef<AbortController | null>(null);
  const confirmationRef = useRef(0);

  useEffect(() => { if (!panelActive) { setRevealed(false); setCopyState(null); } }, [panelActive]);

  const secure = typeof location !== "undefined" && secureDeviceOrigin(location.origin);
  const tr = (english: string, russian: string) => en ? english : russian;
  const help: Record<Notice, string> = {
    pair: tr("Couldn't start pairing. Check your connection and account, then retry.", "Не удалось начать привязку. Проверьте сеть и аккаунт, затем попробуйте снова."),
    expired: tr("The pairing code expired. Start again for a new code.", "Код привязки истёк. Запросите новый код."),
    connection: tr("Can't verify the connection right now. Actions are paused while reconnecting.", "Не удаётся проверить связь. Действия приостановлены до переподключения."),
    revoked: tr("This receiving session is no longer authorized. Pair this device again to receive tasks.", "Сеанс приёма больше не авторизован. Чтобы получать задачи, привяжите устройство заново."),
    withdrawn: tr("This task is no longer available. No new action will start.", "Задача больше недоступна. Новое действие не начнётся."),
    save: tr("The browser didn't confirm a save. Check the file on this device before trying again.", "Браузер не подтвердил сохранение. Проверьте файл на устройстве."),
    "no-picker": tr("The file picker was blocked. Use the download button instead.", "Не удалось открыть окно сохранения. Воспользуйтесь скачиванием."),
    report: tr("Couldn't send the result. Retry sending the receipt without repeating the action.", "Не удалось отправить результат. Повторите отправку статуса без повторного действия."),
  };
  useEffect(() => () => { operation.current?.abort(); operation.current = null; }, []);
  const disconnect = (reason?: Notice) => {
    confirmationRef.current = 0;
    setVerified(0); setTask(null); setPair(null); setPaired(false); setTokenExpiry(undefined); setRevealed(false); setCopyState(null);
    setOutcome(null); setReported(null); setMode("ready"); setNotice(reason ?? null);
  };
  const begin = () => {
    if (operation.current) return null;
    const job = new AbortController();
    operation.current = job; setBusy(true);
    return job;
  };
  const finish = (job: AbortController) => {
    if (operation.current !== job) return;
    operation.current = null; setBusy(false);
  };
  const start = async () => {
    const label = name.trim();
    const capabilities = receiver === "windows" ? ["disk_space" as const]
      : receiver === "terminal" ? TERMINAL_DEVICE_TASKS.filter(k => terminalEnabled.includes(k))
      : BROWSER_DEVICE_TASKS.filter(k => enabled.includes(k));
    if (!secure || !accessToken || !DEVICE_NAME.test(label) || !capabilities.length || pair) return;
    const job = begin(); if (!job) return;
    setNotice(null); setReported(null);
    try {
      const session = readDevicePair(await deviceRequest({ payload: { action: "pair_start", name: label, platform: receiver === "windows" ? "windows" : receiver === "terminal" ? "linux" : platform, capabilities }, ownerToken: accessToken, signal: job.signal }));
      if (!job.signal.aborted) setPair(session);
    } catch { if (!job.signal.aborted) setNotice("pair"); }
    finally { finish(job); }
  };

  const pairCode = paired ? null : pair?.code;
  useEffect(() => {
    setQr(null); setQrFailed(false);
    if (!pairCode) return;
    let active = true;
    const destination = devicePairUrl(location.origin, pairCode);
    void import("qrcode").then(qr => qr.default.toDataURL(destination, {
      width: 240, margin: 4, errorCorrectionLevel: "M",
    })).then(data => { if (active) setQr(data); }).catch(() => { if (active) setQrFailed(true); });
    return () => { active = false; };
  }, [pairCode]);

  useEffect(() => {
    if (!pair || mode !== "ready" || busy || (paired && receiver !== "browser")) return;
    const { deviceToken, deviceId } = pair;
    let timer: ReturnType<typeof setTimeout>;
    let live = true;
    let request: AbortController | null = null;
    const clearVerification = () => { confirmationRef.current = 0; setVerified(0); };
    const poll = async () => {
      if (!live || request || operation.current || document.visibilityState !== "visible") return;
      const job = new AbortController();
      request = job;
      try {
        if (!paired) {
          if (Date.now() >= pair.expiresAt) { disconnect("expired"); return; }
          const result = await deviceRequest({ payload: { action: "pair_status" }, deviceToken, signal: job.signal });
          const status = readDevicePairStatus(result, deviceId);
          if (!job.signal.aborted && status === "paired") {
            setPaired(true); setNotice(null); setTokenExpiry(readDeviceTokenExpiry(result));
          }
          return;
        }
        const offered = readBrowserTask(await deviceRequest({ payload: { action: "task_next" }, deviceToken, signal: job.signal }));
        if (job.signal.aborted || operation.current) return;
        if (!offered || Date.now() >= offered.expiresAt || (task && !sameTask(task, offered))) {
          clearVerification();
          if (task) { setTask(null); setNotice("withdrawn"); }
          else setNotice(prev => prev === "connection" ? null : prev);
          return;
        }
        if (!task || offered.status === "queued") {
          await deviceRequest({ payload: { action: "task_progress", taskId: offered.id, status: "awaiting_confirmation" }, deviceToken, signal: job.signal });
          if (job.signal.aborted || operation.current) return;
        }
        if (!task) { setTask(offered); setReported(null); }
        confirmationRef.current = Date.now(); setVerified(confirmationRef.current);
        setNotice(prev => prev === "connection" || prev === "withdrawn" ? null : prev);
      } catch (e) {
        if (!job.signal.aborted && !operation.current) {
          clearVerification();
          if (revoked(e)) disconnect(!paired && Date.now() >= pair.expiresAt ? "expired" : "revoked");
          else if (withdrawn(e)) { setTask(null); setNotice("withdrawn"); }
          else setNotice("connection");
        }
      } finally {
        if (request === job) {
          request = null;
          if (live && document.visibilityState === "visible") timer = setTimeout(poll, POLL);
        }
      }
    };
    const visibility = () => {
      clearTimeout(timer);
      request?.abort(); request = null;
      clearVerification();
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", visibility);
    void poll();
    return () => {
      live = false; clearTimeout(timer); request?.abort();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [pair, paired, task, busy, mode, receiver]);

  useEffect(() => { setChosen([]); setChecked([]); setSkipped(0); }, [task?.id]);
  useEffect(() => {
    if (!paired || receiver === "browser" || !tokenExpiry) return;
    const timeout = setTimeout(() => disconnect("revoked"), Math.max(0, tokenExpiry - Date.now()));
    const hide = () => { if (document.hidden) setRevealed(false); };
    document.addEventListener("visibilitychange", hide);
    return () => { clearTimeout(timeout); document.removeEventListener("visibilitychange", hide); };
  }, [paired, receiver, tokenExpiry]);

  const report = async (target: BrowserTask, result: DeviceOutcome, job: AbortController, session: DevicePair) => {
    setMode("receipt"); setOutcome(result); setNotice(null);
    try {
      await deviceRequest({ payload: { action: "task_progress", taskId: target.id, ...result }, deviceToken: session.deviceToken, signal: job.signal });
      if (job.signal.aborted) return;
      confirmationRef.current = 0;
      setTask(null); setOutcome(null); setReported(result); setVerified(0); setMode("ready");
    } catch (e) {
      if (job.signal.aborted) return;
      if (revoked(e) || withdrawn(e)) {
        const why = revoked(e) ? "revoked" : "withdrawn";
        if (revoked(e)) disconnect(why);
        else { setTask(null); setOutcome(null); setMode("ready"); setNotice(why); }
        // A server rejection does not undo a successful local write or user-confirmed download.
        setReported(result);
      } else setNotice("report");
    }
  };

  const settle = async (result: DeviceOutcome) => {
    if (!panelActive || !task || !pair) return;
    const job = begin(); if (!job) return;
    try { await report(task, result, job, pair); } finally { finish(job); }
  };

  const save = async () => {
    if (!panelActive || !task || task.kind !== "save_text" || !pair || mode !== "ready" || document.visibilityState !== "visible") return;
    if (Date.now() - confirmationRef.current > FRESH || Date.now() >= task.expiresAt) { setNotice("connection"); setVerified(0); return; }
    const job = begin(); if (!job) return;
    setNotice(null);
    let freshnessError = false;
    const recheck = async () => {
      try {
        const current = readBrowserTask(await deviceRequest({ payload: { action: "task_next" }, deviceToken: pair.deviceToken, signal: job.signal }));
        if (!sameTask(task, current) || !current || current.status !== "awaiting_confirmation" || Date.now() >= current.expiresAt) throw new DeviceResponseError(409);
      } catch (e) { freshnessError = true; throw e; }
    };
    try {
      const picker = useDownload ? undefined : getDeviceSavePicker();
      if (!picker) {
        // A web download is less privileged than a writable device handle.
        // Still recheck authorization immediately before dispatching it.
        await recheck();
        job.signal.throwIfAborted();
        await downloadBrowserFile(task.filename, undefined, task.text);
        if (!job.signal.aborted) setMode("fallback");
        return;
      }
      const saved = await writeDeviceTask(task, picker, job.signal, recheck);
      if (job.signal.aborted) return;
      if (saved === "unavailable") { setUseDownload(true); setNotice("no-picker"); return; }
      await report(task, saved === "saved" ? { status: "saved", detail: "system_write" } : { status: "cancelled" }, job, pair);
    } catch (e) {
      if (job.signal.aborted) return;
      if (freshnessError) {
        confirmationRef.current = 0; setVerified(0);
        if (revoked(e)) disconnect("revoked");
        else if (withdrawn(e)) { setTask(null); setNotice("withdrawn"); }
        else setNotice("connection");
      } else await report(task, { status: "error" }, job, pair);
    } finally { finish(job); }
  };

  const ready = !!verified && Date.now() - verified <= FRESH && !!task && Date.now() < task.expiresAt && !busy;
  const fresh = () => panelActive && !!task && !!pair && !operation.current && mode === "ready" && document.visibilityState === "visible"
    && Date.now() - confirmationRef.current <= FRESH && Date.now() < task.expiresAt;
  const share = async () => {
    if (!task || task.kind !== "choose_text_files" || !pair || !fresh()) return;
    const files = chosen.filter((_, i) => checked.includes(i));
    if (!files.length) return;
    const job = begin(); if (!job) return;
    try {
      const current = readBrowserTask(await deviceRequest({payload: {action: "task_next"}, deviceToken: pair.deviceToken, signal: job.signal}));
      if (!current || !sameTask(task, current) || current.status !== "awaiting_confirmation" || Date.now() >= current.expiresAt) throw new DeviceResponseError(409);
      job.signal.throwIfAborted();
      await report(task, {status: "completed", detail: "user_shared", result: {files}}, job, pair);
    } catch (e) {
      if (job.signal.aborted) return;
      confirmationRef.current = 0; setVerified(0);
      if (revoked(e)) disconnect("revoked");
      else if (withdrawn(e)) {setTask(null); setNotice("withdrawn");}
      else setNotice("connection");
    } finally { finish(job); }
  };
  const openPublicLink = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!event.isTrusted || !task || task.kind !== "open_https_link" || !fresh()) return;
    const dest = publicHttpsDestination(task.url);
    if (!dest) return;
    // Keep creation inside the click; never navigate or fetch in the background.
    try {
      window.open(dest, "_blank", "noopener,noreferrer");
      void settle({status: "completed", detail: "browser_open_requested"});
    } catch { void settle({status: "error"}); }
  };
  const copySecret = async () => {
    if (!panelActive || !pair || !paired || receiver === "browser" || !revealed || (tokenExpiry && tokenExpiry <= Date.now())) return;
    try {
      await navigator.clipboard.writeText(pair.deviceToken);
      setCopyState("copied");
    } catch { setCopyState("unavailable"); }
  };

  const reportedText = (r: DeviceOutcome) => r.status === "saved" ? r.detail === "system_write"
    ? tr("Saved on this device.", "Файл сохранён на этом устройстве.")
    : tr("You confirmed the downloaded file is on this device.", "Вы подтвердили, что скачанный файл на устройстве.")
    : r.status === "cancelled" ? tr("Task cancelled.", "Задача отменена.")
    : r.status === "completed" ? r.detail === "user_shared"
      ? tr("Selected file names and sizes sent to your IGseek account.", "Имена и размеры выбранных файлов отправлены в ваш аккаунт IGseek.")
      : tr("New tab requested. Page loading was not verified.", "Запрошено открытие новой вкладки. Загрузка страницы не проверялась.")
    : tr("The device action could not be completed.", "Не удалось выполнить действие на устройстве.");
  return <section aria-label={tr("Device companion", "Приём задач на устройстве")} className="ig-device-receiver min-w-0 space-y-3">
    <h3 className="font-semibold">{tr("Receive tasks on this device", "Приём задач на этом устройстве")}</h3>
    <p className="text-sm text-muted-foreground">{tr(
      "Keep IGseek in the foreground on your phone. You can switch between Send and Receive in this dialog without stopping the browser receiver. Closing the dialog stops it.",
      "На телефоне держите IGseek открытым на экране. Можно переключаться между отправкой и приёмом в этом окне, не прерывая приём. Если закрыть окно, приём в браузере остановится.",
    )}</p>
    {!secure && <p role="alert">{tr("Open IGseek over HTTPS to pair this device.", "Откройте IGseek по HTTPS, чтобы привязать устройство.")}</p>}
    {secure && !pair && <label className="block text-sm">{tr("Receiving mode", "Режим приёма")}
      <select className="block w-full rounded-lg border border-border bg-background px-2 py-2" data-testid="device-terminal-mode"
        disabled={busy} value={receiver} onChange={event => {
          const selected = event.currentTarget.value;
          const value = selected === "windows" || selected === "terminal" ? selected : "browser";
          if (value === "windows") setName("Windows PC");
          else if (value === "terminal") setName("Linux terminal");
          else if (name === "Linux terminal" || name === "Windows PC") setName("Browser");
          setReceiver(value);
        }}>
        <option value="browser">{tr("This browser", "Этот браузер")}</option>
        <option value="terminal">{tr("Linux terminal (read-only checks)", "Терминал Linux (проверки без изменений)")}</option>
        <option value="windows">{tr("Windows app (free space only)", "Приложение Windows (только свободное место)")}</option>
      </select>
    </label>}
    {secure && !pair && receiver === "browser" && <fieldset className="space-y-1 rounded-lg border p-2" disabled={busy}>
      <legend className="px-1 text-sm">{tr("Allow these tasks to appear in this session", "Какие задачи показывать в этом сеансе")}</legend>
      {BROWSER_DEVICE_TASKS.map(k => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled.includes(k)}
        onChange={e => {const mark = e.target.checked; setEnabled(list => mark ? [...list, k] : list.filter(x => x !== k));}} />
        {k === "save_text" ? tr("Save text", "Сохранить текст") : k === "choose_text_files" ? tr("Select text file names", "Выбрать имена текстовых файлов") : tr("Open a public HTTPS link", "Открыть публичную HTTPS-ссылку")}</label>)}
      <p className="text-xs text-muted-foreground">{tr("No task runs without your local approval.", "Без подтверждения на устройстве задачи не выполняются.")}</p>
    </fieldset>}
    {secure && !pair && receiver === "terminal" && <fieldset className="space-y-1 rounded-lg border p-2" disabled={busy}>
      <legend className="px-1 text-sm">{tr("Allow these Linux terminal checks", "Разрешённые проверки в терминале Linux")}</legend>
      {TERMINAL_DEVICE_TASKS.map(k => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={terminalEnabled.includes(k)}
        onChange={e => {const mark = e.target.checked; setTerminalEnabled(list => mark ? [...list, k] : list.filter(x => x !== k));}} />
        {k === "disk_space" ? tr("Free space on the PC (no project required)", "Свободное место на ПК (без папки проекта)") : tr("Git status (requires project folder)", "Статус Git (нужна папка проекта)")}</label>)}
      <p className="text-xs text-muted-foreground">{tr("Only these checks can be requested. The local terminal controls execution and result sharing.", "Можно запрашивать только эти проверки. Запуск и передачу результатов контролирует локальный терминал.")}</p>
    </fieldset>}
    {secure && !pair && receiver === "windows" && <p data-testid="device-windows-scope" className="rounded-lg border p-2 text-sm">{tr(
      "The Windows companion checks available space on the Windows system drive only. It cannot run commands, open apps or read your files. Approve both the check and result sharing on the PC.",
      "Приложение Windows проверяет только свободное место на системном диске. Оно не запускает команды, не открывает приложения и не читает файлы. Подтвердите проверку и отправку результата на самом ПК.",
    )}</p>}
    {secure && !pair && <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void start(); }}>
      <label className="grid flex-1 gap-1 text-sm">{tr("Device name", "Имя устройства")}
        <input data-testid="device-name" value={name} onChange={event => setName(event.currentTarget.value)} maxLength={64}
          className="min-w-0 rounded-lg border border-border bg-background px-2 py-2" />
      </label>
      <button type="submit" className={button} data-testid="device-pair-start" disabled={busy || !accessToken || !DEVICE_NAME.test(name.trim()) || (receiver === "browser" ? !enabled.length : receiver === "terminal" && !terminalEnabled.length)}>
        {tr("Start pairing", "Начать привязку")}
      </button>
      {name.trim() && !DEVICE_NAME.test(name.trim()) && <p className="w-full text-xs text-muted-foreground">{tr(
        "Use letters, numbers, spaces, and any of these: ( ) . _ -",
        "Используйте буквы, цифры, пробелы и следующие символы: ( ) . _ -",
      )}</p>}
    </form>}
    {pair && !paired && <div className="space-y-2">
      <p className="text-sm">{tr("On the sender, scan this QR or enter the code in Devices. On the same device, switch to Send in this dialog and enter the code without closing it. The code is temporary.",
        "На устройстве отправителя отсканируйте QR или введите код в разделе «Устройства». Если устройство одно, переключитесь на отправку в этом окне и введите код, не закрывая окно. Код временный.")}</p>
      <output data-testid="device-pair-code" className="block select-all font-mono text-lg tracking-[0.3em]">{pair.code}</output>
      {qr && <img data-testid="device-pair-qr" width={240} height={240} className="max-w-full" alt={tr("Pairing QR code", "QR-код привязки")} src={qr} />}
      {qrFailed && <p className="text-xs">{tr("QR unavailable. Use the pairing code above.", "QR недоступен. Используйте код выше.")}</p>}
      <button type="button" className={button} onClick={() => disconnect()}>{tr("Start over", "Начать заново")}</button>
    </div>}
    {paired && pair && receiver !== "browser" && <div className="space-y-2 rounded-lg border p-3">
      <h4 data-testid="device-terminal-ready" className="font-medium">{receiver === "windows"
        ? tr("Windows companion paired", "Приложение Windows привязано")
        : tr("Linux terminal paired", "Терминал Linux привязан")}</h4>
      {receiver === "windows" ? <>
        <p className="text-sm">{tr("On the Windows PC, open PowerShell in the folder containing the IGseek companion. Start it with the address below. Enter the secret only at its hidden prompt.", "На ПК с Windows откройте PowerShell в папке с приложением IGseek и запустите его с адресом ниже. Вводите секрет только после скрытого запроса приложения.")}</p>
        <pre data-testid="device-windows-invocation" className="whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">{".\\IGseek-Connector-Windows-x64.exe --origin " + location.origin}</pre>
      </> : <>
      <p className="text-sm">{tr("Launch the IGseek terminal receiver from its checkout. It asks for the device secret without echoing it. Only the checks you enabled can run, never from this browser.", "Запустите приёмник из рабочей копии IGseek. Он запросит секрет устройства без отображения при вводе. Можно запускать только разрешённые вами проверки, и не из браузера.")}</p>
      <pre className="whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">{`python3 scripts/igseek-terminal.py --origin ${location.origin}`}</pre>
      {terminalEnabled.includes("git_status") && <p className="text-sm">{tr("Add", "Добавьте")} <code>--project /path/to/your/project</code>{tr(" for Git status only. The free-space check works without a project.", " только для проверки статуса Git. Свободное место проверяется без папки проекта.")}</p>}
      </>}
      <p className="text-sm">{tr("Anyone with this bearer secret can act as this device until it expires (12 hours after pairing) or you disconnect it in Devices. Keep it private: paste it only into the local receiver prompt, never into chat, a URL or command. Copying can leave it on your clipboard.", "Любой, у кого есть этот секрет, может действовать от имени устройства до истечения срока (12 часов после привязки) или отзыва в разделе «Устройства». Вставляйте его только в запрос локального приёмника, не в чат, URL или команду. При копировании секрет может остаться в буфере обмена.")}</p>
      {tokenExpiry && <p className="text-xs">{tr("Expires", "Действует до")}: {new Date(tokenExpiry).toLocaleString(en ? "en-US" : "ru-RU")}</p>}
      <button type="button" className={button} data-testid="device-terminal-reveal" disabled={!!tokenExpiry && Date.now() >= tokenExpiry}
        onClick={() => {setRevealed(!revealed); setCopyState(null);}}>{revealed ? tr("Hide secret", "Скрыть секрет") : tr("Reveal device secret", "Показать секрет устройства")}</button>
      {panelActive && revealed && <div className="flex flex-wrap gap-2">
        <input data-testid="device-terminal-secret" aria-label={tr("Device bearer secret", "Секрет устройства")} readOnly value={pair.deviceToken} autoComplete="off" spellCheck={false} className="w-full rounded border bg-background p-2 font-mono text-xs" />
        <button type="button" className={button} data-testid="device-terminal-copy" onClick={() => void copySecret()}>{tr("Copy secret", "Копировать секрет")}</button>
        {copyState && <p role="status" className="text-sm">{copyState === "copied" ? tr("Copied to clipboard.", "Скопировано в буфер обмена.") : tr("Copy manually from the field.", "Скопируйте вручную из поля.")}</p>}
      </div>}
      <button type="button" className={button} onClick={() => disconnect()}>{tr("Finish handoff and hide secret", "Завершить передачу и убрать секрет")}</button>
    </div>}
    {paired && receiver === "browser" && !task && <div className="space-y-2"><p role="status" data-testid="device-ready" className="text-sm">{tr("Paired. Waiting for a task…", "Устройство привязано. Ожидание задачи…")}</p>
      <button type="button" className={button} onClick={() => disconnect()}>{tr("Stop receiving in this tab", "Остановить приём в этой вкладке")}</button>
    </div>}
    {task && <div className="min-w-0 space-y-3 rounded-lg border border-border p-3">
      {task.kind === "save_text" && <>
      <h4 className="break-all font-medium">{task.filename}</h4>
      <pre tabIndex={0} data-testid="device-task-preview" aria-label={tr("Text to save", "Текст для сохранения")}
        className="max-h-[34dvh] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-2 text-sm">{task.text}</pre>
      {mode === "ready" && <div className="flex flex-wrap gap-2">
        <button type="button" className={button} data-testid="device-task-save" disabled={busy || !verified || Date.now() - verified > FRESH} onClick={() => void save()}>
          {useDownload ? tr("Download file", "Скачать файл") : tr("Save file", "Сохранить файл")}
        </button>
      </div>}
      {mode === "fallback" && <div className="space-y-2">
        <p role="status" className="text-sm">{tr(
          "Download requested. Check Downloads or Files. Confirm only if the file is there.",
          "Запрос на скачивание отправлен. Проверьте папку «Загрузки» или приложение «Файлы». Подтвердите, только если файл появился.",
        )}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} data-testid="device-task-user-confirm" disabled={busy} onClick={() => void settle({ status: "saved", detail: "user_confirmed" })}>{tr("I found the file", "Файл появился")}</button>
          <button type="button" className={button} data-testid="device-task-user-cancel" disabled={busy} onClick={() => void settle({ status: "error" })}>{tr("No file appeared", "Файл не появился")}</button>
        </div>
      </div>}
      </>}
      {task.kind === "choose_text_files" && mode === "ready" && <>
        <h4 className="font-medium">{tr("Share selected file names and sizes", "Поделиться именами и размерами выбранных файлов")}</h4>
        <p className="text-sm">{tr("Select up to 20 text files (50 MiB each). Review the list and check only names you want to send to your IGseek account. The browser does not read or send file contents or paths.", "Выберите до 20 текстовых файлов (до 50 МиБ каждый). Проверьте список и отметьте только имена, которые можно отправить в аккаунт IGseek. Браузер не читает и не передаёт содержимое или пути.")}</p>
        <label className="block text-sm">{tr("Choose .txt or .md files", "Выберите файлы .txt или .md")}
          <input type="file" multiple accept=".txt,.md" className="block max-w-full" data-testid="device-task-choose-files" disabled={!ready}
            onChange={e => {
              const input = e.currentTarget;
              const files = input.files;
              if (files && fresh()) {
                const list = selectedTextFileMetadata(files);
                setChosen(list); setChecked([]); setSkipped(files.length - list.length);
              }
              input.value = "";
            }}/>
        </label>
        {skipped > 0 && <p role="status" className="text-sm">{tr("Skipped unsupported files or files beyond the limits.", "Файлы неподдерживаемого типа или сверх лимита пропущены.")}</p>}
        <ul className="space-y-1" data-testid="device-task-chosen-files">
          {chosen.slice(0, MAX_SHARED_FILES).map((f, index) => <li key={index}><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checked.includes(index)} disabled={busy}
            onChange={e => {const mark = e.target.checked; setChecked(old => mark ? [...old, index] : old.filter(v => v !== index));}} />
            <span className="break-all">{f.name} ({f.size.toLocaleString(en ? "en-US" : "ru-RU")} {tr("bytes", "байт")})</span></label></li>)}
        </ul>
        <button type="button" className={button} data-testid="device-task-share-files" disabled={!ready || !checked.length} onClick={() => void share()}>{tr("Share checked names and sizes", "Отправить отмеченные имена и размеры")}</button>
      </>}
      {task.kind === "open_https_link" && mode === "ready" && <>
        <h4 className="font-medium">{tr("Open an HTTPS page in a new tab", "Открыть HTTPS-страницу в новой вкладке")}</h4>
        <p className="break-all font-mono text-sm" data-testid="device-task-link-destination">{task.url}</p>
        <p className="text-sm">{tr("This local browser, not IGseek, will request the shown address in a new tab without the referring page address. Loading is not verified.", "Этот браузер, а не IGseek, запросит указанный адрес в новой вкладке. Адрес исходной страницы не передаётся, загрузка страницы не проверяется.")}</p>
        <button type="button" className={button} data-testid="device-task-open-link" disabled={!ready} onClick={openPublicLink}>{tr("Open new tab", "Открыть новую вкладку")}</button>
      </>}
      {mode === "ready" && <button type="button" className={button} data-testid="device-task-decline" disabled={busy} onClick={() => void settle({ status: "cancelled" })}>
        {tr("Decline", "Отклонить")}
      </button>}
      {mode === "receipt" && outcome && <div className="space-y-2">
        <p role="status" className="text-sm">{reportedText(outcome)}</p>
        <button type="button" className={button} data-testid="device-task-retry-receipt" disabled={busy} onClick={() => void settle(outcome)}>{tr("Retry receipt only", "Повторить отправку статуса")}</button>
      </div>}
    </div>}
    {reported && <p data-testid="device-last-result" role="status" className="text-sm">{reportedText(reported)}</p>}
    {notice && <p role="alert" className="text-sm text-destructive">{help[notice]}</p>}
  </section>;
}
