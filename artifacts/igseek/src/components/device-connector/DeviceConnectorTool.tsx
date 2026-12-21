import { useEffect, useRef, useState } from 'react';
import { onIdTokenChanged } from 'firebase/auth';
import { MonitorSmartphone } from 'lucide-react';
import { auth } from '@/lib/firebase';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { DeviceController } from './DeviceController';

type Props = { uid: string | null; isGuest: boolean; en: boolean; answer: string; initialCode: string; clearCode: () => void; onRequireAuth: () => void };

function AuthenticatedPanel({ uid, isGuest, en, answer, initialCode, clearCode, onRequireAuth }: Props) {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(!isGuest && !!uid);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let n = 0;
    setLoading(!isGuest && !!uid); setFailed(false);
    const stop = onIdTokenChanged(auth, async user => {
      const current = ++n;
      if (!user || isGuest || user.uid !== uid) {
        setToken(null); setLoading(false); return;
      }
      try {
        const value = await user.getIdToken();
        if (n === current && auth.currentUser?.uid === uid) { setToken(value); setFailed(false); setLoading(false); }
      } catch {
        if (n === current) { setToken(null); setFailed(true); setLoading(false); }
      }
    });
    return () => { ++n; stop(); };
  }, [uid, isGuest, attempt]);
  if (loading) return <p role="status">{en ? 'Checking your IGseek session…' : 'Проверяем вход в IGseek…'}</p>;
  if (failed) return <div role="alert">{en ? 'Could not verify sign-in.' : 'Не удалось проверить вход.'} <button type="button" className="underline" onClick={() => setAttempt(x => x + 1)}>{en ? 'Retry' : 'Повторить'}</button></div>;
  return <DeviceController key={uid || 'guest'} ownerKey={uid || undefined} en={en} answer={answer}
    initialCode={initialCode} onCodeUsed={clearCode} accessToken={token} onSignIn={onRequireAuth}/>;
}

export function DeviceConnectorTool(props: Props) {
  const { en, initialCode, clearCode } = props;
  const [open, setOpen] = useState(!!initialCode);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (initialCode) setOpen(true); }, [initialCode]);
  return <Dialog open={open} onOpenChange={v => { setOpen(v); if (!v) clearCode(); }}>
    <DialogTrigger asChild><button type="button" data-testid="connector-open" ref={trigger}
      title={en ? 'Devices' : 'Устройства'} aria-label={en ? 'Devices' : 'Устройства'}
      className="inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-2 text-xs font-medium hover:bg-muted">
      <MonitorSmartphone aria-hidden="true" size={16}/><span className="hidden sm:inline">{en ? 'Devices' : 'Устройства'}</span>
    </button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-xl overflow-y-auto overscroll-contain rounded-xl p-4 sm:p-6"
      onCloseAutoFocus={e => { if (trigger.current) { e.preventDefault(); trigger.current.focus(); } }}>
      <div className="space-y-2 pr-5"><DialogTitle>{en ? 'Device connector' : 'Коннектор устройств'}</DialogTitle>
        <DialogDescription>{en ? 'Send approved tasks to a paired receiver, including another tab on this device. Keep the receiving browser tab visible, or use a foreground desktop companion. No general access to files or apps.' : 'Отправляйте подтверждённые задачи привязанному приёмнику, в том числе в другую вкладку на этом устройстве. Для приёма в браузере держите вкладку видимой; приложение для ПК должно оставаться запущенным. Общего доступа к файлам и приложениям нет.'}</DialogDescription></div>
      {open && <AuthenticatedPanel key={props.isGuest ? 'guest' : props.uid || 'signed-out'} {...props} onRequireAuth={() => {setOpen(false); props.onRequireAuth();}}/>}
    </DialogContent>
  </Dialog>;
}
