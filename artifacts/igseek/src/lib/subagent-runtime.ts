import {
  getAiKeysApiKey,
  getAiKeysBaseUrl,
  resolveKeyVault24DeepSeekModel,
} from "./deepseek-models";
import {
  runDebianBrowser,
  runDebianFileManager,
  runDebianTerminal,
  type DebianBrowserAction,
  type DebianFileAction,
} from "./debian-agent-runtime";
import { buildEffectiveWorkspacePrompt, type AgentId } from "./system-prompts";
import type { GlobalPromptWorkspace } from "../config/global-system-prompt";

export type SubagentTaskInput = {
  role: string;
  task: string;
  context?: string;
  useDebian?: boolean;
  useWebSearch?: boolean;
  scope: string;
  agent: AgentId;
  workspace: GlobalPromptWorkspace;
  uiModel?: string;
  modelOverride?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export type SubagentTaskResult = {
  ok: boolean;
  subagent_id: string;
  role: string;
  output: string;
  tools_used: string[];
  duration_ms: number;
  error?: string;
};

type SubagentMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: Array<{
        id: string;
        type: "function";
        function: { name: string; arguments: string };
      }>;
    }
  | { role: "tool"; tool_call_id: string; content: string };

const SUBAGENT_DEBIAN_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "debian_terminal",
      description:
        "Execute a real shell command in the writable Debian Linux /workspace environment ($IGSEEK_WORKSPACE, $TMPDIR on ephemeral storage; root / is a read-only OS layer). Returns stdout, stderr, and exitCode.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Shell command to run." },
          cwd: { type: "string", description: "Optional relative path in /workspace." },
          timeout_ms: { type: "number", description: "Optional timeout in ms (1000-25000)." },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "debian_files",
      description:
        "Real Debian Linux file manager for /workspace (list, read, write, append, mkdir, move, copy, delete, stat, search).",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["list", "read", "write", "append", "mkdir", "move", "copy", "delete", "stat", "search"],
          },
          path: { type: "string" },
          destination: { type: "string" },
          content: { type: "string" },
          query: { type: "string" },
          recursive: { type: "boolean" },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "debian_browser",
      description:
        "Real agent web browser (open, follow_link, submit_form, extract, download, back, forward, history, state).",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["open", "follow_link", "submit_form", "extract", "download", "back", "forward", "history", "state"],
          },
          url: { type: "string" },
          link_index: { type: "number" },
          link_text: { type: "string" },
          pattern: { type: "string" },
          filename: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
];

function stripThinkTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function runSubagentWebSearch(query: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const cleanQuery = query.trim().slice(0, 240);
  if (!cleanQuery) return { ok: false, error: "Empty search query" };
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}`;
    const res = await fetch(url, {
      headers: {
        "user-agent":
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "accept-language": "ru,en;q=0.9",
      },
      signal,
    });
    if (!res.ok) return { ok: false, error: `Search HTTP ${res.status}` };
    const html = await res.text();
    const results: Array<{ title: string; snippet: string }> = [];
    const blockRe = /<a[^>]+class="result__a"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = blockRe.exec(html)) && results.length < 5) {
      const title = m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      const snippet = m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      if (title) results.push({ title, snippet });
    }
    return { ok: true, query: cleanQuery, results };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Search failed" };
  }
}

export async function runSubagentTask(input: SubagentTaskInput): Promise<SubagentTaskResult> {
  const startedAt = Date.now();
  const subagentId = `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const role = (input.role || "Specialist Subagent").trim().slice(0, 100);
  const task = (input.task || "").trim().slice(0, 6000);
  const toolsUsed: string[] = [];

  if (!task) {
    return {
      ok: false,
      subagent_id: subagentId,
      role,
      output: "",
      tools_used: toolsUsed,
      duration_ms: Date.now() - startedAt,
      error: "Subagent task cannot be empty.",
    };
  }

  const apiKey = getAiKeysApiKey();
  if (!apiKey) {
    return {
      ok: false,
      subagent_id: subagentId,
      role,
      output: "",
      tools_used: toolsUsed,
      duration_ms: Date.now() - startedAt,
      error: "AI provider key is not configured.",
    };
  }

  const baseUrl = getAiKeysBaseUrl();
  const model = input.modelOverride || resolveKeyVault24DeepSeekModel(input.uiModel || "instinct", false);
  const timeoutMs = Math.max(10_000, Math.min(50_000, input.timeoutMs ?? 42_000));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onParentAbort = () => controller.abort();
  input.signal?.addEventListener("abort", onParentAbort, { once: true });

  try {
    // Hard-bind every subagent to the canonical main system prompt file
    const canonicalRoot = buildEffectiveWorkspacePrompt(input.agent, input.workspace);
    const subagentSystemPrompt = `${canonicalRoot}

/// SUBAGENT EXECUTION CONTRACT ///
You are an autonomous specialist subagent spawned by the main IGseek agent.
- Subagent ID: ${subagentId}
- Assigned Role: ${role}
- Follow the immutable root IGseek system prompt above at all times.
- Complete ONLY the assigned task thoroughly, accurately, and concisely.
- Return concrete deliverables (verified outputs, code, findings, or file paths) ready for the parent agent to integrate.
- Do not spawn further subagents.`;

    const subagentTools: Array<Record<string, unknown>> = [];
    if (input.useDebian) {
      subagentTools.push(...SUBAGENT_DEBIAN_TOOLS);
    }
    if (input.useWebSearch) {
      subagentTools.push({
        type: "function",
        function: {
          name: "web_search",
          description: "Search the web for up-to-date information.",
          parameters: {
            type: "object",
            properties: {
              query: { type: "string", description: "Search query." },
            },
            required: ["query"],
          },
        },
      });
    }

    const userContent = input.context?.trim()
      ? `ASSIGNED TASK:\n${task}\n\nCONTEXT FROM PARENT AGENT:\n${input.context.trim().slice(0, 6000)}`
      : `ASSIGNED TASK:\n${task}`;

    const messages: SubagentMessage[] = [
      { role: "system", content: subagentSystemPrompt },
      { role: "user", content: userContent },
    ];

    const maxRounds = subagentTools.length > 0 ? 4 : 1;
    let finalOutput = "";

    for (let round = 0; round < maxRounds; round++) {
      const bodyBase: Record<string, unknown> = {
        model,
        stream: false,
        max_tokens: 4096,
        temperature: 0.25,
        messages,
        ...(subagentTools.length > 0 ? { tools: subagentTools, tool_choice: "auto" } : {}),
      };

      let resp = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ ...bodyBase, reasoning_effort: "low" }),
        signal: controller.signal,
      });

      if (resp.status === 400) {
        resp = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(bodyBase),
          signal: controller.signal,
        });
      }

      if (!resp.ok) {
        const errText = await resp.text().catch(() => "");
        return {
          ok: false,
          subagent_id: subagentId,
          role,
          output: finalOutput,
          tools_used: toolsUsed,
          duration_ms: Date.now() - startedAt,
          error: `Subagent upstream error HTTP ${resp.status}${errText ? `: ${errText.slice(0, 160)}` : ""}`,
        };
      }

      const data = (await resp.json()) as {
        choices?: Array<{
          message?: {
            content?: string | null;
            tool_calls?: Array<{
              id: string;
              type: "function";
              function: { name: string; arguments: string };
            }>;
          };
        }>;
      };
      const msg = data?.choices?.[0]?.message;
      const content = stripThinkTags(String(msg?.content || ""));
      const toolCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];

      if (content) finalOutput = content;

      if (!toolCalls.length || round === maxRounds - 1) {
        break;
      }

      messages.push({
        role: "assistant",
        content: msg?.content ?? null,
        tool_calls: toolCalls,
      });

      for (const tc of toolCalls.slice(0, 4)) {
        const fnName = tc.function.name;
        const args = parseArgs(tc.function.arguments);
        let toolResult: unknown = { ok: false, error: "unsupported_subagent_tool" };

        try {
          if (fnName === "debian_terminal" && input.useDebian) {
            toolsUsed.push("debian_terminal");
            toolResult = await runDebianTerminal({
              scope: input.scope,
              command: String(args.command || ""),
              cwd: typeof args.cwd === "string" ? args.cwd : undefined,
              timeoutMs: typeof args.timeout_ms === "number" ? args.timeout_ms : 15_000,
            });
          } else if (fnName === "debian_files" && input.useDebian) {
            toolsUsed.push("debian_files");
            toolResult = await runDebianFileManager({
              scope: input.scope,
              action: (args.action || "list") as DebianFileAction,
              path: typeof args.path === "string" ? args.path : undefined,
              destination: typeof args.destination === "string" ? args.destination : undefined,
              content: typeof args.content === "string" ? args.content : undefined,
              query: typeof args.query === "string" ? args.query : undefined,
              recursive: Boolean(args.recursive),
            });
          } else if (fnName === "debian_browser" && input.useDebian) {
            toolsUsed.push("debian_browser");
            toolResult = await runDebianBrowser({
              scope: input.scope,
              action: (args.action || "open") as DebianBrowserAction,
              url: typeof args.url === "string" ? args.url : undefined,
              linkIndex: typeof args.link_index === "number" ? args.link_index : undefined,
              linkText: typeof args.link_text === "string" ? args.link_text : undefined,
              pattern: typeof args.pattern === "string" ? args.pattern : undefined,
              filename: typeof args.filename === "string" ? args.filename : undefined,
            });
          } else if (fnName === "web_search" && input.useWebSearch) {
            toolsUsed.push("web_search");
            toolResult = await runSubagentWebSearch(String(args.query || ""), controller.signal);
          }
        } catch (err) {
          toolResult = { ok: false, error: err instanceof Error ? err.message : "Tool execution failed" };
        }

        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify(toolResult).slice(0, 12_000),
        });
      }
    }

    return {
      ok: true,
      subagent_id: subagentId,
      role,
      output: finalOutput || "(Subagent finished without text output)",
      tools_used: Array.from(new Set(toolsUsed)),
      duration_ms: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      ok: false,
      subagent_id: subagentId,
      role,
      output: "",
      tools_used: Array.from(new Set(toolsUsed)),
      duration_ms: Date.now() - startedAt,
      error: err instanceof Error ? err.message : "Subagent execution failed",
    };
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener("abort", onParentAbort);
  }
}
