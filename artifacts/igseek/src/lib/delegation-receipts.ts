// AIR Reflex is deliberately narrow: only action directives at the start of the
// current user's text, not earlier turns, quoted instructions or mentions of AI.
export function isExplicitDelegation(text: string): boolean {
  const request = text.trim().slice(0, 360).replace(/^(?:пожалуйста|please)[,\s]+/iu, "");
  return /^(?:делегируй(?:те)?(?=[\s:,.!?]|$)|(?:запусти(?:те)?|вызови(?:те)?|попроси(?:те)?|подключи(?:те)?|используй(?:те)?)\s+(?:(?:\d{1,2}|одного|двух|двух лучших|тр[её]х|нескольких|лучшего)\s+)?(?:суб[ -]?агент|под[ -]?агент)|delegate\s+(?:this|that|these|those|it|my|our|the|a|an|to|checking|reviewing|researching|calculating)\b|(?:spawn|launch|ask|use|run|call)\s+(?:(?:a|an|the|one|two|three|\d{1,2}|some)\s+)?sub[ -]?agents?\b)/iu.test(request);
}

export type DelegationReceipts = {
  complete: number; incomplete: number; succeeded: number; failed: number; skipped: number;
};

export function describeUnconfirmedDelegation(d: DelegationReceipts, ru: boolean): string {
  if (!d.complete && !d.incomplete) return ru
    ? "Подзадача не была передана: вызов субагента не подтверждён."
    : "No specialist call was confirmed. The task was not delegated.";
  if (!d.incomplete) return "";
  const parts = [ru
    ? `Подзадачи: завершено: ${d.complete}; без подтверждения завершения: ${d.incomplete}.`
    : `Delegated tasks: ${d.complete} completed; ${d.incomplete} without confirmed completion.`];
  if (d.succeeded || d.failed || d.skipped) parts.push(ru
    ? `Действия в подзадачах: подтверждено: ${d.succeeded}; ошибок: ${d.failed}; не выполнено: ${d.skipped}.`
    : `Specialist actions: ${d.succeeded} confirmed; ${d.failed} failed; ${d.skipped} not executed.`);
  return parts.join(" ");
}
