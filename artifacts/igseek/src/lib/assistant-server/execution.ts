import { createHash } from "node:crypto";
import { z } from "zod";
import type { AssistantPlan, AssistantSource, AssistantStep, StepResult } from "../assistant-contract";
import { PlanStepsSchema } from "../assistant-contract";
import { googleFetch } from "./google";
import { AssistantError, locked, read, write } from "./store";

// A concurrency token for exactly the preview shown to the user. It is not a
// credential. Deriving it from stored content also supports previously saved
// plans without a migration. JSONB can reorder object keys, but not array items.
function reviewRevision(plan: AssistantPlan): string {
  const content = JSON.stringify([plan.id, plan.title, plan.steps, plan.results], (_key, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
  return createHash("sha256").update(content).digest("hex");
}
export function withReviewRevision<T extends AssistantPlan>(plan: T) {
  return { ...plan, reviewRevision: plan.reviewed ? reviewRevision(plan) : undefined };
}

const enc=encodeURIComponent;
const dateTime=z.string().datetime({offset:true});
function validateStep(step:AssistantStep) {
  if (/[\r\n]/.test(step.title+step.to)) throw new AssistantError(400,"Тема и адресат не должны содержать переносов строк.");
  if (step.kind==="email" && (!z.string().email().safeParse(step.to.trim()).success || !step.body.trim())) throw new AssistantError(400,"Укажите корректный email получателя и текст письма.");
  if (["event","move_event"].includes(step.kind)) {
    if (!dateTime.safeParse(step.start).success || !dateTime.safeParse(step.end).success || Date.parse(step.end)<=Date.parse(step.start)) throw new AssistantError(400,"Укажите начало и конец встречи в ISO 8601 с часовым поясом; конец должен быть позже начала.");
  }
  if (step.kind==="reminder" && (!dateTime.safeParse(step.start).success || Date.parse(step.start)<=Date.now())) throw new AssistantError(400,"Укажите будущее время напоминания в ISO 8601 с часовым поясом.");
  if (step.due && (!/^\d{4}-\d{2}-\d{2}$/.test(step.due)||!Number.isFinite(Date.parse(step.due))||new Date(step.due).toISOString().slice(0,10)!==step.due)) throw new AssistantError(400,"Срок задачи должен быть реальной датой YYYY-MM-DD.");
  if (["move_event","complete_task"].includes(step.kind) && !step.sourceId) throw new AssistantError(400,"Не выбран исходный объект.");
}
export async function savePlan(owner:string,planId:string,title:string,steps:unknown) {
  return locked(owner,`plan:${planId}`,async()=>{
    const plan=await read<AssistantPlan>(owner,`plan:${planId}`);
    if (!plan) throw new AssistantError(404,"План не найден.");
    if (Object.keys(plan.results).length) throw new AssistantError(409,"План уже запускался. Создайте новый план для других действий.");
    const parsed=PlanStepsSchema.parse(steps);
    // The editor may change content, never turn a reviewed task into an email or substitute source objects.
    if(parsed.length!==plan.steps.length || parsed.some((s,i)=>s.id!==plan.steps[i].id||s.kind!==plan.steps[i].kind||s.sourceId!==plan.steps[i].sourceId||s.threadId!==plan.steps[i].threadId||s.listId!==plan.steps[i].listId||JSON.stringify(s.dependsOn)!==JSON.stringify(plan.steps[i].dependsOn))) throw new AssistantError(400,"Идентификаторы, типы и зависимости шагов нельзя менять.");
    parsed.forEach(validateStep);
    const reviewed = { ...plan, title, steps: parsed, reviewed: true };
    await write(owner,`plan:${plan.id}`,"plan",reviewed);
    return withReviewRevision(reviewed);
  });
}
async function perform(owner:string,token:string,plan:AssistantPlan,step:AssistantStep):Promise<StepResult> {
  if (step.kind==="event" || step.kind==="reminder") {
    const start=step.start;
    const result=await googleFetch(token,"/calendar/v3/calendars/primary/events",{method:"POST",body:JSON.stringify({
      id:`e${step.id.replaceAll("-","")}`,summary:step.title,description:step.body,
      start:{dateTime:start},end:{dateTime:step.kind==="reminder"?new Date(Date.parse(start)+60000).toISOString():step.end},
      ...(step.kind==="reminder"?{reminders:{useDefault:false,overrides:[{method:"popup",minutes:0}]}}:{}),
    })});
    return {state:"done",id:result.id,url:"https://calendar.google.com/calendar/u/0/r"};
  }
  if (step.kind==="task") {
    const result=await googleFetch(token,`/tasks/v1/lists/${enc(step.listId)}/tasks`,{method:"POST",body:JSON.stringify({title:step.title,notes:step.body,...(step.due?{due:`${step.due}T00:00:00.000Z`}:{})})});
    return {state:"done",id:result.id,url:"https://tasks.google.com/"};
  }
  if (step.kind==="complete_task") {
    const source=await sourceFor(owner,plan.id,step,"task");
    const result=await googleFetch(token,`/tasks/v1/lists/${enc(source.listId||"@default")}/tasks/${enc(source.id.slice(5))}`,{method:"PATCH",body:JSON.stringify({status:"completed"})});
    return {state:"done",id:result.id,url:source.url};
  }
  if (step.kind==="move_event") {
    const source=await sourceFor(owner,plan.id,step,"event");
    const result=await googleFetch(token,`/calendar/v3/calendars/primary/events/${enc(source.id.slice(6))}`,{method:"PATCH",body:JSON.stringify({start:{dateTime:step.start},end:{dateTime:step.end}})});
    return {state:"done",id:result.id,url:source.url};
  }
  if (step.kind==="email") {
    const source=step.sourceId?await sourceFor(owner,plan.id,step,"email"):null;
    const messageId=source?.messageId;
    const safeReference=messageId && /^<[^<>\r\n ]+>$/.test(messageId)?messageId:undefined;
    const raw=[
      `To: ${step.to.trim()}`,`Subject: =?UTF-8?B?${Buffer.from(step.title).toString("base64")}?=`,
      `Message-ID: <${plan.id}.${step.id}@igseek.local>`,
      ...(safeReference?[`In-Reply-To: ${safeReference}`,`References: ${safeReference}`]:[]),
      "MIME-Version: 1.0",'Content-Type: text/plain; charset="UTF-8"',"Content-Transfer-Encoding: base64","",Buffer.from(step.body).toString("base64").match(/.{1,76}/g)?.join("\r\n")||"",
    ].join("\r\n");
    const result=await googleFetch(token,"/gmail/v1/users/me/messages/send",{method:"POST",body:JSON.stringify({raw:Buffer.from(raw).toString("base64url"),...(source?.threadId?{threadId:source.threadId}:{})})});
    return {state:"done",id:result.id,url:`https://mail.google.com/mail/u/0/#sent/${enc(result.id)}`};
  }
  throw new AssistantError(400,"Неизвестный тип действия.");
}
async function sourceFor(owner:string,planId:string,step:AssistantStep,kind:AssistantSource["kind"]) {
  // Saved per-plan snapshot prevents a subsequent inbox refresh invalidating a reviewed action.
  const source=await read<AssistantSource>(owner,`plan:${planId}:source:${step.sourceId}`);
  if (!source || source.kind!==kind) throw new AssistantError(400,"Исходный объект недоступен. Обновите брифинг и создайте план заново.");
  return source;
}
export async function executePlan(owner:string,token:string,planId:string,expectedRevision:string) {
  return locked(owner,`plan:${planId}`,async()=>{
    const plan=await read<AssistantPlan & {reviewed?:boolean}>(owner,`plan:${planId}`);
    if (!plan) throw new AssistantError(404,"План не найден.");
    if (!plan.reviewed) throw new AssistantError(409,"Сначала проверьте и сохраните план.");
    if (expectedRevision !== reviewRevision(plan)) throw new AssistantError(409,"План изменился. Проверьте обновлённые шаги и подтвердите ещё раз.");
    // Validate the complete plan before the first external mutation.
    plan.steps.forEach(validateStep);
    for(const step of plan.steps) {
      const prior=plan.results[step.id];
      if (prior?.state==="done") continue;
      if (prior?.state==="running" || prior?.state==="uncertain") {
        plan.results[step.id]={...prior,state:"uncertain",error:"Результат не подтверждён. Проверьте Google вручную; автоматический повтор отключён."};
        break;
      }
      if (step.dependsOn.some(dep=>plan.results[dep]?.state!=="done")) break;
      // Durable claim BEFORE external side effect. Crash/network ambiguity never re-sends blindly.
      plan.results[step.id]={state:"running"};
      await write(owner,`plan:${plan.id}`,"plan",plan);
      try {
        const result=await perform(owner,token,plan,step);
        if (!result.id) throw new AssistantError(502,"Google не вернул идентификатор результата.");
        plan.results[step.id]=result;
      } catch(err) {
        const knownFailure=err instanceof AssistantError && [400,401,403,404,429].includes(err.status);
        plan.results[step.id]={state:knownFailure?"failed":"uncertain",error:err instanceof AssistantError?err.message:"Результат не подтверждён. Проверьте Google перед повтором."};
      }
      await write(owner,`plan:${plan.id}`,"plan",plan);
      if (plan.results[step.id].state!=="done") break;
    }
    await write(owner,`plan:${plan.id}`,"plan",plan);
    return withReviewRevision(plan);
  });
}
