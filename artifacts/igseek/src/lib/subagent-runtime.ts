import { getAiKeysApiKey, getAiKeysBaseUrl, resolveKeyVault24DeepSeekModel, type UiModel } from "./deepseek-models";
import { ToolCallStream, type ProviderMessage, type ToolCall } from "./chat-tool-calls";
import { toolsFor } from "./chat-tools";
import { ToolSession, serializeReceipt, type ToolHandlers } from "./chat-tool-runtime";
import { workspaceTools } from "./workspace-tools";
import { buildChatToolGuide } from "./chat-tool-guide";
import { searchWebRich } from "./web-search";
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
  uiModel?: UiModel;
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
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

function stripThinkTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

export async function runSubagentTask(input: SubagentTaskInput): Promise<SubagentTaskResult> {
  input.signal?.throwIfAborted();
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

    const subagentTools = toolsFor(
      input.useDebian && "debian_terminal",
      input.useDebian && "debian_files",
      input.useDebian && "debian_browser",
      input.useWebSearch && "web_search",
    );
    const handlers: Partial<ToolHandlers> = {
      ...workspaceTools(input.scope),
      web_search: async ({ query }) => {
        const { hits, groundedSummary } = await searchWebRich(query);
        return { ok: Boolean(hits.length || groundedSummary), results: hits, groundedSummary };
      },
    };
    const session = new ToolSession(controller.signal, (name) => {
      toolsUsed.push(name);
      return () => {};
    });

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
      const offered = round < maxRounds - 1 ? subagentTools : [];
      const bodyBase: Record<string, unknown> = {
        model,
        stream: false,
        max_tokens: 4096,
        temperature: 0.25,
        messages: [messages[0], { role: "system", content: buildChatToolGuide(offered) }, ...messages.slice(1)],
        ...(offered.length ? { tools: offered, tool_choice: "auto" } : {}),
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

      if (resp.status === 400 || resp.status === 422) {
        await resp.body?.cancel().catch(() => {});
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
        choices?: Array<{ finish_reason?: string; message?: ProviderMessage & { content?: string | null } }>;
      };
      const choice = data.choices?.[0];
      const msg = choice?.message;
      const calls = new ToolCallStream();
      calls.push(msg, true);
      const toolCalls = calls.finish(choice?.finish_reason);
      if (
        calls.failed ||
        (choice?.finish_reason && !["stop", "tool_calls", "function_call"].includes(choice.finish_reason))
      ) {
        throw new Error("Incomplete subagent response");
      }
      if (!toolCalls.length) {
        finalOutput = stripThinkTags(String(msg?.content || ""));
        break;
      }
      if (!offered.length) throw new Error("No further tools available to this subagent");
      messages.push({ role: "assistant", content: msg?.content ?? null, tool_calls: toolCalls });
      // A receipt for every id is required, including over-budget calls.
      for (const [index, tc] of toolCalls.entries()) {
        const receipt =
          index < 4 ? await session.run(tc, offered, handlers) : { ok: false, error: "subagent_call_limit" };
        messages.push({ role: "tool", tool_call_id: tc.id, content: serializeReceipt(receipt, 12_000) });
      }
    }

    if (!finalOutput) throw new Error("Subagent returned no answer");
    return {
      ok: true,
      subagent_id: subagentId,
      role,
      output: finalOutput,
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
