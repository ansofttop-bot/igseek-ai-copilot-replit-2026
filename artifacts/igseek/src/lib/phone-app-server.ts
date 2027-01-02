import { actionMeterErrorResponse, meterAction } from "./action-meter";
import { actionMeterRpc } from "./action-meter-store";
import { z } from "zod";
import { phoneFrame, phoneIntent } from "./phone-apps";
import { isAgenda, type Agenda } from "./phone-agenda";
import { planPhoneStep } from "./phone-planner";
import { safeComposedText } from "./phone-dialogue";
import { belongsToAssistant } from "./assistant-threads";
import { bounded, readJson } from "./isolated-text-http";
import { checkContent } from "./content-filters";
import { isChinaSensitive } from "./sensitive-topics";
import { getUserFromToken } from "./memory-server";
import { resolveEffectiveUserTier } from "./subscription-server";
import { getAiKeysApiKey, isValidUltraModelId, SUPPORTED_REASONING_EFFORTS,
  type ReasoningEffort, type UiModel } from "./deepseek-models";

const input = z.object({
  workspace: z.literal("assistant"), threadId: z.string().min(1).max(256),
  goal: z.string().min(1).max(1600), screen: z.unknown(),
  trace: z.object({
    motion:z.object({
      appeared:z.array(z.number().int().min(0).max(63)).max(63),
      moved:z.array(z.number().int().min(0).max(63)).max(63),
      gone:z.number().int().min(0).max(63),
    }).strict().optional(),
    agenda:z.custom<Agenda>(isAgenda).optional(),
    recent:z.array(z.object({
      op:z.enum(["tap","type","forward","backward","gesture"]),
      target:z.enum(["back","menu","profile","search","submit","field","other"]),
      match:z.string().min(1).max(100).optional(),outcome:z.enum(["accepted","stale","failed"]),changed:z.boolean(),
    }).strict()).max(10),
    questions:z.array(z.string().max(140).refine(safeComposedText)).max(5),
  }).strict().optional(),
  model: z.enum(["instinct", "chat", "f1"]), effort: z.enum(SUPPORTED_REASONING_EFFORTS),
  ultraModel: z.string().min(1).max(80).refine(isValidUltraModelId).optional(),
}).strict();

type Dispatch = (key: string, messages: {role:"system"|"user"; content:string}[], model:UiModel,
  override:string|undefined, tier:"free"|"pro"|"ultra", effort:ReasoningEffort, signal:AbortSignal, compatibility:boolean) => Promise<Response>;

const invalid = (status: number) => new Response(null, {status, headers:{"cache-control":"private, no-store"}});
const blocked = (text: string) => checkContent(text).blocked || isChinaSensitive(text);

// Isolated from generic chat, video, tools, memory, retries and background dispatch.
// No provider text is interpreted as an Android instruction outside this strict contract.
export async function servePhoneApp(req: Request, dispatch: Dispatch): Promise<Response> {
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(35_000)]);
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" ||
      req.headers.has("x-google-access-token")) return invalid(400);
  const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token || token.length > 8192) return invalid(401);
  const parsed = input.safeParse(await readJson(req, 64*1024, signal).catch(() => null));
  if (!parsed.success) return invalid(400);
  const body = parsed.data;
  const screen = phoneFrame(body.screen);
  if (!screen || !phoneIntent(body.goal) || blocked(body.goal)) return invalid(400);
  const trace=body.trace;
  if (trace && (!screen.progress || trace.recent.some(r=>r.match && !body.goal.includes(r.match)) ||
      (trace.motion && (!screen.visual || [...trace.motion.appeared,...trace.motion.moved].some(id=>!screen.rows[id]))) ||
      (trace.agenda && (screen.progress.canCompose || blocked(JSON.stringify(trace.agenda)))) ||
      trace.questions.length>screen.progress.replies ||
      (trace.questions.length && !screen.progress.canCompose))) return invalid(400);
  try {
    const user = await bounded(getUserFromToken(token), signal);
    if (!user?.isJwt || !user.signInProvider || user.signInProvider === "anonymous") return invalid(401);
    if (!belongsToAssistant(user.id, body.threadId)) return invalid(403);
    const key = getAiKeysApiKey();
    if (!key) return invalid(503);
    const tier = await bounded(resolveEffectiveUserTier(user, req.headers.get("x-igseek-sub-proof"), {readOnly:true}), signal);
    if (body.ultraModel && !tier.isUltra) return invalid(403);
    const plan = tier.isUltra ? "ultra" : tier.isPro ? "pro" : "free";
    // Progress is attached to one native frame, not stored in a server cache or
    // mixed into generic chat history. Even verified local transitions use the
    // same authenticated metering path as a provider-planned step.
    const metered = await meterAction(user.id, plan, signal, actionMeterRpc, active =>
      planPhoneStep(screen,body.goal,active,(messages,effort,attempt,compatibility)=>
        dispatch(key,messages,body.model,body.ultraModel,plan,effort,attempt,compatibility),
        step=>!blocked(JSON.stringify(step)),trace));
    for (const [k,v] of Object.entries(metered.headers)) metered.value.headers.set(k,v);
    metered.value.headers.set("x-igseek-action-protocol",screen.visual ? "visual-1" : screen.progress ? "verified-1" : "legacy");
    return metered.value;
  } catch (err) {
    const meter=actionMeterErrorResponse(err);
    const status=meter?.status ?? (signal.aborted ? 504 : 502);
    console.warn("[action] step_failed status="+status+" step="+screen.steps+" aborted="+signal.aborted);
    return meter ?? Response.json({code:signal.aborted ? "action_step_timeout" : "action_service_unavailable"},
      {status,headers:{"cache-control":"private, no-store"}});
  }
}
