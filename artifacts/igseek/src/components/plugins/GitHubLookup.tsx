import { useEffect, useState } from "react";
import { githubLookup, readGitHub } from "@/lib/github-read";
import { getGitHubConnection } from "@/lib/plugins-store";
import { AssistantWorkspaceCard } from "../assistant/AssistantWorkspaceCard";

// Keep private repository contents out of chat history, model requests and cloud backups.
export function GitHubLookup({ text, close, ru }: { text: string; close: () => void; ru: boolean }) {
  const [result, setResult] = useState("");
  const [connection, setConnection] = useState(getGitHubConnection);
  useEffect(() => {
    const refresh = () => setConnection(getGitHubConnection());
    window.addEventListener("igseek:plugins-changed", refresh);
    return () => window.removeEventListener("igseek:plugins-changed", refresh);
  }, []);
  useEffect(() => {
    const request = githubLookup(text);
    if (!request || !connection) return;
    const controller = new AbortController();
    setResult("…");
    const timer = setTimeout(() => controller.abort(), 15000);
    readGitHub(request, connection.token, controller.signal).then(value => {
      if (!controller.signal.aborted) setResult(value || (ru ? "Нет записей" : "No results"));
    }).catch(err => {
      if (!controller.signal.aborted) setResult(String(err.message) + (ru ? " · Проверьте путь и права токена" : " · Check path and token permissions"));
    }).finally(() => clearTimeout(timer));
    controller.signal.onabort = () => setResult(ru ? "Время ожидания истекло" : "Request timed out");
    return () => { controller.signal.onabort = null; controller.abort(); clearTimeout(timer); };
  }, [text, connection]);
  return <section className="ig-repo-inline mb-2 max-h-[35dvh] overflow-auto rounded-xl border border-border p-3 text-sm">
    <div className="flex items-center justify-between"><strong>GitHub · {githubLookup(text)?.repo || connection?.login}</strong>
      <button type="button" className="p-2" onClick={close}>{ru ? "Закрыть" : "Close"}</button></div>
    {connection ? <pre role="status" className="whitespace-pre-wrap break-all text-xs">{result}</pre>
      : <AssistantWorkspaceCard card={{id:"github",kind:"github",action:"list"}} isGuest={false} isEn={!ru} onRequireAuth={() => {}} />}
    <small>GitHub owner/repo commits · issues · PR · file README.md</small>
  </section>;
}
