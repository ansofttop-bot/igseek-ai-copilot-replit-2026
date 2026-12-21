import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrowRight, Check, ChevronRight, CircleAlert, ClipboardList, Clock3, ListTodo } from "lucide-react";
import { limit } from "firebase/firestore";
import { auth, db, collection, onAuthStateChanged, onSnapshot, orderBy, query, where } from "@/lib/firebase";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FOX_FLOW_CACHE_KEY, FOX_FLOW_QUERY_LIMIT, foxTaskGroups, readFoxFlowCache, summarizeFoxFlowTask, type FoxTask } from "@/lib/fox-task-summary";

type Source = "server" | "sample" | "local";
type Load = { status: "loading" | "error" | "sign-in" } | { status: "ready"; source: Source; tasks: FoxTask[] };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  uid: string | null;
  en: boolean;
  liveTaskId?: string | null;
  onSignIn: () => void;
  onOpenTask: (taskId: string) => void;
  onOpenPlans: () => void;
  returnFocusTo?: RefObject<HTMLButtonElement | null>;
};

type DialogCopy = (ru: string, en: string) => string;

function currentFirebaseOwner(uid: string) {
  const user = auth.currentUser;
  return !!user && user.uid === uid && !user.isAnonymous;
}

function readLocal(uid: string) {
  if (!currentFirebaseOwner(uid)) return [];
  try { return readFoxFlowCache(uid, window.localStorage.getItem(FOX_FLOW_CACHE_KEY)); }
  catch { return []; }
}

function useOwnerFlowTasks(uid: string | null, revision: number): Load {
  const [load, setLoad] = useState<Load>({status: "loading"});
  useEffect(() => {
    if (!uid) return;
    let mounted = true;
    let stop: (() => void) | undefined;
    let deadline: number | undefined;
    let generation = 0;
    setLoad({status: "loading"});
    const stopReading = () => {
      generation++;
      stop?.();
      stop = undefined;
      window.clearTimeout(deadline);
    };
    const closeAuth = onAuthStateChanged(auth, () => {
      stopReading();
      if (!mounted || !currentFirebaseOwner(uid)) {
        if (mounted) setLoad({status: "sign-in"});
        return;
      }
      const mine = generation;
      const valid = () => mounted && mine === generation && currentFirebaseOwner(uid);
      let localSnapshot: FoxTask[] = [];
      const fallbackToCache = () => {
        if (!valid()) return;
        const tasks = localSnapshot.length ? localSnapshot : readLocal(uid);
        setLoad(tasks.length ? {status: "ready", source: "local", tasks} : {status: "error"});
      };
      const watch = (ordered: boolean) => {
        if (!valid()) return;
        const scoped = collection(db, "flow_tasks");
        const owner = where("userId", "==", uid);
        // Keep the alternative query just as owner-scoped and bounded. Some deployments
        // may not have the compound index for owner + updated date.
        const source = ordered ? query(scoped, owner, orderBy("updatedAt", "desc"), limit(FOX_FLOW_QUERY_LIMIT))
          : query(scoped, owner, limit(FOX_FLOW_QUERY_LIMIT));
        stop = onSnapshot(source, {includeMetadataChanges: true}, snapshot => {
          if (!valid()) return;
          const tasks = snapshot.docs.map(d => summarizeFoxFlowTask(uid, d.data(), d.id)).filter(task => task !== null);
          if (snapshot.metadata.fromCache) {
            localSnapshot = tasks;
            if (tasks.length) setLoad({status: "ready", source: "local", tasks});
            return;
          }
          window.clearTimeout(deadline);
          setLoad({status: "ready", source: ordered ? "server" : "sample", tasks});
        }, error => {
          if (!valid()) return;
          if (ordered && error.code === "failed-precondition") {
            stop?.();
            try { watch(false); } catch { window.clearTimeout(deadline); fallbackToCache(); }
          } else {
            window.clearTimeout(deadline);
            fallbackToCache();
          }
        });
      };
      setLoad({status: "loading"});
      deadline = window.setTimeout(fallbackToCache, 6000);
      try { watch(true); } catch { window.clearTimeout(deadline); fallbackToCache(); }
    });
    return () => { mounted = false; stopReading(); closeAuth(); };
  }, [revision, uid]);
  if (!uid) return {status: "sign-in"};
  if (load.status === "ready" && !currentFirebaseOwner(uid)) return {status: "sign-in"};
  return load;
}

const button = "inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-3 text-sm font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

function TaskCard({ task, t, en, live, onOpen }: {task: FoxTask; t: DialogCopy; en: boolean; live: boolean; onOpen: () => void}) {
  const completed = !live && task.status === "completed";
  const failed = !live && task.status === "failed";
  const Icon = completed ? Check : failed ? CircleAlert : task.status === "idle" ? ListTodo : Clock3;
  const label = live ? t("Сейчас выполняется", "Running now") : {
    completed: t("Завершена", "Completed"),
    failed: t("Ошибка", "Failed"),
    paused: t("Приостановлена", "Paused"),
    waiting_approval: t("Нужно подтверждение", "Needs approval"),
    running: t("Последний статус: выполнялась", "Last status: running"),
    planning: t("Последний статус: планирование", "Last status: planning"),
    idle: t("План готов", "Plan ready"),
  }[task.status];
  return <li>
    <button type="button" onClick={onOpen} data-testid="fox-task-card"
      className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-border bg-background p-3 text-start hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
      <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${completed ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : failed ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"}`}>
        <Icon size={16} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 space-y-1">
        <bdi dir="auto" className="line-clamp-2 block break-words text-sm font-medium">{task.title || t("Задача без названия", "Untitled task")}</bdi>
        <span className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>{label}</span>
          {task.steps > 0 && <span>{t("Шагов:", "Steps:")} {task.completedSteps}/{task.steps}</span>}
          {task.updatedAt !== null && <time dateTime={new Date(task.updatedAt).toISOString()}>
            {new Intl.DateTimeFormat(en ? "en" : "ru", {dateStyle:"medium", timeStyle:"short"}).format(task.updatedAt)}
          </time>}
        </span>
      </span>
      <ChevronRight className="shrink-0 text-muted-foreground" size={16} aria-hidden="true" />
    </button>
  </li>;
}

function FoxTasksBody({uid, en, liveTaskId, onSignIn, onOpenTask, onOpenPlans}: Pick<Props, "uid" | "en" | "liveTaskId" | "onSignIn" | "onOpenTask" | "onOpenPlans">) {
  const [revision, setRevision] = useState(0);
  const load = useOwnerFlowTasks(uid, revision);
  const t: DialogCopy = (ru, reply) => en ? reply : ru;
  if (load.status === "sign-in") return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">{t("Войдите в IGseek, чтобы увидеть свои задачи.", "Sign in to IGseek to see your tasks.")}</p>
    <button type="button" className={button} onClick={onSignIn}>{t("Войти", "Sign in")}</button>
  </div>;
  const groups = load.status === "ready" ? foxTaskGroups(load.tasks, liveTaskId) : null;
  return <>
    <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-1 pb-1">
      {load.status === "loading" && <p role="status" className="text-sm text-muted-foreground">{t("Загружаем ваши задачи…", "Loading your tasks…")}</p>}
      {load.status === "error" && <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">{t("Не удалось загрузить список задач.", "Could not load your tasks.")}</p>
        <button type="button" className={button} onClick={() => setRevision(x => x + 1)}>{t("Повторить", "Retry")}</button>
      </div>}
      {groups && load.status === "ready" && load.source !== "server" && <p role="status" className="text-xs text-muted-foreground">
        {load.source === "local" ? t("Локальная копия. Текущие статусы не проверены.", "Local copy. Current statuses haven’t been verified.")
          : t("Показана часть сохранённых задач.", "Showing a limited selection of saved tasks.")}
      </p>}
      {groups && !groups.active.length && !groups.recent.length && <div className="rounded-xl border border-dashed border-border p-4">
        <p className="text-sm font-medium">{t("Пока нет задач", "No tasks yet")}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t("Здесь появятся сохранённые планы IGseek и их статусы.", "Saved IGseek plans and their statuses will appear here.")}</p>
      </div>}
      {groups && ([["active", t("Работа и подтверждение", "Work and approvals")], ["recent", t("Недавние", "Recent")]] as const).map(([key, title]) =>
        groups[key].length ? <section key={key} aria-label={title} className="space-y-2">
          <h3 className="px-1 text-xs font-medium text-muted-foreground">{title}</h3>
          <ul className="space-y-2">{groups[key].map(task => <TaskCard key={task.id} task={task} t={t} en={en} live={task.id === liveTaskId} onOpen={() => onOpenTask(task.id)} />)}</ul>
        </section> : null)}
    </div>
    <footer className="border-t border-border pt-3">
      <button type="button" className={`${button} w-full justify-between`} data-testid="fox-tasks-plans" onClick={onOpenPlans}>
        {t("Все планы", "All plans")} <ArrowRight size={16} aria-hidden="true" />
      </button>
    </footer>
  </>;
}

export function FoxTasksDialog({open, onOpenChange, uid, en, liveTaskId, onSignIn, onOpenTask, onOpenPlans, returnFocusTo}: Props) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const fallbackTrigger = useRef<HTMLElement | null>(null);
  const leave = (action: () => void) => { onOpenChange(false); action(); };
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent data-testid="fox-tasks-dialog"
      style={{ maxHeight: "min(74dvh, 36rem)" }}
      className="flex w-[calc(100%-1.25rem)] max-w-md flex-col gap-3 rounded-2xl p-4 sm:p-5"
      onOpenAutoFocus={event => {
        if (document.activeElement instanceof HTMLElement) fallbackTrigger.current = document.activeElement;
        if (titleRef.current) { event.preventDefault(); titleRef.current.focus({preventScroll: true}); }
      }}
      onCloseAutoFocus={event => {
        const trigger = returnFocusTo?.current ?? fallbackTrigger.current;
        if (trigger?.isConnected) { event.preventDefault(); trigger.focus({preventScroll: true}); }
        fallbackTrigger.current = null;
      }}>
      <header className="space-y-1 pe-8">
        <DialogTitle ref={titleRef} tabIndex={-1} className="flex items-center gap-2">
          <ClipboardList size={19} aria-hidden="true" className="text-primary" /> {en ? "Tasks" : "Задачи"}
        </DialogTitle>
        <DialogDescription>{en ? "Your IGseek plans, live activity and last recorded statuses." : "Ваши планы IGseek, текущая работа и последние сохранённые статусы."}</DialogDescription>
      </header>
      {open && <FoxTasksBody key={uid ?? "guest"} uid={uid} en={en} liveTaskId={liveTaskId}
        onSignIn={() => leave(onSignIn)} onOpenPlans={() => leave(onOpenPlans)}
        onOpenTask={id => leave(() => onOpenTask(id))} />}
    </DialogContent>
  </Dialog>;
}
