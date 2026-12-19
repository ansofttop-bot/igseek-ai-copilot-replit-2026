export type Lookup = { repo?: string; section: "repos" | "issues" | "pulls" | "commits" | "contents"; path?: string };
export function githubLookup(text: string): Lookup | null {
  const match = text.match(/(?:^|\s|github\.com\/)([\w-]+\/[\w.-]+)(?=$|[\s/?#,])/i);
  if (!/(?:github|гитхаб)/i.test(text) && !(match && /репозитор|коммит|issues?|pull requests?|\bpr\b/i.test(text))) return null;
  if (/(?:создай|удали|отправь|слей|прими|закрой|измени|\b(?:merge|create|push|delete|close|edit)\b)/i.test(text)) return null;
  const repo = match?.[1]?.replace(/\.git$/i, "").replace(/\.$/, "");
  if (!repo) return /^(?:@?github|гитхаб)$/i.test(text) || /(?:мои|список|покажи|list|my|show).*(?:репозитор|repos)/i.test(text) ? {section:"repos"} : null;
  if (!/^[\w-]+\/[\w-][\w.-]*$/.test(repo)) return null;
  const file = text.match(/(?:файл|file)\s+([\w./-]+)/i)?.[1];
  if (file && file.split("/").some(part => !part || part === "." || part === "..")) return null;
  const section = file ? "contents" : /pull[ -]?requests?|\bpr\b|пулл|\/pulls/i.test(text) ? "pulls"
    : /issue|задач|ишью/i.test(text) ? "issues" : /commit|коммит/i.test(text) ? "commits" : "contents";
  return { repo, section, path:file };
}

export async function readGitHub(request: Lookup, token: string, signal: AbortSignal) {
  const { repo, section, path } = request;
  const endpoint = section === "repos" ? "user/repos?sort=updated&per_page=15"
    : "repos/" + repo + "/" + section + (section === "contents" ? "/" + (path || "") : "?per_page=15");
  const response = await fetch("https://api.github.com/" + endpoint, {
    headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" },
    redirect: "error", cache: "no-store", signal,
  });
  if (!response.ok) throw new Error("GitHub HTTP " + response.status);
  const data = await response.json();
  if (path && data.type === "file") {
    if (data.encoding !== "base64" || data.size > 100000) throw new Error("GitHub: file > 100 KB");
    const bytes = Uint8Array.from(atob(data.content), ch => ch.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }
  if (!Array.isArray(data)) throw new Error("GitHub: invalid response");
  return data.filter(item => section !== "issues" || !item.pull_request).slice(0, 40).map(item =>
    item.full_name || item.name || (item.sha ? item.sha.slice(0,7) + " " + item.commit.message.split("\n")[0]
      : "#" + item.number + " " + item.title)).join("\n");
}
