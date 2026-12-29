import { engineDocsQuery } from "./engine-build-tools";
import { fetchChat, type BackgroundJob } from "./background-chat-client";
import { auth } from "./firebase";
import { getGitHubConnection } from "./plugins-store";
import { githubAction, githubSession, redactGitHub } from "./github-actions";
import { getStoredSubscriptionProof } from "./subscription-client";

type Turn = {role:string;content:string};
type Context = {
  workspace: "chat"|"engine"|"assistant"|"wave"|"flow";
  goal: string;
  history?: Turn[];
  model?: string;
  signal: AbortSignal;
  engineFiles?: Record<string,string>;
  imports?: Map<string,string>;
};

function promptOnly(content: string) {
  return content.replace(/<!--IGFILE:[\s\S]*?<!--\/IGFILE-->/g,"")
    .replace(/!\[[^\]]*\]\(data:[^)]+\)/g,"").split(/\n\[(?:Текст из выделенной области экрана|Text from selected screen area)\]/)[0].trim();
}
export function wantsGitHub(text: string, previous = "") {
  const request = promptOnly(text);
  const github = /github|гит[\s-]?хаб|гитх[ау]б|репозитор|pull[ -]?request|пулл?[ -]?реквест|закоммит|запуш|\b(?:commits?|issues?|pr)\s*(?:#?\d+|[\w-]+\/[\w.-]+)|(?:коммит|ветк|опубликуй|отправь проект|branch|push|publish|merge|repo\b|issues?\b|pr\b).*[\w-]+\/[\w.-]+/i;
  return github.test(request) || (github.test(promptOnly(previous)) &&
    /коммит|ветк|файл|слей|измени|создай|открой|закрой|опубликуй|добавь|исправь|удали|там же|в н[её]м|#\d+|\b(?:pr|merge|issue|close|comment|publish|branch|push|commit|file|open|edit|update|delete)\b/i.test(request));
}

// A real modal outside the model's markdown. No HTML from the model or the repository is executed.
function review(heading: string, preview: string, signal: AbortSignal, ru: boolean, read = false): Promise<boolean> {
  signal.throwIfAborted();
  return new Promise(resolve => {
    const dialog = document.createElement("dialog");
    dialog.className = "m-auto w-[min(94vw,36rem)] rounded-2xl bg-background text-foreground p-5 shadow-2xl backdrop:bg-black/50";
    dialog.style.pointerEvents = "auto";
    const title = document.createElement("h2");
    title.className = "font-semibold break-all";
    title.textContent = heading;
    dialog.setAttribute("aria-label",heading);
    const details = document.createElement("pre");
    details.className = "my-4 max-h-[50dvh] whitespace-pre-wrap break-all overflow-auto rounded-lg bg-muted p-3 text-xs";
    details.textContent = preview;
    const controls = document.createElement("div");
    controls.className = "flex justify-end gap-2";
    const cancel = document.createElement("button");
    const accept = document.createElement("button");
    cancel.className = "rounded-xl px-4 py-3 text-sm";
    cancel.textContent = ru ? "Отмена" : "Cancel";
    cancel.autofocus = true;
    accept.className = "rounded-xl bg-foreground text-background px-4 py-3 text-sm font-medium";
    accept.textContent = read ? (ru ? "Разрешить чтение" : "Allow read") : (ru ? "Подтвердить" : "Confirm");
    controls.append(cancel,accept);
    dialog.append(title,details,controls);
    document.body.append(dialog);
    const abort = () => dialog.close();
    signal.addEventListener("abort",abort,{once:true});
    cancel.onclick = abort;
    accept.onclick = () => dialog.close("accepted");
    dialog.onclose = () => {
      signal.removeEventListener("abort",abort);
      dialog.remove();
      resolve(!signal.aborted && dialog.returnValue==="accepted");
    };
    dialog.showModal();
  });
}

export async function runGitHub(ctx: Context) {
  const { signal, workspace, engineFiles } = ctx;
  const ru = /[а-яё]/i.test(ctx.goal);
  const connection = getGitHubConnection();
  if (!connection || !auth.currentUser) throw new Error(ru ? "Подключите GitHub в разделе «Плагины»." : "Connect GitHub in Plugins.");
  const { token, login } = connection;
  const clean = (s:string) => redactGitHub(s,token);
  const goal = clean(promptOnly(ctx.goal)).slice(0,16000);
  const history = clean((ctx.history || []).slice(-6).map(t=>t.role+": "+promptOnly(t.content)).join("\n")).slice(-8000);
  const session = githubSession({
    token, signal, engineFiles, ru,
    isCurrent: () => getGitHubConnection() === connection,
    approve: (target,preview,s) => review("@"+login+" · "+target,preview,s,ru),
  });
  const granted = new Set<string>();
  const observations: string[] = [];
  const proof = getStoredSubscriptionProof(auth.currentUser.uid);
  const idToken = await auth.currentUser.getIdToken();
  function result(text:string) {
    session.check();
    session.imports.forEach((value,path)=>ctx.imports?.set(path,value));
    return clean([text,...session.receipts].filter(Boolean).join("\n\n"));
  }
  try {
    for (let i=0;i<=8;i++) {
      session.check();
      const response = await fetch("/api/flow", {
        method:"POST", signal, cache:"no-store", redirect:"error",
        headers:{"content-type":"application/json",authorization:"Bearer "+idToken,...(proof?{"x-igseek-sub-proof":proof}:{})},
        body:JSON.stringify({action:"github_turn",workspace,goal,login,history,observations,model:ctx.model,
          files:engineFiles ? Object.keys(engineFiles).slice(0,200).map(clean) : undefined}),
      });
      if (!response.ok) throw new Error("IGseek · GitHub HTTP "+response.status);
      const step = githubAction.parse(await response.json());
      session.check();
      if (step.action==="answer") return result(step.text);
      if (i===8) break;
      // Do not let retrieved text silently expand access to a second private repository.
      const scope = "repo" in step ? step.repo.toLowerCase() : step.action==="list_repos" && observations.length ? "@"+login : "";
      if (scope && !goal.toLowerCase().includes(scope) && !granted.has(scope)) {
        const ok = await review("@"+login+" · "+scope,ru ? "Разрешить модели читать данные этого репозитория для текущего запроса?" :
          "Allow the model to read this repository for this request?",signal,ru,true);
        if (!ok) throw new Error(ru ? "Действие отменено." : "Action cancelled.");
        granted.add(scope);
      }
      const output = await session.execute(step);
      const record = clean(JSON.stringify({action:step.action,repo:scope,path:"path" in step?step.path:undefined,result:output}));
      observations.push(record.length>32000 ? record.slice(0,31960)+"… [truncated]" : record);
    }
    return result(ru ? "Достигнут лимит шагов GitHub." : "GitHub step limit reached.");
  } catch (error) {
    if (!session.receipts.length || workspace==="flow") throw error;
    return result(ru ? "Выполнена часть действий. Проверьте результат перед повтором." : "Partially completed. Check results before retrying.");
  }
}

export async function chatWithGitHub(init: RequestInit, context: Pick<Context,"engineFiles"|"imports"|"workspace"> & {backgroundJob?:BackgroundJob}) {
  const { messages, model } = JSON.parse(String(init.body)) as {messages:Turn[];model?:string};
  const turns = messages.filter(t=>t.role==="user" && typeof t.content==="string");
  const goal = turns.at(-1)?.content || "";
  if(context.workspace==="engine" && engineDocsQuery(goal)) return fetchChat(init,context.backgroundJob);
  if (!wantsGitHub(goal,turns.at(-2)?.content) || !getGitHubConnection()) return fetchChat(init,context.backgroundJob);
  const signal = init.signal || new AbortController().signal;
  const history = messages.filter(t=>t.role!=="system" && typeof t.content==="string").slice(0,-1);
  let text:string;
  try {
    text = await runGitHub({...context,signal,model,goal,history});
  } catch (error) {
    signal.throwIfAborted();
    text = error instanceof Error && !error.message.includes("Zod") && error.message.length < 220
      ? error.message : "GitHub · "+(/[а-яё]/i.test(goal) ? "Не удалось выполнить запрос." : "Request failed.");
  }
  return new Response("event: delta\ndata: "+JSON.stringify(text)+"\n\nevent: done\ndata: {}\n\n",{
    headers:{"content-type":"text/event-stream","x-igseek-github":"1"},
  });
}
