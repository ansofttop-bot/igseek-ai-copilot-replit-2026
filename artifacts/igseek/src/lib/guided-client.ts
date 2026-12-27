import { readArtifactFrame, type Artifact } from "./artifact-payload";

import { castTokenSubject, type CastCardContext } from "./cast-client";
import {
  guidedGoal,
  isGuidedRequest,
  parseGuidedStep,
  parseGuidedTurn,
  type GuidedStep,
  type GuidedTurn,
} from "./guided-choices";
import { bounded } from "./isolated-text-http";
import { SseDecoder } from "./sse-decoder";
import { getStoredSubscriptionProof } from "./subscription-client";

// Only plain text crosses devices: a root is still an answer when the private
// local tree is unavailable. This suffix is a rendering hint, never a receipt.
const localOnlyNote = {
  ru: "Интерактивные варианты доступны только на устройстве, где создана развилка.",
  en: "Interactive paths are available only on the device where this fork was created.",
};
export function guidedHistoryText(step: GuidedStep, en: boolean) {
  return step.draft + "\n\n" + localOnlyNote[en ? "en" : "ru"];
}
export function isGuidedHistoryText(text: string) {
  return (
    typeof text === "string" &&
    Object.values(localOnlyNote).some((note) => text.endsWith("\n\n" + note))
  );
}

// A checkpoint is accepted only from a complete, bounded two-frame exchange.
export async function readGuidedResponse(
  response: Response,
  signal: AbortSignal,
  en: boolean,
  expected: GuidedTurn,
) {
  const invalid = () =>
    new Error(
      en
        ? "Invalid decision rewind response."
        : "Не удалось проверить ответ с развилкой.",
    );
  signal.throwIfAborted();
  if (
    !response.ok ||
    !response.body ||
    response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
      "text/event-stream"
  ) {
    void response.body?.cancel().catch(() => {});
    throw invalid();
  }
  const reader = response.body.getReader(),
    sse = new SseDecoder();
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  let bytes = 0,
    terminal = false,
    artifact: Artifact | undefined,
    step: GuidedStep | null = null;
  try {
    for (;;) {
      const packet = await reader.read();
      signal.throwIfAborted();
      bytes += packet.value?.byteLength ?? 0;
      if (bytes > 96 * 1024) throw invalid();
      for (const { event, data } of sse.push(packet.value, packet.done)) {
        if (terminal) throw invalid();
        if (event === "done" && data.trim() === "1" && artifact) {
          terminal = true;
          continue;
        }
        if (event !== "artifact" || artifact) throw invalid();
        const checked = readArtifactFrame(data, "guided-turn");
        if (checked?.kind !== "guided_choices") throw invalid();
        const candidate = parseGuidedStep(checked.content);
        if (
          !candidate ||
          candidate.goal !== expected.goal ||
          candidate.final !== expected.finish ||
          JSON.stringify(candidate.decisions) !==
            JSON.stringify(expected.decisions)
        )
          throw invalid();
        artifact = checked;
        step = candidate;
      }
      if (packet.done) break;
    }
    if (!terminal || !artifact || !step) throw invalid();
    return { text: guidedHistoryText(step, en), artifact, step };
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}

// All requests, including the first one, pass the same account/response gates.
// The public payload contains neither storage/message IDs nor neighboring paths.
async function post(
  context: CastCardContext,
  input:
    | { messages: { role: "user"; content: string }[] }
    | { guidedTurn: GuidedTurn },
  expected: GuidedTurn,
  signal: AbortSignal,
  en: boolean,
) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(32_000)]);
  deadline.throwIfAborted();
  const token = context.ownerId
    ? await bounded(context.getToken(), deadline)
    : null;
  deadline.throwIfAborted();
  const sameOwner = () => context.isCurrentOwner?.() !== false;
  if (
    !context.ownerId ||
    !token ||
    !sameOwner() ||
    castTokenSubject(token) !== context.ownerId
  )
    throw Error("auth");
  const proof = getStoredSubscriptionProof(context.ownerId);
  const response = await fetch("/api/chat?purpose=guided", {
    method: "POST",
    signal: deadline,
    redirect: "error",
    cache: "no-store",
    credentials: "same-origin",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + token,
      ...(proof ? { "x-igseek-sub-proof": proof } : {}),
    },
    body: JSON.stringify({
      ...input,
      workspace: context.workspace,
      model: context.model,
      reasoningEffort: context.reasoningEffort ?? "low",
      ...(context.workspace === "assistant" &&
      context.assistantPresentation === "kitsun"
        ? { assistantPresentation: "kitsun" }
        : {}),
      ...(context.ultraModel ? { ultraModel: context.ultraModel } : {}),
      ...(context.freeBasic &&
      !proof &&
      !context.ultraModel &&
      (!context.reasoningEffort || context.reasoningEffort === "low")
        ? { freeBasic: true }
        : {}),
    }),
  });
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw Error(
      response.status === 401 || response.status === 403
        ? "auth"
        : response.status === 429 || response.status === 402
          ? "limit"
          : response.status === 408 || response.status === 504
            ? "timeout"
            : response.status === 400
              ? "invalid"
              : "unavailable",
    );
  }
  const result = await readGuidedResponse(response, deadline, en, expected);
  if (!sameOwner()) throw Error("auth");
  return result;
}
export async function requestGuidedRoot(
  context: CastCardContext,
  prompt: string,
  signal: AbortSignal,
  en: boolean,
) {
  if (!isGuidedRequest(prompt)) throw Error("invalid");
  const goal = guidedGoal(prompt);
  if (!goal)
    return {
      text: en
        ? "Add a goal after the colon, e.g. Decision rewind: rehearse my opening."
        : "После двоеточия напишите цель. Например: «Перемотка решения: подготовить начало выступления».",
      artifact: undefined,
      step: undefined,
    };
  const turn = parseGuidedTurn({ goal, decisions: [], finish: false });
  if (!turn) throw Error("invalid");
  try {
    return await post(
      context,
      { messages: [{ role: "user", content: prompt }] },
      turn,
      signal,
      en,
    );
  } catch (error) {
    if (signal.aborted) throw error;
    const code = error instanceof Error ? error.message : "";
    throw Error(
      code === "auth"
        ? en
          ? "Sign in again to continue."
          : "Войдите снова, чтобы продолжить."
        : code === "limit"
          ? en
            ? "Request limit reached. Try later."
            : "Достигнут лимит запросов. Попробуйте позже."
          : en
            ? "Could not create a decision fork. You can try again."
            : "Не удалось создать развилку. Запрос можно повторить.",
    );
  }
}
export async function requestGuidedStep(
  context: CastCardContext,
  turn: GuidedTurn,
  signal: AbortSignal,
): Promise<GuidedStep> {
  const guidedTurn = parseGuidedTurn(turn);
  if (!guidedTurn) throw Error("invalid");
  const { step } = await post(
    context,
    { guidedTurn },
    guidedTurn,
    signal,
    true,
  );
  if (!step) throw Error("unavailable");
  return step;
}
