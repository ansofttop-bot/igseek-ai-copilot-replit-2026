import { z } from "zod";
import type { ToolName } from "./tool-activity";

// The provider schema and the server validator come from the same definition.
// Activity-only events (skill/council) are never callable by the model.
const label = z.string().trim().min(1);
const optional = z.string().optional();
const path = label.describe("Workspace path relative to /workspace");
const image = {
  title: label.optional().describe("Short card title"),
  prompt: label
    .max(4000)
    .describe("Faithful English visual description. Keep names, counts, constraints and quoted text."),
  description: optional,
};
const attachment = z.strictObject({
  filename: label,
  source: z.enum(["generated_image", "user_upload", "memory", "library"]).optional(),
  memory_id: optional,
  library_id: optional,
});
const position = z.int().positive().optional();
const define = <S extends z.ZodRawShape>(description: string, shape: S) => ({
  description,
  schema: z.strictObject(shape),
});

export const chatTools = {
  create_artifact: define("Attach a complete text document or code file. Title includes its extension.", {
    title: label,
    language: label,
    content: z.string().min(1),
    description: optional,
  }),
  share_workspace_file: define(
    "Attach an existing UTF-8 TXT, CSV, TSV, Markdown, JSON, JSONL, YAML or LOG file (up to 20 MiB) created in this signed-in Chat turn.",
    { path },
  ),
  share_workspace_zip: define("Attach an existing ZIP (up to 1 MiB) from this user's Chat workspace.", { path }),
  generate_image: define("Create a new picture of the requested subject. Preserve the requested style.", image),
  edit_image: define(
    "Modify the supplied reference picture. Specify the changes and what must stay intact.",
    image,
  ),
  web_search: define("Look up current facts. Cite returned sources.", { query: label.max(500) }),
  find_web_image: define(
    "Find existing photos or diagrams of the exact subject. Retain all identifying attributes.",
    {
      query: label.max(300),
      caption: optional,
    },
  ),
  manage_calendar_event: define(
    "Prepare a Google Calendar review card. Create needs summary and start/end with time zone. Changes require event_id.",
    {
      action: z.enum(["create", "list", "update", "delete", "check_free_busy"]),
      summary: optional,
      description: optional,
      start_time: optional,
      end_time: optional,
      location: optional,
      reminder_minutes: z.int().nonnegative().optional(),
      event_id: optional,
      query: optional,
    },
  ),
  manage_google_task: define("Prepare a Google Tasks review card. Create needs a title. Changes require task_id.", {
    action: z.enum(["create", "list", "complete", "update", "delete"]),
    title: optional,
    notes: optional,
    due: optional,
    task_id: optional,
    task_list_id: optional,
  }),
  manage_gmail: define(
    "Prepare a Gmail review card. Send needs a recipient. Read and trash need message_id. Reference attachments by source and filename.",
    {
      action: z.enum(["list", "read", "send", "search", "trash"]),
      to: optional,
      subject: optional,
      body: optional,
      message_id: optional,
      query: optional,
      attachments: z.array(attachment).max(20).optional(),
    },
  ),
  send_push_notification: define(
    "Pass one notification to the app. Use delay_seconds for relative timers or scheduled_at with time zone for absolute times.",
    {
      title: label.max(80),
      body: label.max(240),
      source: z.enum(["tasks", "calendar", "gmail", "general"]).optional(),
      delay_seconds: z
        .int()
        .min(0)
        .max(14 * 86400)
        .optional(),
      scheduled_at: z.iso.datetime({ offset: true }).optional(),
    },
  ),
  search_and_read_library: define("Read a saved Library item by query, ID or filename.", {
    query: optional,
    library_id: optional,
    filename: optional,
  }),
  translate_file_with_deepseek: define("Read or translate a document from uploads, history, Library or memory.", {
    filename: optional,
    source: z.enum(["auto", "user_upload", "library", "memory"]).optional(),
    library_id: optional,
    memory_id: optional,
    attachment_index: position.describe("1-based index in this message"),
    user_question: optional,
  }),
  search_and_read_memory: define("Look up a saved fact or memory attachment.", {
    query: optional,
    memory_id: optional,
  }),
  manage_memory: define("Manage a durable fact or attachment. For update/delete supply the saved memory_id.", {
    action: z.enum(["save", "update", "delete", "list"]),
    content: optional,
    kind: z
      .enum(["name", "preference", "tech", "project", "goal", "device", "interest", "style", "other"])
      .optional(),
    memory_id: optional,
    attachment_filename: optional,
    library_id: optional,
    library_filename: optional,
  }),
  refuse_unsupported_request: define(
    "Explain a technically unavailable action and suggest a feasible alternative.",
    {
      action: label,
      reason: label,
      alternative: label,
    },
  ),
  suggest_tab_transition: define("Offer navigation when the user asks to open a workspace tab.", {
    target_tab: z.enum(["engine", "flow", "library", "saved"]),
    title: label,
    reason: label,
    suggested_prompt: optional,
  }),
  debian_terminal: define(
    "Run a bounded command for a local computation or transformation in the workspace. Check the exit code.",
    {
      command: label,
      cwd: optional,
      timeout_ms: z.int().min(1000).max(25000).optional(),
    },
  ),
  debian_files: define(
    "Manage workspace files. Supply path for file actions, content for write/append, destination for move/copy, query for search.",
    {
      action: z.enum(["list", "read", "write", "append", "mkdir", "move", "copy", "delete", "stat", "search"]),
      path: path.optional(),
      destination: optional,
      content: optional,
      query: optional,
      recursive: z.boolean().optional(),
      start_line: position,
      end_line: position,
    },
  ),
  debian_browser: define(
    "Navigate a page, extract text, interact with forms or save a download to the workspace. Link and form indices start at 1.",
    {
      action: z.enum(["open", "click", "submit_form", "extract", "download", "back", "status"]),
      url: optional,
      link_index: position,
      link_text: optional,
      form_index: position,
      fields: z.record(z.string(), z.string()).optional(),
      pattern: optional,
      filename: optional,
    },
  ),
  spawn_subagent: define(
    "Delegate a focused subtask to one specialist. Request only tools available in the parent workspace.",
    {
      role: label,
      task: label,
      context: optional,
      use_debian: z.boolean().optional(),
      use_web_search: z.boolean().optional(),
    },
  ),
} satisfies Record<Exclude<ToolName, "skill" | "council">, { description: string; schema: z.ZodObject }>;

export type ChatTool = keyof typeof chatTools;
export type ToolArgs<N extends ChatTool> = z.infer<(typeof chatTools)[N]["schema"]>;
export type ProviderTool = {
  type: "function";
  function: { name: ChatTool; description: string; parameters: Record<string, unknown> };
};

const catalog = new Map<ChatTool, ProviderTool>();
for (const name of Object.keys(chatTools) as ChatTool[]) {
  const { description, schema } = chatTools[name];
  const { $schema, ...parameters } = z.toJSONSchema(schema, { target: "draft-7", io: "input" });
  catalog.set(name, { type: "function", function: { name, description, parameters } });
}

export function toolsFor(...names: (ChatTool | false | undefined)[]): ProviderTool[] {
  return [...new Set(names)].flatMap((name) => (name ? [catalog.get(name)!] : []));
}
