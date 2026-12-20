import { z } from "zod";

export const StepSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(["event", "task", "email", "reminder", "complete_task", "move_event"]),
  title: z.string().min(1).max(300),
  body: z.string().max(10000).default(""),
  to: z.string().max(320).default(""),
  start: z.string().max(80).default(""),
  end: z.string().max(80).default(""),
  due: z.string().max(40).default(""),
  sourceId: z.string().max(512).default(""),
  listId: z.string().max(512).default("@default"),
  threadId: z.string().max(512).default(""),
  dependsOn: z.array(z.string().uuid()).max(12).default([]),
});
export type AssistantStep = z.infer<typeof StepSchema>;
export type StepResult = { state: "done" | "failed" | "uncertain" | "running"; id?: string; url?: string; error?: string };
export type AssistantPlan = { id: string; title: string; steps: AssistantStep[]; results: Record<string, StepResult>; createdAt: string; reviewed?: boolean; reviewRevision?: string };
export type AssistantSource = { id: string; kind: "event" | "task" | "email"; title: string; text: string; url: string; start?: string; end?: string; due?: string; listId?: string; from?: string; threadId?: string; messageId?: string };
export type Briefing = { date: string; summary: string; priorities: Array<{ sourceId: string; reason: string }>; conflicts: Array<{ first: string; second: string }>; sources: AssistantSource[]; generatedAt: string; warnings: string[] };
export type InboxItem = { sourceId: string; priority: "reply" | "important" | "later"; reason: string; summary: string };
export type AssistantSettings = { enabled: boolean; time: string; timezone: string; style: string };
export type AssistantStatus = {
  storageReady: boolean;
  isPro: boolean; aiConfigured: boolean; googleConnected: boolean; offlineConnected: boolean;
  oauthConfigured: boolean; pushConfigured: boolean; pushSubscribed: boolean;
  backgroundReady: boolean; backgroundReason: string; settings: AssistantSettings;
  latestBriefing: Briefing | null; plans: AssistantPlan[]; lastDelivery: string | null; deliveryError: string | null;
};
export const PlanStepsSchema = z.array(StepSchema).min(1).max(12).superRefine((steps, ctx) => {
  const seen = new Set<string>();
  steps.forEach((step, index) => {
    if (seen.has(step.id) || step.dependsOn.some(id => !seen.has(id))) ctx.addIssue({code:"custom", path:[index], message:"Steps need unique IDs and may depend only on earlier steps"});
    seen.add(step.id);
  });
});
