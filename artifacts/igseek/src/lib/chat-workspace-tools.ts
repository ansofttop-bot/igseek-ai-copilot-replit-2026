/** A chat conversation can produce artifacts and use scoped service tools. It has
 * no operating-system workspace, interactive browser or delegation capability.
 * Originating workspace is explicit/defaulted by the route, never inferred
 * from the prompt, a previous receipt, the selected model or a subscription. */
const chatTools = new Set([
  "create_artifact", "create_vector_animation", "create_microtool", "analyze_data",
  "convert_units", "optimize_schedule", "generate_image", "edit_image", "find_web_image",
  "web_search", "deep_research", "manage_calendar_event", "manage_google_task",
  "manage_gmail", "send_push_notification", "search_and_read_library",
  "translate_file_with_deepseek", "search_and_read_memory", "manage_memory", "get_my_profile",
  "refuse_unsupported_request", "suggest_tab_transition", "skill",
]);

export function workspaceOffersTool(workspace: "chat" | "assistant" | "engine", name: string) {
  // For Assistant/Engine the route's existing per-turn, auth, tier and
  // ownership checks still apply. A new tool is never implicitly granted to Chat.
  return workspace !== "chat" || chatTools.has(name);
}
// Keep the limitation explanation available even when the user declines a
// navigation suggestion. The recommendation module can share this predicate.
export const declinesAgentRecommendation = (text: string) =>
  /(?:do not|don't|don’t|never)\s+(?:switch|open|move|recommend|suggest|redirect)|stay (?:in|here)|keep (?:me )?(?:in|here)|не (?:переход|переходи|предлагай|открывай|переключай)|(?:останемся|останься|оставайся|продолжай|делай|сделай) (?:только )?(?:здесь|тут)|без переход|sin cambiar|no cambies|reste ici|sans changer|لا تنتقل|ابق هنا/iu.test(text);
