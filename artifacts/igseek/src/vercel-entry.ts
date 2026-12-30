// Bumped whenever the Vercel catch-all handler bundle contract changes.
export const IGSEEK_HANDLER_BUILD_ID = "igseek-global-stability-v2";
export { handleChatPost, handlePlaybookStepPost, handleAssistantReferencePost, handleAirRevisionPost, handleCreatorChatsRequest } from "./routes/api/chat";
export { handleMemoryRequest } from "./routes/api/memory";
export { handleLibraryRequest } from "./routes/api/library";
export { handleFlowRequest } from "./routes/api/flow";
export { handleLegalRequest } from "./routes/api/legal";
export { handleTranscribePost } from "./routes/api/transcribe";
export { handleGitHubAuth } from "./routes/api/auth-github";
export { handleSubscriptionRequest } from "./routes/api/subscription";
export { handleSyncRequest } from "./routes/api/sync";
export { handleAssistantBrowserControl } from "./lib/assistant-browser-control";
export { handleCreatorMe, handleCreatorConsent } from "./lib/creator-access";
export { handleAssistantRequest } from "./lib/assistant-server";
export { handleDeviceConnectorRequest } from "./lib/device-connector-server";
export { handleSpaceRequest } from "./lib/space-server";
export { startAssistantScheduler } from "./lib/assistant-server/background";
export {
  handleChatWithVideoOrTextPost,
  handleWaveTtsPost,
  handleVideoRequest,
  handleLocalModelsRequest,
  handleExtendedHealthSummary,
} from "./routes/api/studio-routes";
export { verifyFirebaseIdToken } from "./lib/auth-server";
export { handleAiProviderDiagnostics } from "./lib/ai-diagnostics";
export { handleCreateDonation } from "./routes/api/create-donation";

export { handleSkillsRequest, loadSkillsCatalog, getSkillById, listSkillsSummary, selectSkillsForText, buildSkillsPromptBlock, getProjectMapDigest, getProjectMapPointer } from "./lib/skills-service";

export { searchWebImages, handlePhotoSearch } from "./lib/photo-search";

export { handleBackgroundChat } from "./lib/background-chat-server";

export { isGuidedChatBody } from "./lib/guided-choices";

export { handleCreatorTelegram } from "./lib/creator-telegram-server";
export { handlePollParticipantRequest, handleCreatorPollRequest, handleCreatorStatsRequest } from "./lib/creator-polls-server";
export {handlePublicCreator,handleCreatorProfile} from "./lib/creator-profile-server";

export { handleOwnerRequest } from "./lib/owner-router";
export { guardOwnerRuntimeRequest } from "./lib/owner-operations-runtime";
