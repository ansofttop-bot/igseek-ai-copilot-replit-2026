import { useEffect, useRef, useState } from "react";
import { downloadBrowserFile } from "@/lib/download-browser-file";
import {
  detectDevicePlatform, devicePairUrl, deviceRequest, DeviceResponseError, getDeviceSavePicker,
  readDevicePair, readDevicePairStatus, readDeviceTask, secureDeviceOrigin, writeDeviceTask,
  type DeviceOutcome, type DevicePair, type DeviceTask,
} from "@/lib/device-companion";

type Props = { accessToken: string; en: boolean; ownerKey?: string };
type Mode = "ready" | "fallback" | "receipt";
type Notice = "pair" | "expired" | "connection" | "revoked" | "withdrawn" | "save" | "report" | "no-picker";
const POLL = 2_500;
const FRESH = POLL * 3;
const DEVICE_NAME = /^[\p{L}\p{M}\p{N} ()_.-]{1,64}$/u;
const button = "inline-flex min-h-10 items-center justify-center rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted focus-visible:ring-2 disabled:opacity-50";
const sameTask = (a: DeviceTask, b: DeviceTask | null) => b && a.id === b.id && a.filename === b.filename && a.text === b.text && a.expiresAt === b.expiresAt;
const revoked = (e: unknown) => e instanceof DeviceResponseError && (e.status === 401 || e.status === 403);
const withdrawn = (e: unknown) => e instanceof DeviceResponseError && (e.status === 404 || e.status === 409);

export function DeviceCompanion(props: Props) {
  return <CompanionSession key={props.ownerKey ?? "device"} {...props} />;
}

function CompanionSession({ accessToken, en }: Props) {
  const platform = detectDevicePlatform(typeof navigator === "undefined" ? "" : navigator.userAgent);
  const [name, setName] = useState(platform === "browser" ? "" : platform === "macos" ? "Mac" : platform === "android" ? "Android" : platform === "linux" ? "Linux PC" : "Windows PC");
  const [pair, setPair] = useState<DevicePair | null>(null);
  const [paired, setPaired] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [task, setTask] = useState<DeviceTask | null>(null);
  const [verified, setVerified] = useState(0);
  const [mode, setMode] = useState<Mode>("ready");
  const [useDownload, setUseDownload] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [outcome, setOutcome] = useState<DeviceOutcome | null>(null);
  const [reported, setReported] = useState<DeviceOutcome | null>(null);
  const operation = useRef<AbortController | null>(null);
  const confirmationRef = useRef(0);

  const secure = typeof location !== "undefined" && secureDeviceOrigin(location.origin);
  const tr = (english: string, russian: string) => en ? english : russian;
  const help: Record<Notice, string> = {
    pair: tr("Couldn't start pairing. Check your connection and account, then retry.", "Не удалось начать привязку. Проверьте сеть и аккаунт, затем попробуйте снова."),
    expired: tr("The pairing code expired. Start again for a new code.", "Код привязки истёк. Запросите новый код."),
    connection: tr("Can't verify the connection right now. Saving is paused while reconnecting.", "Не удаётся проверить связь. Сохранение приостановлено до переподключения."),
    revoked: tr("This receiving session is no longer authorized. Pair this device again to receive tasks.", "Сеанс приёма больше не авторизован. Чтобы получать задачи, привяжите устройство заново."),
    withdrawn: tr("This task is no longer available. No further write will start.", "Задача больше не доступна. Новая запись не начнётся."),
    save: tr("The browser didn't confirm a save. Check the file on this device before trying again.", "Браузер не подтвердил сохранение. Проверьте файл на устройстве."),
    "no-picker": tr("The file picker was blocked. Use the download button instead.", "Не удалось открыть окно сохранения. Воспользуйтесь скачиванием."),
    report: tr("Couldn't send the result. Retry sending the receipt without saving the file again.", "Не удалось отправить результат. Повторите отправку статуса без повторного сохранения файла."),
  };
  useEffect(() => () => { operation.current?.abort(); operation.current = null; }, []);
  const disconnect = (reason?: Notice) => {
    confirmationRef.current = 0;
    setVerified(0); setTask(null); setPair(null); setPaired(false);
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
    if (!secure || !accessToken || !DEVICE_NAME.test(label) || pair) return;
    const job = begin(); if (!job) return;
    setNotice(null); setReported(null);
    try {
      const session = readDevicePair(await deviceRequest({ payload: { action: "pair_start", name: label, platform }, ownerToken: accessToken, signal: job.signal }));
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
    if (!pair || mode !== "ready" || busy) return;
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
          const status = readDevicePairStatus(await deviceRequest({ payload: { action: "pair_status" }, deviceToken, signal: job.signal }), deviceId);
          if (!job.signal.aborted && status === "paired") { setPaired(true); setNotice(null); }
          return;
        }
        const offered = readDeviceTask(await deviceRequest({ payload: { action: "task_next" }, deviceToken, signal: job.signal }));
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
  }, [pair, paired, task, busy, mode]);

  const report = async (target: DeviceTask, result: DeviceOutcome, job: AbortController, session: DevicePair) => {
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
    if (!task || !pair) return;
    const job = begin(); if (!job) return;
    try { await report(task, result, job, pair); } finally { finish(job); }
  };

  const save = async () => {
    if (!task || !pair || mode !== "ready" || document.visibilityState !== "visible") return;
    if (Date.now() - confirmationRef.current > FRESH || Date.now() >= task.expiresAt) { setNotice("connection"); setVerified(0); return; }
    const job = begin(); if (!job) return;
    setNotice(null);
    let freshnessError = false;
    const recheck = async () => {
      try {
        const current = readDeviceTask(await deviceRequest({ payload: { action: "task_next" }, deviceToken: pair.deviceToken, signal: job.signal }));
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

  const reportedText = (r: DeviceOutcome) => r.status === "saved" ? r.detail === "system_write"
    ? tr("Saved on this device.", "Файл сохранён на этом устройстве.")
    : tr("You confirmed the downloaded file is on this device.", "Вы подтвердили, что скачанный файл на устройстве.")
    : r.status === "cancelled" ? tr("Task cancelled.", "Задача отменена.") : help.save;
  return <section aria-label={tr("Device companion", "Приём задач на устройстве")} className="min-w-0 space-y-3">
    <h3 className="font-semibold">{tr("Receive tasks on this device", "Приём задач на этом устройстве")}</h3>
    <p className="text-sm text-muted-foreground">{tr(
      "Keep this panel open and the tab visible to receive tasks. Closing it or reloading this page ends this local receiving session. Every file requires your approval.",
      "Оставьте панель открытой, а вкладку видимой, чтобы получать задачи. Закрытие панели или обновление страницы завершит этот сеанс приёма. Каждый файл нужно подтвердить.",
    )}</p>
    {!secure && <p role="alert">{tr("Open IGseek over HTTPS to pair this device.", "Откройте IGseek по HTTPS, чтобы привязать устройство.")}</p>}
    {secure && !pair && <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void start(); }}>
      <label className="grid flex-1 gap-1 text-sm">{tr("Device name", "Имя устройства")}
        <input data-testid="device-name" value={name} onChange={event => setName(event.currentTarget.value)} maxLength={64}
          className="min-w-0 rounded-lg border border-border bg-background px-2 py-2" />
      </label>
      <button type="submit" className={button} data-testid="device-pair-start" disabled={busy || !accessToken || !DEVICE_NAME.test(name.trim())}>
        {tr("Start pairing", "Начать привязку")}
      </button>
      {name.trim() && !DEVICE_NAME.test(name.trim()) && <p className="w-full text-xs text-muted-foreground">{tr(
        "Use letters, numbers, spaces, and any of these: ( ) . _ -",
        "Используйте буквы, цифры, пробелы и следующие символы: ( ) . _ -",
      )}</p>}
    </form>}
    {pair && !paired && <div className="space-y-2">
      <p className="text-sm">{tr("On the device sending tasks, scan this QR with its camera app or enter the code in Devices. The code is temporary.",
        "На устройстве, с которого отправляете задачи, отсканируйте QR штатной камерой или введите код в разделе «Устройства». Код временный.")}</p>
      <output data-testid="device-pair-code" className="block select-all font-mono text-lg tracking-[0.3em]">{pair.code}</output>
      {qr && <img data-testid="device-pair-qr" width={240} height={240} className="max-w-full" alt={tr("Pairing QR code", "QR-код привязки")} src={qr} />}
      {qrFailed && <p className="text-xs">{tr("QR unavailable. Use the pairing code above.", "QR недоступен. Используйте код выше.")}</p>}
      <button type="button" className={button} onClick={() => disconnect()}>{tr("Start over", "Начать заново")}</button>
    </div>}
    {paired && !task && <div className="space-y-2"><p role="status" data-testid="device-ready" className="text-sm">{tr("Paired. Waiting for a text file task…", "Устройство привязано. Ожидание текстовой задачи…")}</p>
      <button type="button" className={button} onClick={() => disconnect()}>{tr("Stop receiving in this tab", "Остановить приём в этой вкладке")}</button>
    </div>}
    {task && <div className="min-w-0 space-y-3 rounded-lg border border-border p-3">
      <h4 className="break-all font-medium">{task.filename}</h4>
      <pre tabIndex={0} data-testid="device-task-preview" aria-label={tr("Text to save", "Текст для сохранения")}
        className="max-h-[34dvh] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-2 text-sm">{task.text}</pre>
      {mode === "ready" && <div className="flex flex-wrap gap-2">
        <button type="button" className={button} data-testid="device-task-save" disabled={busy || !verified || Date.now() - verified > FRESH} onClick={() => void save()}>
          {useDownload ? tr("Download file", "Скачать файл") : tr("Save file", "Сохранить файл")}
        </button>
        <button type="button" className={button} data-testid="device-task-decline" disabled={busy} onClick={() => void settle({ status: "cancelled" })}>
          {tr("Decline", "Отклонить")}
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
      {mode === "receipt" && outcome && <div className="space-y-2">
        <p role="status" className="text-sm">{reportedText(outcome)}</p>
        <button type="button" className={button} data-testid="device-task-retry-receipt" disabled={busy} onClick={() => void settle(outcome)}>{tr("Retry receipt only", "Повторить отправку статуса")}</button>
      </div>}
    </div>}
    {reported && <p data-testid="device-last-result" role="status" className="text-sm">{reportedText(reported)}</p>}
    {notice && <p role="alert" className="text-sm text-destructive">{help[notice]}</p>}
  </section>;
}
