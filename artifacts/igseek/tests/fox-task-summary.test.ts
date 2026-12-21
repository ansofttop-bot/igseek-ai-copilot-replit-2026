import { strict as assert } from "node:assert";
import test from "node:test";
import { foxTaskGroups, readFoxFlowCache, summarizeFoxFlowTask } from "../src/lib/fox-task-summary.ts";

const uid = "owner-a";
const other = "owner-b";
const flow = (id: string, extra: Record<string,unknown> = {}) => ({
  id, userId: uid, title: `Plan ${id}`, status: "idle", updatedAt: "2026-07-01T10:00:00Z", ...extra,
});

test("accepts only exact owner records, ignores corrupt data and canonicalizes Firestore ids", () => {
  const valid = flow("one", {goal: "unneeded private field", logs: ["not in the card"]});
  const local = JSON.stringify([valid, flow("guest-plan", {userId: "guest"}), flow("other", {userId: other}),
    flow("conflict", {user_id: other}), flow("bad-id/child"), flow("unknown-state", {status:"unknown"}), null]);
  assert.deepEqual(readFoxFlowCache(uid, local), [{id: "one", title: "Plan one", status: "idle", updatedAt: Date.parse(valid.updatedAt), steps: 0, completedSteps: 0}]);
  assert.deepEqual(readFoxFlowCache("", local), []);
  assert.deepEqual(readFoxFlowCache(uid, "{malformed"), []);
  assert.equal(summarizeFoxFlowTask(uid, flow("forged"), "canonical-id")?.id, "canonical-id");
  assert.equal(summarizeFoxFlowTask(uid, flow("forged", {userId: other}), "canonical-id"), null);
});

test("derives waiting only from the actual next protected step and counts completed/skipped steps", () => {
  const steps = [{status:"completed"}, {status:"skipped"}, {status:"pending",requiresApproval:true}];
  const waiting = summarizeFoxFlowTask(uid, flow("waiting", {steps,autonomy:"assist"}));
  assert.equal(waiting?.status, "waiting_approval");
  assert.equal(waiting?.steps, 3);
  assert.equal(waiting?.completedSteps, 2);
  assert.equal(summarizeFoxFlowTask(uid, flow("auto", {steps,autonomy:"autopilot"}))?.status, "idle");
  assert.equal(summarizeFoxFlowTask(uid, flow("failed", {steps,status:"failed",autonomy:"assist"}))?.status, "failed");
});

test("groups working and recent from saved state, promotes only the current live id, limits list", () => {
  const entries = [
    flow("idle"), flow("running",{status:"running"}), flow("waiting",{status:"waiting_approval"}),
    flow("done",{status:"completed"}), flow("paused",{status:"paused",updatedAt:"2026-07-02T10:00:00Z"}),
    flow("failed",{status:"failed",updatedAt:"2026-07-03T10:00:00Z"}),
  ].map(item => summarizeFoxFlowTask(uid, item)!);
  assert.deepEqual(foxTaskGroups(entries).active.map(x => x.id), ["waiting","running","idle"]);
  assert.deepEqual(foxTaskGroups(entries).recent.map(x => x.id), ["failed","paused","done"]);
  assert.equal(foxTaskGroups(entries, "idle").active[0].id, "idle");
  assert.equal(foxTaskGroups(entries, "wrong-account").active.length, 3);
  assert.equal(foxTaskGroups(Array.from({length:24}, (_,i) => summarizeFoxFlowTask(uid, flow(`recent-${i}`,{status:"completed"}))!)).recent.length, 6);
});
