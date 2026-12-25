import { useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n";
import { readReplySpeechRate, replySpeechRates, setReplySpeechRate, subscribeReplySpeechRate } from "@/lib/reply-speech-rate";

/** A device preference for the next reply playback, not a control for Wave or recording. */
export function ReplySpeechRate({ lang }: { lang: string }) {
  const t = useT();
  const rate = useSyncExternalStore(subscribeReplySpeechRate, readReplySpeechRate, () => 1);
  const label = t("Read-aloud speed (applies on next play)");
  return <select data-no-longpress="" aria-label={label} title={label} value={rate}
    onChange={e => setReplySpeechRate(Number(e.target.value))}
    className="min-h-11 min-w-11 cursor-pointer rounded-lg bg-transparent px-1 text-xs tabular-nums text-inherit focus-visible:outline-2 focus-visible:outline-current">
    {replySpeechRates.map(n => <option key={n} value={n}>{n.toLocaleString(lang)}×</option>)}
  </select>;
}
