import { requireCreatorCapability } from "./creator-access";
import { getCreatorPublicationDraft } from "./creator-chats-server";
import { createCreatorTelegramHandler, telegramConfig, checkTelegramConnection, deliverTelegram } from "./creator-telegram-core";
import { creatorTelegramLedger } from "./creator-telegram-ledger";

export const handleCreatorTelegram = createCreatorTelegramHandler({
  async authorize(request){
    // Publishing externally is a posts permission, even if the draft was an
    // approved idea. Never authorize from UI state, claims, or client account IDs.
    const {user,access}=await requireCreatorCapability(request,"creator:posts");
    return {ownerId:user.id,canPublishIdeas:access.capabilities.includes("creator:ideas")};
  },
  readDraft:getCreatorPublicationDraft,
  config:telegramConfig,
  ledger:creatorTelegramLedger,
  check:checkTelegramConnection,
  deliver:deliverTelegram,
  now:Date.now,
});
