// Shared by the request schema and both senders. Never truncate the saved chat.
export const MAX_CHAT_MESSAGES = 50;

export function recentTurns<T extends { role: string }>(turns: T[], withSystemMessage = false): T[] {
  const capacity = MAX_CHAT_MESSAGES - Number(withSystemMessage);
  if (turns.length <= capacity) return turns;
  const recent = turns.slice(-capacity);
  const firstUser = recent.findIndex((message) => message.role === "user");
  return firstUser > 0 ? recent.slice(firstUser) : recent;
}
