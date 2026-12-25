// A small, pure tool: it computes a schedule; it never creates calendar events or runs model code.
const MAX_JOBS = 8;
const MAX_INPUT = 1_000_000;
const identifier = { type: "string", minLength: 1, maxLength: 32, pattern: "^[^\\s]+$" };
const whole = { type: "integer", minimum: 0, maximum: MAX_INPUT };

export const OPTIMIZE_SCHEDULE_TOOL = {
  type: "function" as const,
  function: {
    name: "optimize_schedule",
    description: "Exactly schedule 1–8 nonpreemptive jobs on ONE resource starting at 0, no idle time. Minimize weighted positive lateness, then makespan, then job-ID order. Uses integer time units, no release times, optionally a fixed setup cost on type changes (none before the first job). Returns a verified order and time/penalty breakdown. Use the actual returned values in the answer, not an estimate. Does not change a calendar.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        jobs: { type: "array", minItems: 1, maxItems: MAX_JOBS, items: {
          type: "object", additionalProperties: false,
          properties: { id: identifier, type: identifier, duration: { ...whole, minimum: 1 }, due: whole,
            weight: { ...whole, description: "Penalty per time unit late. Default 1." } },
          required: ["id", "duration", "due"],
        } },
        setup: { ...whole, description: "Time between different job types; default 0. An omitted job type means the common default type." },
        precedence: { type: "array", maxItems: 56, description: "Ordered pairs [beforeID, afterID].",
          items: { type: "array", minItems: 2, maxItems: 2, items: identifier } },
        candidate: { type: "array", maxItems: MAX_JOBS, items: identifier,
          description: "Optional proposed full order to check against the same constraints and optimum." },
      },
      required: ["jobs"],
    },
  },
};

// A portable, strictly validated schedule model. A candidate is a one-off check,
// not an assumption of the scenario and never part of the stored model.
export type ScheduleScenarioInput = {
  jobs: { id: string; type?: string; duration: number; due: number; weight: number }[];
  setup: number;
  precedence: [string, string][];
};
type Job = { id: string; type: string; duration: number; due: number; weight: number };
type Step = { id: string; setup: number; start: number; end: number; tardiness: number; penalty: number };

function object(value: unknown, keys: string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(k => !keys.includes(k))) throw new Error(`Invalid or unsupported fields in ${label}.`);
  return value as Record<string, unknown>;
}
function integer(value: unknown, label: string, minimum = 0): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > MAX_INPUT)
    throw new Error(`${label} must be an integer from ${minimum} to ${MAX_INPUT}.`);
  return value;
}
function token(value: unknown, label: string): string {
  if (typeof value !== "string" || !value || value.length > 32 || /[\s\p{C}]/u.test(value))
    throw new Error(`${label} must be 1–32 characters without whitespace or control characters.`);
  return value;
}

function solve(raw: unknown) {
  const args = object(raw, ["jobs", "setup", "precedence", "candidate"], "schedule");
  if (!Array.isArray(args.jobs) || !args.jobs.length || args.jobs.length > MAX_JOBS)
    throw new Error(`Provide between 1 and ${MAX_JOBS} jobs.`);
  const jobs: Job[] = args.jobs.map((item, index) => {
    const row = object(item, ["id", "type", "duration", "due", "weight"], `job ${index + 1}`);
    return { id: token(row.id, "id"), type: row.type === undefined ? "" : token(row.type, "type"),
      duration: integer(row.duration, "duration", 1), due: integer(row.due, "due"),
      weight: row.weight === undefined ? 1 : integer(row.weight, "weight") };
  });
  // Sort once; DFS then visits feasible orders in exact, locale-independent UTF-16 lexical order.
  jobs.sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const index = new Map(jobs.map((j,i) => [j.id, i]));
  if (index.size !== jobs.length) throw new Error("Job IDs must be unique.");
  const setup = args.setup === undefined ? 0 : integer(args.setup, "setup");
  const edges = args.precedence === undefined ? [] : args.precedence;
  if (!Array.isArray(edges) || edges.length > 56) throw new Error("Provide up to 56 precedence pairs.");
  const requires = jobs.map(() => 0);
  for (const edge of edges) {
    if (!Array.isArray(edge) || edge.length !== 2 || !index.has(edge[0]) || !index.has(edge[1]) || edge[0] === edge[1])
      throw new Error("Each precedence pair must name two different existing jobs, in before/after order.");
    requires[index.get(edge[1])!] |= 1 << index.get(edge[0])!;
  }
  if (args.candidate !== undefined && (!Array.isArray(args.candidate) || args.candidate.length > MAX_JOBS))
    throw new Error("candidate must be a list of job IDs (at most eight).");

  const setupTime = (prev: number, next: number) => prev >= 0 && jobs[prev].type !== jobs[next].type ? setup : 0;
  let bestPenalty = Infinity, bestFinish = Infinity, feasibleOrders = 0, tiedOrders = 0;
  let bestOrder: number[] = [];
  const path: number[] = [];
  function visit(mask: number, prev: number, time: number, penalty: number) {
    if (path.length === jobs.length) {
      feasibleOrders++;
      if (penalty < bestPenalty || (penalty === bestPenalty && time < bestFinish)) {
        bestPenalty = penalty; bestFinish = time; bestOrder = [...path]; tiedOrders = 1;
      } else if (penalty === bestPenalty && time === bestFinish) {
        tiedOrders++;
      }
      return;
    }
    for (let i=0; i<jobs.length; i++) {
      if ((mask & (1 << i)) || (requires[i] & mask) !== requires[i]) continue;
      const j = jobs[i], end = time + setupTime(prev, i) + j.duration;
      path.push(i);
      visit(mask | (1 << i), i, end, penalty + j.weight * Math.max(0, end - j.due));
      path.pop();
    }
  }
  // At most 8! leaves. With the validated integer limits, all scores are exact JS integers.
  visit(0, -1, 0, 0);
  if (!feasibleOrders) throw new Error("Precedence constraints contain a cycle; no schedule is feasible.");

  function describe(order: number[]) {
    let time = 0, prev = -1, penalty = 0;
    const steps: Step[] = order.map(i => {
      const job = jobs[i], change = setupTime(prev, i), start = time + change;
      time = start + job.duration; prev = i;
      const tardiness = Math.max(0, time - job.due), cost = job.weight * tardiness;
      penalty += cost;
      return { id: job.id, setup: change, start, end: time, tardiness, penalty: cost };
    });
    return { order: steps.map(j => j.id), makespan: time, penalty, steps };
  }
  function checkCandidate(candidate: unknown[]) {
    const indices = candidate.map(id => typeof id === "string" ? index.get(id) : undefined);
    if (indices.length !== jobs.length || new Set(indices).size !== jobs.length || indices.includes(undefined))
      return { valid: false, reason: "Candidate must contain each job exactly once." };
    let completed = 0;
    for (const i of indices as number[]) {
      if ((completed & requires[i]) !== requires[i])
        return { valid: false, reason: `Missing predecessor before ${jobs[i].id}.` };
      completed |= 1 << i;
    }
    const result = describe(indices as number[]);
    return { valid: true, is_selected_optimum: indices.every((id,i) => id === bestOrder[i]),
      penalty_gap: result.penalty - bestPenalty, ...result };
  }
  const input: ScheduleScenarioInput = {
    jobs: jobs.map(({ id, type, duration, due, weight }) => ({
      id, ...(type ? { type } : {}), duration, due, weight,
    })), setup, precedence: edges.map(([before, after]) => [before, after]),
  };
  return {input, receipt: { ok: true as const, optimal: describe(bestOrder), feasible_orders: feasibleOrders,
    tied_on_penalty_and_makespan: tiedOrders,
    ...(Array.isArray(args.candidate) ? { candidate: checkCandidate(args.candidate) } : {}) }};
}

/** Runtime validates the exact same bounds as the model-facing schema. Returns a tool receipt, never throws. */
export function runVerifiedSchedule(args: unknown) {
  try { return solve(args); }
  catch (error) { return { input: null, receipt: { ok: false as const, error: error instanceof Error ? error.message : "Invalid scheduling request." } }; }
}

export function runOptimizeSchedule(args: unknown) {
  return runVerifiedSchedule(args).receipt;
}
