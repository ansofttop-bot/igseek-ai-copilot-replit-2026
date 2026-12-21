export const FOX_FLOW_CACHE_KEY = "igseek:flow_tasks";
export const FOX_FLOW_QUERY_LIMIT = 24;
const ITEM_LIMIT = 6;
const CACHE_CHAR_LIMIT = 4 * 1024 * 1024;
type SavedStatus = "waiting_approval" | "running" | "planning" | "idle" | "completed" | "paused" | "failed";
export type FoxTask = { id: string; title: string; status: SavedStatus; updatedAt: number | null; steps: number; completedSteps: number };
const PRIORITY: Record<SavedStatus, number> = {
  waiting_approval: 0, running: 1, planning: 2, idle: 3, completed: 4, paused: 4, failed: 4,
};

const record = (input: unknown): Record<string, unknown> | null =>
  input !== null && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : null;

function date(value: unknown): number | null {
  if (typeof value !== "string" || value.length > 40) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Keep only the data the dialog displays; ownership is checked for remote and local records. */
export function summarizeFoxFlowTask(uid: string, value: unknown, documentId?: string): FoxTask | null {
  const entry = record(value);
  if (!uid || !entry || entry.userId !== uid || (entry.user_id !== undefined && entry.user_id !== uid)) return null;
  const id = documentId ?? entry.id;
  const status = entry.status;
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id) ||
      typeof status !== "string" || !Object.hasOwn(PRIORITY, status)) return null;
  const steps = Array.isArray(entry.steps) ? entry.steps.slice(0, 100).map(record).filter(x => x !== null) : [];
  const completedSteps = steps.filter(x => x.status === "completed" || x.status === "skipped").length;
  const next = steps.find(x => x.status !== "completed" && x.status !== "skipped");
  const taskStatus = status === "idle" && (next?.status === "waiting_approval" ||
    (entry.autonomy === "assist" && next?.status === "pending" && next.requiresApproval === true)) ? "waiting_approval" : status as SavedStatus;
  const title = typeof entry.title === "string" ? entry.title.slice(0, 200).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, " ").trim() : "";
  return { id, title, status: taskStatus, updatedAt: date(entry.updatedAt) ?? date(entry.createdAt), steps: steps.length, completedSteps };
}

export function readFoxFlowCache(uid: string, value: string | null): FoxTask[] {
  if (!uid || !value || value.length > CACHE_CHAR_LIMIT) return [];
  try {
    const saved: unknown = JSON.parse(value);
    if (!Array.isArray(saved)) return [];
    return saved.map(entry => summarizeFoxFlowTask(uid, entry)).filter(task => task !== null);
  } catch { return []; }
}

export function foxTaskGroups(tasks: readonly FoxTask[], liveTaskId?: string | null) {
  const byRecent = (a: FoxTask, b: FoxTask) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
  const seen = new Set<string>();
  const unique = [...tasks].sort(byRecent).filter(task => {
    if (seen.has(task.id)) return false;
    seen.add(task.id);
    return true;
  });
  const rank = (task: FoxTask) => task.id === liveTaskId ? -1 : PRIORITY[task.status];
  return {
    active: unique.filter(task => rank(task) < 4).sort((a, b) => rank(a) - rank(b) || byRecent(a, b)).slice(0, ITEM_LIMIT),
    recent: unique.filter(task => rank(task) === 4).slice(0, ITEM_LIMIT),
  };
}
