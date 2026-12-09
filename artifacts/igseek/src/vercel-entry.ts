export { handleChatPost } from "./routes/api/chat";
export { handleMemoryRequest } from "./routes/api/memory";
export { handleLibraryRequest } from "./routes/api/library";
export { handleFlowRequest } from "./routes/api/flow";
export { handleLegalRequest } from "./routes/api/legal";
export { handleTranscribePost } from "./routes/api/transcribe";
export { handleGitHubAuth } from "./routes/api/auth-github";
export { handleSubscriptionRequest } from "./routes/api/subscription";
export { handleSyncRequest } from "./routes/api/sync";
export { handleAssistantRequest } from "./lib/assistant-server";
export { startAssistantScheduler } from "./lib/assistant-server/background";
export {
  handleChatWithVideoOrTextPost,
  handleWaveTtsPost,
  handleVideoRequest,
  handleLocalModelsRequest,
  handleExtendedHealthSummary,
} from "./routes/api/studio-routes";
