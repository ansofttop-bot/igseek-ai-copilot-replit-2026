import { runOptimizeSchedule, runVerifiedSchedule, type ScheduleScenarioInput } from "./optimize-schedule";

export const SCHEDULE_SCENARIO_LANGUAGE = "igseek-schedule-scenario";
export const SCHEDULE_SCENARIO_KIND = "schedule_scenario";
export type { ScheduleScenarioInput };
export type ScheduleScenarioResult = Extract<ReturnType<typeof runOptimizeSchedule>, {ok:true}>["optimal"];
export type ScheduleScenario = {version:1; input:ScheduleScenarioInput; baseline:ScheduleScenarioResult};
const MAX_CONTENT = 16_384;
const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

// No claimed scores/order, display HTML, arbitrary keys, or optional candidate data
// travel in a card. Only the exact inputs of a completed server-side solve do.
// The receiving browser independently computes the baseline using the same solver.
export function runScheduleScenarioTool(raw: unknown, id: string) {
  const {input, receipt} = runVerifiedSchedule(raw);
  if (!input || !receipt.ok || typeof id !== "string" || !id.trim() || id.length > 256)
    return {receipt, artifact:null};
  const content = JSON.stringify({version:1, input});
  if (content.length > MAX_CONTENT) return {receipt, artifact:null};
  return {receipt, artifact: {id, kind:SCHEDULE_SCENARIO_KIND, language:SCHEDULE_SCENARIO_LANGUAGE,
    title:"Scenario Lab", content} as const};
}

export function parseScheduleScenario(content: string): ScheduleScenario | null {
  if (typeof content !== "string" || content.length > MAX_CONTENT) return null;
  try {
    const data: unknown = JSON.parse(content);
    if (!isRecord(data) || data.version !== 1 || Object.keys(data).length !== 2 ||
      !isRecord(data.input) || !Object.hasOwn(data.input, "jobs") ||
      Object.keys(data.input).some(k => !["jobs","setup","precedence"].includes(k))) return null;
    const {input, receipt} = runVerifiedSchedule(data.input);
    if (!input || !receipt.ok) return null;
    const baseline = receipt.optimal;
    // Keep originals immutable even if a future editor accidentally mutates its draft.
    input.jobs.forEach(Object.freeze); input.precedence.forEach(Object.freeze);
    Object.freeze(input.jobs); Object.freeze(input.precedence); Object.freeze(input);
    baseline.steps.forEach(Object.freeze); Object.freeze(baseline.steps); Object.freeze(baseline.order); Object.freeze(baseline);
    return Object.freeze({version:1, input, baseline});
  } catch { return null; }
}

export function solveScheduleVariant(input: unknown) {
  return runOptimizeSchedule(input);
}
