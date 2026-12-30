import { getUserFromToken } from "./memory-server";
import { requireCreatorCapability } from "./creator-access";
import { postgresPollStore } from "./creator-poll-store";
import { collectCreatorStats } from "./creator-stats";
import { createCreatorPollHandlers } from "./creator-poll-handlers";
import { PollError } from "./creator-poll-contract";
import { ownerNoticeParticipant } from "./owner-community-notices";

const handlers = createCreatorPollHandlers({
  authorize: async (request, capability) =>
    (await requireCreatorCapability(request, capability)).user,
  participant: async (request) => {
    const auth = request.headers.get("authorization") || "";
    if (!/^Bearer [^\s]+$/i.test(auth) || auth.length > 12000)
      throw new PollError(401, "authentication_required", "Войдите в аккаунт.");
    const user = await getUserFromToken(auth.slice(7));
    if (
      !user?.isJwt ||
      user.signInProvider === "anonymous" ||
      !user.id ||
      user.id.length > 160
    )
      throw new PollError(401, "authentication_required", "Войдите в аккаунт.");
    return user;
  },
  store: postgresPollStore,
  notices: ownerNoticeParticipant,
  stats: collectCreatorStats,
});
export const handlePollParticipantRequest = handlers.participant;
export const handleCreatorPollRequest = handlers.creator;
export const handleCreatorStatsRequest = handlers.stats;
