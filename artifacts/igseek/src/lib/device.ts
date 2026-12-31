// Provided only to the IGseek origin by the Android host. Each request owns its
// listener so a late speech result cannot finish another turn or permission prompt.
type Reply = { id: string; status: string; text?: string };
type DevicePort = Pick<MessagePort, "postMessage" | "addEventListener" | "removeEventListener">;
type Action = "permission" | "requestPermission" | "notify" | "pauseNotifications"
  | "listen" | "stopListening" | "speak" | "stopSpeaking" | "phoneResolve" | "phoneStart" | "phoneStep" | "phoneStop";

function port(): DevicePort | undefined {
  return typeof window === "undefined" ? undefined : (window as Window & { IGseekDevice?: DevicePort }).IGseekDevice;
}

export function hasDeviceBridge() {
  return typeof port()?.postMessage === "function";
}

let sequence = 0;
export function deviceRequest(
  action: Action,
  data: Record<string, unknown> = {},
  onPartial?: (text: string) => void,
  signal?: AbortSignal,
) {
  const bridge = port();
  const id = `${Date.now()}-${++sequence}`;
  const result = new Promise<Reply>((resolve) => {
    if (!bridge) return resolve({ id, status: "unsupported" });
    const finish = (reply: Reply) => {
      clearTimeout(timer);
      bridge.removeEventListener("message", receive);
      signal?.removeEventListener("abort", cancel);
      resolve(reply);
    };
    const receive = (event: MessageEvent) => {
      let reply: Reply;
      try { reply = JSON.parse(event.data); } catch { return; }
      if (reply?.id !== id) return;
      if (reply.status === "partial") onPartial?.(reply.text ?? "");
      else finish(reply);
    };
    const cancel = () => finish({id,status:"cancelled"});
    const timer = setTimeout(() => {
      finish({ id, status: "timeout" });
      if (action === "listen") deviceRequest("stopListening", { target: id, abort: true });
      if (action === "speak") deviceRequest("stopSpeaking", { target: id });
    }, action === "phoneStart" ? 605_000 : action === "speak" || action === "listen" || action === "requestPermission" ? 120_000 : 5000);
    try {
      if (signal?.aborted) return cancel();
      signal?.addEventListener("abort", cancel, {once:true});
      bridge.addEventListener("message", receive);
      bridge.postMessage(JSON.stringify({ ...data, action, id }));
    } catch { finish({ id, status: "error" }); }
  });
  return { id, result };
}
