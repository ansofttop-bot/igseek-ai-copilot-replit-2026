import { runDebianBrowser, runDebianFileManager, runDebianTerminal } from "./debian-agent-runtime";
import type { ToolHandlers } from "./chat-tool-runtime";

// Chat and delegated agents must agree on browser actions and field names.
export function workspaceTools(scope: string) {
  return {
    debian_terminal: ({ command, cwd, timeout_ms }) =>
      runDebianTerminal({ scope, command, cwd, timeoutMs: timeout_ms }),
    debian_files: ({ start_line, end_line, ...args }) =>
      runDebianFileManager({ ...args, scope, startLine: start_line, endLine: end_line }),
    debian_browser: ({ link_index, link_text, form_index, ...args }) =>
      runDebianBrowser({ ...args, scope, linkIndex: link_index, linkText: link_text, formIndex: form_index }),
  } satisfies Partial<ToolHandlers>;
}
