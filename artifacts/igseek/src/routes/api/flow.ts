import crypto from "node:crypto";
import { z } from "zod";
import {
  executeTerminalCommand,
  syncLibraryFilesToDisk,
  listLibraryFilesOnDisk,
  deleteLibraryFileOnDisk,
  renameLibraryFileOnDisk,
} from "../../lib/flow-terminal";
import { planGitHubTurn } from "../../lib/github-planner";
import { planFlowTask, executeFlowStep } from "../../lib/flow-engine";
import { getUserFromToken } from "../../lib/memory-server";
import { resolvedToolPlan, denyTool, flowStepFeature, isGitHubWrite } from "../../lib/direct-tool-access";
import { checkRunQuota } from "../../lib/tool-run-quota-server";
import { canUseTierTool } from "../../lib/tool-tier-policy";
import { sanitizeErrorForUser } from "../../lib/error-sanitizer";

function bearer(request: Request) {
  const h = request.headers.get("authorization") ?? "";
  return h.toLowerCase().startsWith("bearer ") ? h.slice(7) : "";
}

const PlanSchema = z.object({
  action: z.literal("plan"),
  goal: z.string().min(3).max(4000),
  autonomy: z.enum(["assist", "semi-auto", "autopilot"]).default("semi-auto"),
  agent: z.enum(["universal", "coder", "hacker", "mentor", "psy", "creative"]).optional().default("universal"),
  model: z.enum(["instinct", "chat", "f1"]).optional().default("instinct"),
  projectId: z.string().nullable().optional(),
  availableFiles: z
    .array(
      z.object({
        name: z.string(),
        type: z.string().optional(),
      })
    )
    .optional(),
  hasGithub: z.boolean().optional(),
  hasGmail: z.boolean().optional(),
  hasCalendar: z.boolean().optional(),
});

const RunStepSchema = z
  .object({
    action: z.literal("run_step"),
    step: z
      .object({
        id: z.string().optional().default("step_1"),
        title: z.string().optional().default("Step"),
        description: z.string().optional().default(""),
        tool: z.string().optional().default("terminal"),
        toolParams: z.record(z.string(), z.any()).optional().default({}),
        status: z.string().optional().default("pending"),
        requiresApproval: z.boolean().optional().default(false),
      })
      .passthrough(),
    taskContext: z
      .object({
        goal: z.string().optional().default("Autonomous task"),
        autonomy: z.string().optional().default("semi-auto"),
        agent: z.enum(["universal", "coder", "hacker", "mentor", "psy", "creative"]).optional().default("universal"),
        model: z.enum(["instinct", "chat", "f1"]).optional().default("instinct"),
        projectId: z.string().nullable().optional(),
        previousSteps: z
          .array(
            z.object({
              title: z.string(),
              tool: z.string(),
              status: z.string(),
              output: z.string().optional(),
            })
          )
          .optional(),
        availableFiles: z
          .array(
            z.object({
              name: z.string(),
              type: z.string().optional(),
              snippet: z.string().optional(),
            })
          )
          .optional(),
        githubToken: z.never().optional(),
        gmailToken: z.string().optional(),
        calendarToken: z.string().optional(),
      })
      .passthrough(),
  })
  .passthrough();

const TerminalSchema = z.object({
  action: z.literal("terminal"),
  command: z.string().min(1).max(2000),
  cwd: z.string().optional(),
  projectId: z.string().nullable().optional(),
});

const SyncLibrarySchema = z.object({
  action: z.literal("sync_library"),
  projectId: z.string().nullable().optional(),
  files: z.array(
    z.object({
      name: z.string(),
      dataUrl: z.string().optional(),
      content: z.string().optional(),
    })
  ),
});

const ListLibrarySchema = z.object({
  action: z.literal("list_library"),
  projectId: z.string().nullable().optional(),
  includeContent: z.boolean().optional().default(true),
});

const DeleteLibraryFileSchema = z.object({
  action: z.literal("delete_library_file"),
  name: z.string().min(1),
  projectId: z.string().nullable().optional(),
});

const RenameLibraryFileSchema = z.object({
  action: z.literal("rename_library_file"),
  oldName: z.string().min(1).max(260),
  newName: z.string().min(1).max(260),
  projectId: z.string().nullable().optional(),
});

function verifySignedFlowSession(rawHeader: string): string | null {
  const secret = (process.env.SUBSCRIPTION_SIGNING_SECRET || process.env.FLOW_SESSION_SECRET || "").trim();
  if (!secret || Buffer.byteLength(secret, "utf8") < 16) return null;
  const parts = rawHeader.split(".");
  if (parts.length !== 2) return null;
  const [sid, sig] = parts;
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(sid) || !/^[a-f0-9]{32,64}$/i.test(sig)) return null;
  const expected = crypto.createHmac("sha256", secret).update(`flow:${sid}`).digest("hex").slice(0, sig.length);
  const a = Buffer.from(sig.toLowerCase(), "utf8");
  const b = Buffer.from(expected.toLowerCase(), "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return sid;
}

function resolveFlowUserScope(request: Request, authed?: { id: string; isJwt?: boolean } | null): string | null {
  if (authed?.id && authed.isJwt) return `uid_${authed.id}`;
  const sess = (request.headers.get("x-flow-session") ?? "").trim();
  const verifiedSid = verifySignedFlowSession(sess);
  if (verifiedSid) {
    return `sess_${verifiedSid}`;
  }
  return null;
}

export async function handleFlowRequest(request: Request): Promise<Response> {
  const token = bearer(request);
  const authed = token ? await getUserFromToken(token) : null;
  const userScope = resolveFlowUserScope(request, authed);

  if (request.method === "POST") {
    try {
      const body = await request.json();

      if (body.action === "github_turn") {
        if (!authed?.isJwt) return Response.json({ error: "Authentication required" }, {status:401});
        const plan = await resolvedToolPlan(authed, request).catch(() => "free" as const);
        // Only a proposed action is returned. The user's PAT never enters this route.
        try {
          const action = await planGitHubTurn(body, plan !== "free");
          if (isGitHubWrite(action.action) && !canUseTierTool(plan, "github_write")) return denyTool("github_write", true);
          return Response.json(action, {headers:{"Cache-Control":"no-store"}});
        } catch {
          return Response.json({ error: "GitHub planning failed" }, {status:502});
        }
      }

      if (body.action === "terminal") {
        if (!authed || !authed.isJwt) {
          return new Response(JSON.stringify({ error: "Authentication required for terminal execution" }), {
            status: 401,
            headers: { "content-type": "application/json" },
          });
        }
        const parsed = TerminalSchema.parse(body);
        const plan = await resolvedToolPlan(authed, request).catch(() => "free" as const);
        if (!canUseTierTool(plan, "debian_terminal")) return denyTool("debian_terminal", true);
        const effectiveScope = userScope || `ephemeral_${Date.now()}`;
        const result = await executeTerminalCommand(parsed.command, {
          cwd: parsed.cwd,
          timeoutMs: plan === "ultra" ? 20_000 : 12_000,
          projectId: parsed.projectId,
          userScope: effectiveScope,
        });
        return new Response(JSON.stringify({ result }), {
          headers: { "content-type": "application/json" },
        });
      }

      if (body.action === "plan") {
        const parsed = PlanSchema.parse(body);
        const accountPlan = await resolvedToolPlan(authed, request).catch(() => "free" as const);
        if (parsed.autonomy === "autopilot" && !canUseTierTool(accountPlan, "advanced_assistant")) return denyTool("advanced_assistant", !!authed?.isJwt);
        const quota = await checkRunQuota(request, authed, accountPlan, "flow");
        if (quota) return quota;
        const plan = await planFlowTask(parsed.goal, parsed.autonomy, {
          projectId: parsed.projectId,
          userScope,
          availableFiles: parsed.availableFiles,
          hasGithub: parsed.hasGithub,
          hasGmail: parsed.hasGmail,
          hasCalendar: parsed.hasCalendar,
          agent: parsed.agent,
          model: parsed.model,
          useFreeModel: accountPlan === "free",
        });
        return new Response(JSON.stringify({ plan }), {
          headers: { "content-type": "application/json" },
        });
      }

      if (body.action === "run_step") {
        if (!authed || !authed.isJwt) {
          return new Response(JSON.stringify({ error: "Authentication required to run flow steps" }), {
            status: 401,
            headers: { "content-type": "application/json" },
          });
        }
        const parsed = RunStepSchema.parse(body);
        const effectiveScope = userScope || `ephemeral_${Date.now()}`;
        const accountPlan = await resolvedToolPlan(authed, request).catch(() => "free" as const);
        const feature = parsed.taskContext.autonomy === "autopilot" ? "advanced_assistant" : flowStepFeature(parsed.step.tool, parsed.step.toolParams.action);
        if (feature && !canUseTierTool(accountPlan, feature)) return denyTool(feature, true);
        const res = await executeFlowStep(parsed.step as any, {
          ...(parsed.taskContext as any),
          resourceTier: accountPlan,
          userScope: effectiveScope,
          useFreeModel: accountPlan === "free",
        });
        return new Response(JSON.stringify({ stepResult: res }), {
          headers: { "content-type": "application/json" },
        });
      }

      if (body.action === "sync_library") {
        const parsed = SyncLibrarySchema.parse(body);
        if (!userScope) {
          return new Response(JSON.stringify({ ok: false, synced: 0, diskFiles: [] }), {
            headers: { "content-type": "application/json" },
          });
        }
        const count = await syncLibraryFilesToDisk(parsed.files, parsed.projectId, userScope);
        const diskFiles = await listLibraryFilesOnDisk(parsed.projectId, false, userScope);
        return new Response(JSON.stringify({ ok: true, synced: count, diskFiles }), {
          headers: { "content-type": "application/json" },
        });
      }

      if (body.action === "list_library") {
        const parsed = ListLibrarySchema.parse(body);
        if (!userScope) {
          return new Response(JSON.stringify({ ok: true, files: [] }), {
            headers: { "content-type": "application/json" },
          });
        }
        const files = await listLibraryFilesOnDisk(parsed.projectId, parsed.includeContent, userScope);
        return new Response(JSON.stringify({ ok: true, files }), {
          headers: { "content-type": "application/json" },
        });
      }

      if (body.action === "delete_library_file") {
        const parsed = DeleteLibraryFileSchema.parse(body);
        if (!userScope) {
          return new Response(JSON.stringify({ ok: false }), {
            headers: { "content-type": "application/json" },
          });
        }
        const deleted = await deleteLibraryFileOnDisk(parsed.name, parsed.projectId, userScope);
        return new Response(JSON.stringify({ ok: deleted }), {
          headers: { "content-type": "application/json" },
        });
      }

      if (body.action === "rename_library_file") {
        const parsed = RenameLibraryFileSchema.parse(body);
        if (!userScope) {
          return new Response(JSON.stringify({ ok: false }), {
            headers: { "content-type": "application/json" },
          });
        }
        const renamed = await renameLibraryFileOnDisk(parsed.oldName, parsed.newName, parsed.projectId, userScope);
        return new Response(JSON.stringify({ ok: renamed }), {
          headers: { "content-type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ error: "Invalid action" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    } catch (err: any) {
      console.error("Flow API error:", err);
      return new Response(JSON.stringify({ error: sanitizeErrorForUser(err?.message, "Assistant plan request failed") }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }
  }

  return new Response("Method not allowed", { status: 405 });
}
