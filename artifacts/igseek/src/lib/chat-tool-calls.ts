import { randomUUID } from "node:crypto";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

type Fragment = {
  index?: number;
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: unknown };
};
export type ProviderMessage = {
  tool_calls?: Fragment[];
  function_call?: Fragment["function"];
};

const MAX_ARGUMENT_CHARS = 1_000_000;
const MAX_CALLS = 16;

// One accumulator per completion. A gateway can send parallel deltas followed
// by an authoritative message snapshot, or just a JSON (non-streaming) message.
export class ToolCallStream {
  private parts = new Map<number, ToolCall>();
  private invalid = false;
  get size() {
    return this.parts.size;
  }
  get failed() {
    return this.invalid;
  }

  push(message: ProviderMessage | undefined, snapshot = false) {
    if (!message || this.invalid) return;
    const calls: Fragment[] | undefined =
      message.tool_calls ?? (message.function_call ? [{ index: 0, function: message.function_call }] : undefined);
    if (!calls?.length) return;
    if (!Array.isArray(calls) || calls.length > MAX_CALLS) {
      this.invalid = true;
      return;
    }
    if (snapshot) this.parts.clear();
    for (const [position, part] of calls.entries()) {
      if (!part || (part.type && part.type !== "function")) {
        this.invalid = true;
        return;
      }
      const known = part.id && [...this.parts.entries()].find(([, v]) => v.id === part.id);
      // Some gateways omit index and stream one call at a time with an id.
      const index =
        part.index ?? (known ? known[0] : part.id && this.parts.get(position)?.id ? this.parts.size : position);
      if (!Number.isInteger(index) || index < 0 || index >= MAX_CALLS || (known && known[0] !== index)) {
        this.invalid = true;
        return;
      }
      const call: ToolCall = this.parts.get(index) ?? {
        id: "",
        type: "function",
        function: { name: "", arguments: "" },
      };
      if (part.id) {
        if (typeof part.id !== "string" || part.id.length > 200 || (call.id && call.id !== part.id)) {
          this.invalid = true;
          return;
        }
        call.id = part.id;
      }
      const name = part.function?.name;
      if (name) {
        if (typeof name !== "string") {
          this.invalid = true;
          return;
        }
        call.function.name = name.startsWith(call.function.name) ? name : call.function.name + name;
      }
      const args = part.function?.arguments;
      if (typeof args === "string" && args) {
        const previous = call.function.arguments;
        // A cumulative object replaces its prefix. Never deduplicate arbitrary
        // repeated text fragments inside a file or a quoted argument.
        call.function.arguments =
          previous && /^\s*\{/.test(args) && args.startsWith(previous) ? args : previous + args;
      } else if (args != null && typeof args !== "string") {
        call.function.arguments = JSON.stringify(args);
      }
      if (call.function.arguments.length > MAX_ARGUMENT_CHARS || call.function.name.length > 128) {
        this.invalid = true;
        return;
      }
      this.parts.set(index, call);
    }
  }

  finish(reason?: string | null): ToolCall[] {
    if (this.invalid || (reason && !["stop", "function_call", "tool_calls"].includes(reason))) return [];
    return [...this.parts.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, call]) => ({
        ...call,
        id: call.id || "call_" + randomUUID(),
      }));
  }
}
