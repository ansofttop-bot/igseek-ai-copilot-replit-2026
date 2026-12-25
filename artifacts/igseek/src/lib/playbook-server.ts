import {z} from "zod";
import {getUserFromToken} from "./memory-server";
import {resolveEffectiveUserTier} from "./subscription-server";
import {isChinaSensitive} from "./sensitive-topics";
import {checkContent} from "./content-filters";
import {getAiKeysApiKey,isValidUltraModelId,SUPPORTED_REASONING_EFFORTS,type ReasoningEffort,type UiModel} from "./deepseek-models";
import {buildEffectiveWorkspacePrompt} from "./system-prompts";
import {getModelRuntimeInstruction} from "./model-instructions";
import {bounded,readJson} from "./isolated-text-http";
import {PLAYBOOK_LIMITS as L,formatPlaybookStep,isPlaybookText,type PlaybookStepInput} from "./playbook";
import {DECISION_LIMITS,decisionUserTurn,parseDecisionOutput,validDecisionSource,type DecisionCard} from "./decision-inbox";
import {FORMULA_LIMITS,formulaUserTurn,parseLiveFormula,validFormulaSource,type LiveFormula} from "./live-formula";

const text=(max:number)=>z.string().min(1).max(max).refine(v=>isPlaybookText(v,max));
const common={workspace:z.literal("chat"),textOnly:z.literal(true),freeBasic:z.literal(true).optional(),model:z.enum(["instinct","chat","f1"]),
  reasoningEffort:z.enum(SUPPORTED_REASONING_EFFORTS),
  ultraModel:z.string().min(1).max(80).refine(isValidUltraModelId).optional()} as const;
const stepCommon={...common,instruction:text(L.instruction)} as const;
// Mixing old input and approved text isn't valid, even if a modified client asks for it.
const schema=z.union([z.object({...stepCommon,inputLabel:text(L.label),input:text(L.text)}).strict(),
  z.object({...stepCommon,previous:text(L.text)}).strict()]);
const inboxSchema=z.object({...common,purpose:z.literal("decision-inbox"),source:z.string().refine(validDecisionSource),locale:z.enum(["en","ru"])}).strict();
const formulaSchema=z.object({...common,purpose:z.literal("live-formula"),source:z.string().refine(validFormulaSource),locale:z.enum(["en","ru"])}).strict();
type Dispatch=(key:string,messages:{role:"system"|"user";content:string}[],model:UiModel,override:string|undefined,
  tier:"free"|"pro"|"ultra",effort:ReasoningEffort,signal:AbortSignal)=>Promise<Response>;
const result=(status:number,obj:{error:string}|{output:string}|{cards:DecisionCard[]}|{formula:LiveFormula})=>Response.json(obj,{status,
  headers:{"cache-control":"private, no-store","x-content-type-options":"nosniff",...(status===405?{allow:"POST"}:{})}});
const blocked=(v:string)=>checkContent(v).blocked||isChinaSensitive(v);
export async function servePlaybookStep(req:Request,dispatch:Dispatch):Promise<Response>{
  if(req.method!=="POST")return result(405,{error:"POST required."});
  if(req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json"||req.headers.has("x-google-access-token"))
    return result(400,{error:"Invalid step."});
  const purpose=new URL(req.url).searchParams.get("purpose");
  const inbox=purpose==="decision-inbox",formula=purpose==="live-formula";
  const signal=AbortSignal.any([req.signal,AbortSignal.timeout(formula?FORMULA_LIMITS.deadlineMs:inbox?DECISION_LIMITS.deadlineMs:30_000)]);
  const interrupted=()=>result(req.signal.aborted?408:504,{error:req.signal.aborted?"Cancelled.":"Step timed out."});
  let b:z.infer<typeof schema>|z.infer<typeof inboxSchema>|z.infer<typeof formulaSchema>;
  try{b=(formula?formulaSchema:inbox?inboxSchema:schema).parse(await readJson(req,48*1024,signal));}
  catch{return signal.aborted?interrupted():result(400,{error:"Invalid step."});}
  // Explicit least-privilege selection is not a fallback or a paid-tier claim.
  if(b.freeBasic && (b.reasoningEffort!=="low" || b.ultraModel!==undefined || req.headers.has("x-igseek-sub-proof")))
    return result(400,{error:"Invalid Free selection."});
  const fields:PlaybookStepInput|null="purpose" in b?null:"previous" in b?{instruction:b.instruction,previous:b.previous}:
    {instruction:b.instruction,inputLabel:b.inputLabel,input:b.input};
  const userTurn="purpose" in b?(b.purpose==="live-formula"?formulaUserTurn(b.source,b.locale):decisionUserTurn(b.source,b.locale)):formatPlaybookStep(fields!);
  const values="purpose" in b?[b.source]:Object.values(fields!);
  if([...values,values.join("\n"),userTurn].some(blocked))return result(400,{error:"Step unavailable for this text."});
  const token=req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if(!token || token.length>8192)return result(401,{error:"Sign in required."});
  try {
    signal.throwIfAborted();
    const user=await bounded(getUserFromToken(token),AbortSignal.any([signal,AbortSignal.timeout(5_000)]));
    if(!user?.isJwt || !user.signInProvider || user.signInProvider==="anonymous")return result(401,{error:"Sign in required."});
    const key=getAiKeysApiKey();if(!key)return result(503,{error:"AI unavailable."});
    let tier;
    try{signal.throwIfAborted();tier=b.freeBasic?{isPro:false,isUltra:false}:await bounded(resolveEffectiveUserTier(user,req.headers.get("x-igseek-sub-proof"),{readOnly:true}),AbortSignal.any([signal,AbortSignal.timeout(2_000)]));}
    catch{return signal.aborted?interrupted():result(503,{error:"Plan could not be verified."});}
    if(b.ultraModel&&!tier.isUltra)return result(403,{error:"Selected model unavailable on this plan."});
    signal.throwIfAborted();
    const upstream=await bounded(dispatch(key,[
      {role:"system",content:buildEffectiveWorkspacePrompt("universal","chat")},
      {role:"system",content:getModelRuntimeInstruction(b.model)},{role:"user",content:userTurn},
    ],b.model,b.ultraModel,tier.isUltra?"ultra":tier.isPro?"pro":"free",tier.isPro?b.reasoningEffort:"low",signal),signal);
    if(!upstream.ok){void upstream.body?.cancel().catch(()=>{});return result(upstream.status===429?429:upstream.status===504?504:502,{error:"Step did not complete."});}
    const data=await readJson(upstream,192*1024,signal) as {choices?:Array<{finish_reason?:unknown;message?:{role?:unknown;content?:unknown;tool_calls?:unknown;function_call?:unknown;refusal?:unknown}}>}|null;
    const c=Array.isArray(data?.choices)&&data.choices.length===1?data.choices[0]:undefined,m=c?.message;
    if(c?.finish_reason!=="stop"||!m||(m.role!=null&&m.role!=="assistant")||m.function_call!=null||m.refusal||
      (m.tool_calls!=null&&(!Array.isArray(m.tool_calls)||m.tool_calls.length>0))||
      !isPlaybookText(m.content,formula?FORMULA_LIMITS.output:inbox?DECISION_LIMITS.output:L.text)||blocked(m.content))return result(502,{error:"No complete step output."});
    signal.throwIfAborted();
    if("purpose" in b&&b.purpose==="live-formula"){
      const proposed=parseLiveFormula(b.source,m.content);
      if(!proposed||[proposed.title,...proposed.inputs.flatMap(i=>[i.label,i.unit,i.quote??""]),...proposed.outputs.flatMap(o=>[o.label,o.unit])].some(blocked))return result(502,{error:"No valid calculator proposal."});
      return result(200,{formula:proposed});
    }
    if("purpose" in b&&b.purpose==="decision-inbox"){
      const cards=parseDecisionOutput(b.source,m.content);
      if(!cards||cards.some(c=>blocked(c.quote)||blocked(c.interpretation)))return result(502,{error:"No verified intent proposals."});
      return result(200,{cards:cards.map(({kind,quote,interpretation})=>({kind,quote,interpretation}))});
    }
    return result(200,{output:m.content});
  }catch{return signal.aborted?interrupted():result(502,{error:"Step unavailable."});}
}
