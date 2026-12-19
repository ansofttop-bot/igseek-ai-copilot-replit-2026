import { z } from "zod";

const name = z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/);
const repo = z.string().regex(/^[a-zA-Z0-9-]{1,39}\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/);
const branch = z.string().min(1).max(200).regex(/^[\p{L}\d._/-]+$/u)
  .refine(v => !v.includes("..") && !v.endsWith(".") && v.split("/").every(p => p && !p.startsWith(".") && !p.endsWith(".lock")));
const filePath = z.string().min(1).max(500).refine(v =>
  !/[\u0000-\u001f\\\u202a-\u202e\u2066-\u2069]/.test(v) &&
  v.split("/").every(p => p && p !== "." && p !== ".." && !/^\.git$/i.test(p)));
const number = z.number().int().positive();
const title = z.string().trim().min(1).max(250);
const body = z.string().max(32000);
const state = z.enum(["open","closed"]);
const file = { repo, path: filePath, branch: branch.optional() };
const edit = { repo, number, title: title.optional(), body: body.optional(), state: state.optional() };

export const githubAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("answer"), text: z.string().trim().min(1).max(40000) }),
  z.object({ action: z.literal("list_repos"), page: number.optional() }),
  z.object({ action: z.literal("search"), query: title }),
  z.object({ action: z.literal("inspect_repo"), repo }),
  z.object({ action: z.enum(["branches","issues","pulls","commits","releases","runs"]), repo, branch: branch.optional(),
    state: z.enum(["open","closed","all"]).optional(), page: number.optional() }),
  z.object({ action: z.literal("contents"), repo, path: filePath.optional(), branch: branch.optional() }),
  z.object({ action: z.enum(["issue","pull","comments","pull_files"]), repo, number }),
  z.object({ action: z.literal("commit"), repo, sha: z.string().regex(/^[0-9a-f]{7,40}$/i) }),
  z.object({ action: z.literal("create_repo"), name, description: title.optional(), private: z.boolean().default(true) }),
  z.object({ action: z.literal("create_issue"), repo, title, body: body.optional() }),
  z.object({ action: z.enum(["update_issue","update_pull"]), ...edit }),
  z.object({ action: z.literal("comment"), repo, number, body: body.min(1) }),
  z.object({ action: z.literal("create_branch"), repo, branch, base: branch.optional() }),
  z.object({ action: z.literal("create_pull"), repo, title, body: body.optional(), head: branch, base: branch.optional() }),
  z.object({ action: z.literal("merge_pull"), repo, number, method: z.enum(["merge","squash","rebase"]).default("merge") }),
  z.object({ action: z.literal("put_file"), ...file, message: title, content: z.string().max(100000) }),
  z.object({ action: z.literal("delete_file"), ...file, message: title }),
  z.object({ action: z.literal("publish_engine"), repo, branch: branch.optional(), message: title }),
  z.object({ action: z.literal("import_file"), ...file }),
]);
export type GitHubAction = z.infer<typeof githubAction>;
type Step = Exclude<GitHubAction, {action:"answer"}>;
type Approval = (heading: string, preview: string, signal: AbortSignal) => Promise<boolean>;
type Options = {
  token: string;
  isCurrent: () => boolean;
  signal: AbortSignal;
  approve: Approval;
  engineFiles?: Record<string, string>;
  ru: boolean;
};

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const short = (value: string) => String(value || "").slice(0, 4000);
const sensitive = /(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.netrc|id_rsa|id_ed25519|credentials\.json|[^/]*\.(?:pem|p12|key))$/i;
const isSecret = (value: string) => /(?:github_pat_|gh[pousr]_)[a-zA-Z0-9_]{20,}|-----BEGIN [\w ]*PRIVATE KEY-----/.test(value);
export const redactGitHub = (text: string, token: string) => text.split(token).join("[redacted]")
  .replace(/(?:github_pat_|gh[pousr]_)[a-zA-Z0-9_]{20,}|-----BEGIN [\w ]*PRIVATE KEY-----[\s\S]*?-----END [\w ]*PRIVATE KEY-----/g,"[redacted]");

export function githubSession({ token, signal, approve, isCurrent, engineFiles, ru }: Options) {
  const versions = new Map<string,string>();
  const truncated = new Set<string>();
  const receipts: string[] = [];
  const imports = new Map<string,string>();
  const writes = new Set<string>();
  const msg = (r:string,e:string) => ru ? r : e;
  function check() {
    signal.throwIfAborted();
    if (!isCurrent()) throw new Error(msg("GitHub отключён. Повторите подключение.", "GitHub disconnected. Reconnect first."));
  }
  async function api(endpoint: string, method = "GET", data?: object) {
    check();
    const res = await fetch("https://api.github.com/" + endpoint, {
      method, redirect: "error", cache: "no-store", credentials: "omit",
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json",
        ...(data ? { "Content-Type": "application/json" } : {}) },
      body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
    });
    check();
    if (!res.ok) {
      const reason = res.status === 401 ? msg("Подключите токен заново", "Reconnect your token")
        : res.status === 403 ? msg("Проверьте права токена и лимит запросов", "Check token permissions and rate limits")
        : res.status === 404 ? msg("Объект не найден или нет доступа", "Not found or access denied")
        : [409,422].includes(res.status) ? msg("Проверьте версию, параметры и защиту ветки", "Check revision, parameters and branch protection")
        : msg("Запрос отклонён", "Request failed");
      throw new Error("GitHub HTTP " + res.status + " · " + reason);
    }
    return res.json();
  }
  async function execute(step: Step) {
    check();
    const repository = "repo" in step ? step.repo : "";
    const root = "repos/" + repository;
    const target = "https://github.com/" + repository;
    const page = "per_page=25&page=" + (("page" in step && step.page) || 1);
    const ref = "branch" in step && step.branch ? encodeURIComponent(step.branch) : "";
    const defaultBranch = async (): Promise<string> => branch.parse((await api(root)).default_branch);
    const item = (v:any) => ({ number:v.number, state:v.state, title:v.title, url:v.html_url, by:v.user?.login,
      head:v.head?.ref, base:v.base?.ref, updated:v.updated_at });
    const repos = (vs:any[]) => vs.map(v => ({ repo:v.full_name, private:v.private, branch:v.default_branch, description:v.description }));
    const done = (url:string) => {
      const result = step.action + " → " + url;
      receipts.push(result);
      return result;
    };
    async function confirm(details: object) {
      const preview = JSON.stringify(details, null, 2).replace(/\\n/g,"\n");
      if (preview.includes(token) || isSecret(preview)) throw new Error(msg("В данных найден секрет. Запись остановлена.", "Secret detected. Write blocked."));
      const id = JSON.stringify(step);
      if (writes.has(id)) throw new Error(msg("Повтор записи остановлен", "Duplicate write stopped"));
      if (!await approve(repository || "GitHub", step.action + "\n" + preview, signal))
        throw new Error(msg("Действие отменено.", "Action cancelled."));
      check();
      writes.add(id);
    }
    switch (step.action) {
      case "list_repos": return repos(await api("user/repos?sort=updated&"+page));
      case "search": return repos((await api("search/repositories?q="+encodeURIComponent(step.query)+"&"+page)).items);
      case "inspect_repo": {
        const v=await api(root);
        return {repo:v.full_name, branch:v.default_branch, private:v.private, description:v.description, url:v.html_url, language:v.language, issues:v.open_issues_count};
      }
      case "branches": return (await api(root+"/branches?"+page)).map((v:any)=>({name:v.name,sha:v.commit.sha,protected:v.protected}));
      case "issues": case "pulls":
        return (await api(root+"/"+step.action+"?state="+(step.state || "open")+"&"+page))
          .filter((v:any)=>step.action==="pulls" || !v.pull_request).map(item);
      case "commits": return (await api(root+"/commits?"+page+(ref?"&sha="+ref:"")))
        .map((v:any)=>({sha:v.sha,message:short(v.commit.message),date:v.commit.author?.date,url:v.html_url}));
      case "releases": return (await api(root+"/releases?"+page)).map((v:any)=>({tag:v.tag_name,name:v.name,url:v.html_url,date:v.published_at}));
      case "runs": return (await api(root+"/actions/runs?"+page+(ref?"&branch="+ref:""))).workflow_runs
        .map((v:any)=>({name:v.name,branch:v.head_branch,status:v.status,conclusion:v.conclusion,url:v.html_url}));
      case "issue": case "pull": {
        const v=await api(root+"/"+step.action+"s/"+step.number);
        return {...item(v),body:short(v.body),merged:v.merged,mergeable:v.mergeable};
      }
      case "comments": return (await api(root+"/issues/"+step.number+"/comments?"+page)).map((v:any)=>({by:v.user.login,body:short(v.body),url:v.html_url}));
      case "pull_files": case "commit": {
        const v=await api(root+(step.action==="commit"?"/commits/"+step.sha:"/pulls/"+step.number+"/files?"+page));
        return {message:v.commit?.message, files:(v.files || v).map((f:any)=>({file:f.filename,status:f.status,patch:short(f.patch)}))};
      }
      case "contents": case "import_file": {
        const path=step.path || "";
        if (sensitive.test(path)) throw new Error("GitHub · private configuration");
        const data=await api(root+"/contents/"+encodePath(path)+(ref?"?ref="+ref:""));
        if (Array.isArray(data)) return data.slice(0,250).map(v=>({path:v.path,type:v.type}));
        if (data.type!=="file" || data.encoding!=="base64" || data.size>100000) throw new Error("GitHub · UTF-8 ≤ 100 KB");
        const content=new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(atob(data.content),c=>c.charCodeAt(0)));
        if (content.includes(token) || isSecret(content)) throw new Error("GitHub · private credentials");
        const key = root+"/"+ref+":"+path;
        if (JSON.stringify(content).length > 30000) truncated.add(key);
        else versions.set(key,data.sha);
        if (step.action==="import_file") {
          if (!engineFiles || /[`\r\n]/.test(path)) throw new Error("Open Engine to import files");
          await confirm({path,branch:step.branch,content});
          imports.set(path,content);
          return done(target+"/blob/"+(ref || "HEAD")+"/"+encodePath(path));
        }
        return {path,content,sha:data.sha};
      }
      case "create_repo": {
        const data = {name:step.name,description:step.description,private:step.private,auto_init:true};
        await confirm(data);
        return done((await api("user/repos","POST",data)).html_url);
      }
      case "create_issue": case "update_issue": case "update_pull": case "comment": case "create_pull": {
        const create = step.action==="create_issue" || step.action==="create_pull";
        const isPull = step.action==="create_pull" || step.action==="update_pull";
        const suffix = "number" in step ? "/"+step.number+(step.action==="comment"?"/comments":"") : "";
        const data = {title:"title" in step ? step.title : undefined,body:step.body,
          state:"state" in step ? step.state : undefined,
          ...(step.action==="create_pull" ? {head:step.head,base:step.base || await defaultBranch()} : {})};
        if (JSON.stringify(data)==="{}") throw new Error("GitHub · empty update");
        const endpoint = root+(isPull?"/pulls":"/issues")+suffix;
        await confirm({endpoint,...data});
        return done((await api(endpoint,create || step.action==="comment"?"POST":"PATCH",data)).html_url);
      }
      case "merge_pull": {
        const pr=await api(root+"/pulls/"+step.number);
        const sha=pr.head.sha;
        await confirm({number:step.number,title:pr.title,head:pr.head.label,base:pr.base.label,sha,method:step.method});
        const result=await api(root+"/pulls/"+step.number+"/merge","PUT",{sha,merge_method:step.method});
        if (!result.merged) throw new Error("GitHub · merge failed");
        return done(target+"/pull/"+step.number);
      }
      case "create_branch": {
        const base=step.base || await defaultBranch();
        const sha=(await api(root+"/git/ref/heads/"+encodePath(base))).object.sha;
        await confirm({base,branch:step.branch,sha});
        await api(root+"/git/refs","POST",{ref:"refs/heads/"+step.branch,sha});
        return done(target+"/tree/"+encodePath(step.branch));
      }
      case "put_file": case "delete_file": {
        const dest=step.branch || await defaultBranch();
        const key = root+"/"+ref+":"+step.path;
        if (truncated.has(key)) throw new Error(msg("Файл прочитан не полностью. Запись остановлена.", "Incomplete file. Write stopped."));
        const sha=versions.get(key);
        if (sensitive.test(step.path) || (step.action==="delete_file" && !sha)) throw new Error("GitHub · read this file before deleting it");
        const content=step.action==="put_file"?step.content:undefined;
        await confirm({branch:dest,path:step.path,message:step.message,sha,content});
        const encoded=content===undefined ? undefined : btoa(Array.from(new TextEncoder().encode(content),b=>String.fromCharCode(b)).join(""));
        const data=await api(root+"/contents/"+encodePath(step.path),content===undefined?"DELETE":"PUT",
          {branch:dest,message:step.message,sha,content:encoded});
        versions.delete(key);
        return done(target+"/commit/"+data.commit.sha);
      }
      case "publish_engine": {
        if (!engineFiles) throw new Error("Open Engine to publish files");
        const tree=Object.entries(engineFiles).map(([path,content])=>({path:filePath.parse(path),type:"blob",mode:"100644",content}));
        if (!tree.length || tree.some(f=>sensitive.test(f.path)) || JSON.stringify(tree).length>1500000)
          throw new Error(msg("Проверьте файлы проекта и размер до 1,5 МБ.", "Check project files and size (≤1.5 MB)."));
        const dest=step.branch || await defaultBranch();
        const head=await api(root+"/commits/"+encodePath(dest));
        await confirm({branch:dest,parent:head.sha,message:step.message,files:engineFiles});
        const next=await api(root+"/git/trees","POST",{base_tree:head.commit.tree.sha,tree});
        if (next.sha===head.commit.tree.sha) return msg("Изменений нет.", "No changes.");
        const commit=await api(root+"/git/commits","POST",{tree:next.sha,parents:[head.sha],message:step.message});
        await api(root+"/git/refs/heads/"+encodePath(dest),"PATCH",{sha:commit.sha,force:false});
        return done(target+"/commit/"+commit.sha);
      }
    }
  }
  return { execute, receipts, imports, check };
}
