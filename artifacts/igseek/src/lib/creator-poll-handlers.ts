import {
  PollError,
  parsePollInput,
  parseCreatorPoll,
  isPollId,
} from "./creator-poll-contract";
import type { PollStore } from "./creator-poll-store";
import type { CreatorStats } from "./creator-stats";
import type { NoticeParticipant,ParticipantIdentity } from "./owner-notice-participant";
type Capability = "creator:polls" | "creator:stats";
export type PollDependencies = {
  authorize: (
    request: Request,
    capability: Capability,
  ) => Promise<{ id: string }>;
  participant: (request: Request) => Promise<ParticipantIdentity>;
  notices?: NoticeParticipant;
  store: PollStore;
  stats: () => Promise<CreatorStats>;
};
const LIMIT = 16_384;
const json = (status: number, data: unknown) =>
  Response.json(data, {
    status,
    headers: {
      "cache-control": "private,no-store",
      "x-content-type-options": "nosniff",
    },
  });
async function body(r: Request) {
  if (Number(r.headers.get("content-length")) > LIMIT)
    throw new PollError(413, "poll_body_too_large", "Слишком большой запрос.");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  if (!r.body)
    throw new PollError(
      400,
      "invalid_poll_arguments",
      "Проверьте параметры голосования.",
    );
  const reader = r.body.getReader();
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.length;
      if (bytes > LIMIT) {
        await reader.cancel();
        throw new PollError(
          413,
          "poll_body_too_large",
          "Слишком большой запрос.",
        );
      }
      chunks.push(next.value);
    }
    const data = Buffer.concat(chunks).toString("utf8");
    try {
      return JSON.parse(data);
    } catch {
      throw new PollError(
        400,
        "invalid_poll_arguments",
        "Проверьте параметры голосования.",
      );
    }
  } finally {
    reader.releaseLock();
  }
}
const authStatus = (e: unknown) =>
  e && typeof e === "object" && "status" in e ? Number(e.status) : 0;
function error(e: unknown) {
  if (e instanceof PollError)
    return json(e.status, { ok: false, error: e.message, code: e.code });
  const status = authStatus(e);
  if (status === 401)
    return json(401, {
      ok: false,
      error: "Войдите в аккаунт.",
      code: "authentication_required",
    });
  if (status === 403)
    return json(403, {
      ok: false,
      error: "Недостаточно прав.",
      code: "creator_access_denied",
    });
  return json(503, {
    ok: false,
    error: "Сервис временно недоступен.",
    code: "creator_service_unavailable",
  });
}
const wrongMethod = () =>
  json(405, {
    ok: false,
    error: "Метод не поддерживается.",
    code: "method_not_allowed",
  });
export function createCreatorPollHandlers(deps: PollDependencies) {
  return {
    async participant(request: Request) {
      if (request.method !== "GET" && request.method !== "POST")
        return wrongMethod();
      try {
        const participant = await deps.participant(request),id=participant.id;
        if (request.method === "GET"){
          // Preserve the existing poll priority and client display contract.
          const poll=await deps.store.unseen(id);
          return json(200,{ok:true,poll:poll??await deps.notices?.unseen(participant)??null});
        }
        const parsed=parsePollInput(await body(request));
        const result=await deps.notices?.submit(participant,parsed)??await deps.store.submit(id,parsed);
        return json(200, { ok: true, ...result });
      } catch (e) {
        return error(e);
      }
    },
    async creator(request: Request) {
      if (request.method !== "GET" && request.method !== "POST")
        return wrongMethod();
      try {
        const { id: uid } = await deps.authorize(request, "creator:polls");
        if (request.method === "GET") {
          const url = new URL(request.url),
            id = url.searchParams.get("id");
          if (id === null)
            return json(200, { ok: true, polls: await deps.store.list(uid) });
          if (!isPollId(id))
            throw new PollError(
              400,
              "invalid_poll_arguments",
              "Некорректный идентификатор.",
            );
          return json(200, {
            ok: true,
            poll: await deps.store.get(uid, id.toLowerCase()),
          });
        }
        const parsed = parseCreatorPoll(await body(request));
        return json(200, {
          ok: true,
          poll: await deps.store.mutate(uid, parsed),
        });
      } catch (e) {
        return error(e);
      }
    },
    async stats(request: Request) {
      if (request.method !== "GET") return wrongMethod();
      try {
        await deps.authorize(request, "creator:stats");
        return json(200, { ok: true, stats: await deps.stats() });
      } catch (e) {
        return error(e);
      }
    },
  };
}
