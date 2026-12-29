export type NewChatLayout = "new" | "old";
export const chatLayoutKey = (owner: string) => "igseek:new-chat-layout:" + owner;

export function cacheChatLayout(owner: string, value: NewChatLayout) {
  try {
    localStorage.setItem(chatLayoutKey(owner), value);
  } catch {
    /* Session state still works. */
  }
}
