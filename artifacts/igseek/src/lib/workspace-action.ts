const actions = {
  calendar: ["list", "check_free_busy", "create", "update", "delete"],
  tasks: ["list", "create", "update", "delete", "complete"],
  gmail: ["list", "search", "read", "trash", "delete", "send"],
};

export function validateWorkspaceAction(kind: keyof typeof actions, action: string, id?: string, to?: string) {
  if (!actions[kind]?.includes(action)) throw new Error("Unsupported Workspace action");
  if (["update", "complete", "delete", "read", "trash"].includes(action) &&
      (typeof id !== "string" || !id.trim() || id.startsWith("local_"))) {
    throw new Error("Google ID required / Укажите ID объекта Google");
  }
  if (action === "send" && !to?.trim()) throw new Error("Recipient required / Укажите получателя");
}

export function busySlots(result: any): {start: string; end: string}[] {
  const calendar = result?.calendars?.primary;
  if (calendar?.errors?.length || !Array.isArray(calendar?.busy)) throw new Error("Calendar availability unavailable");
  return calendar.busy;
}

/** The provider explicitly rejected this HTTP write. Network failures have no such status. */
export class WorkspaceHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
