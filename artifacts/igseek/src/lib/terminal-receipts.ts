// Match user instructions, not ordinary educational questions about terminals.
export function isTerminalActionRequest(value: string) {
  const terminalWording = value.trim();
  return /(?:^|[.!?;]\s*|\sи\s+)(?:пожалуйста[,\s]+)?(?:выполни(?:те)?|запусти(?:те)?|проверь(?:те)?|покажи(?:те)?|используй(?:те)?)\s+[^.!?\n]{0,100}(?:терминал|консол[ьи]|команд[уы]|bash|shell|printf\b)/iu.test(terminalWording) ||
    /(?:^|[.!?;]\s*|\sand\s+)(?:please\s+)?(?:run|execute|verify|check|use)\s+[^.!?\n]{0,100}\b(?:terminal|console|shell|command|bash|printf)\b/i.test(terminalWording);
}

export type NestedTerminalReceipt = {
  passed: number; failed: number; unavailable: boolean; workspaceWrite: boolean; notCalled: boolean;
};
