import { chatTools, type ChatTool, type ProviderTool, type ToolArgs } from "./chat-tools";
import type { ToolCall } from "./chat-tool-calls";
import { sanitizeErrorForUser } from "./error-sanitizer";

export type ToolHandlers = {
  [N in ChatTool]: (args: ToolArgs<N>, call: ToolCall) => Promise<object> | object;
};
export type Receipt = Record<string, unknown> & { ok: boolean };
type Report = (name: ChatTool, detail?: string) => (ok: boolean) => void;

function readArgs(raw: string): unknown {
  // Accept one complete JSON object, optionally wrapped in a JSON code fence.
  // Never recover an executable action from surrounding prose or broken JSON.
  const text = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function validateAction(name: ChatTool, args: Record<string, unknown>) {
  const has = (key: string) => typeof args[key] === "string" && Boolean(args[key].trim());
  const action = args.action;
  if (name === "debian_files") {
    if (action !== "list" && action !== "search" && !has("path")) return "path";
    if ((action === "write" || action === "append") && typeof args.content !== "string") return "content";
    if ((action === "move" || action === "copy") && !has("destination")) return "destination";
    if (action === "search" && !has("query")) return "query";
  }
  if (name === "send_push_notification" && args.scheduled_at && args.delay_seconds != null)
    return "choose one schedule";
  if (name === "manage_google_task" && args.due && !Number.isFinite(Date.parse(String(args.due)))) return "due";
  return undefined;
}

export function serializeReceipt(result: Receipt, max = 96_000) {
  const value = JSON.stringify(result);
  if (value.length <= max) return value;
  // Never slice the wire JSON: the model still needs a parseable receipt.
  return JSON.stringify({ ok: result.ok, truncated: true, preview: value.slice(0, Math.floor(max / 2)) });
}

export class ToolSession {
  private ids = new Set<string>();
  private completed = new Set<string>();
  readonly failures = new Map<ChatTool, number>();
  constructor(
    private signal: AbortSignal,
    private report?: Report,
  ) {}

  async run(call: ToolCall, offered: readonly ProviderTool[], handlers: Partial<ToolHandlers>): Promise<Receipt> {
    this.signal.throwIfAborted();
    const name = offered.find((tool) => tool.function.name === call.function.name)?.function.name;
    if (!name || !handlers[name]) return { ok: false, error: "tool_unavailable_for_this_turn" };
    if (this.ids.has(call.id)) return { ok: false, error: "duplicate_tool_call_id" };
    this.ids.add(call.id);
    const parsed = chatTools[name].schema.safeParse(readArgs(call.function.arguments));
    const args = parsed.data;
    const detail = args && "action" in args && name.startsWith("debian_") ? args.action : undefined;
    const finish = this.report?.(name, detail);
    let ok = false;
    try {
      if (!parsed.success) {
        const issues = parsed.error.issues.slice(0, 4).map((i) => ({ field: i.path.join("."), code: i.code }));
        return { ok: false, error: "invalid_tool_arguments", issues };
      }
      const issue = validateAction(name, parsed.data);
      if (issue) return { ok: false, error: "invalid_tool_arguments", field: issue };
      // Zod emits fields in schema order, so reordered keys cannot duplicate
      // cards or writes. Reads and iterative workspace operations may repeat.
      const key = name + JSON.stringify(parsed.data);
      const repeatable =
        name === "web_search" ||
        name.startsWith("search_and_read_") ||
        name === "debian_browser" ||
        (name === "debian_files" && ["list", "read", "search", "stat"].includes(String(detail)));
      if (!repeatable && this.completed.has(key)) return { ok: false, error: "already_executed" };

      // Both the validator and its handler were selected with this exact key.
      const run = handlers[name] as (input: typeof parsed.data, tc: ToolCall) => Promise<object> | object;
      const result = await run(parsed.data, call);
      this.signal.throwIfAborted();
      if (!result || !("ok" in result) || typeof result.ok !== "boolean") {
        return { ok: false, error: "missing_tool_receipt" };
      }
      ok = result.ok;
      if (ok && !repeatable) this.completed.add(key);
      return result as Receipt;
    } catch (error) {
      this.signal.throwIfAborted();
      return { ok: false, error: sanitizeErrorForUser(error, "Tool execution failed") };
    } finally {
      if (!ok) this.failures.set(name, (this.failures.get(name) ?? 0) + 1);
      finish?.(ok);
    }
  }
}
