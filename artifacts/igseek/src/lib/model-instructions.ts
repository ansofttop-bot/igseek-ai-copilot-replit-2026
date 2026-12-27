// Legacy API: model choice still controls budget, effort and routing in deepseek-models,
// but no model has a separate behavior prompt.
import { GLOBAL_CUSTOM_SYSTEM_PROMPT } from "../config/global-system-prompt";
import type { UiModel } from "./deepseek-models";
export const MODEL_RUNTIME_INSTRUCTIONS: Record<UiModel, string> = {
  f1: GLOBAL_CUSTOM_SYSTEM_PROMPT, chat: GLOBAL_CUSTOM_SYSTEM_PROMPT, instinct: GLOBAL_CUSTOM_SYSTEM_PROMPT,
};
export function getModelRuntimeInstruction(_model: UiModel = "instinct"): string {
  return GLOBAL_CUSTOM_SYSTEM_PROMPT;
}
