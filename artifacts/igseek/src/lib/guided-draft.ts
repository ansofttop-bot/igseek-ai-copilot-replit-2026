import {
  GUIDED_LIMITS,
  parseGuidedTurn,
  type GuidedStep,
  type GuidedTurn,
} from "./guided-choices";

// The version picker is deliberately absent from the request builder. Only the
// displayed step and what the user typed or selected can shape the next turn.
export function buildGuidedTurn(
  step: GuidedStep,
  answer: string,
  finish: boolean,
  newGoal: string | null,
): GuidedTurn | null {
  if (newGoal !== null) {
    const goal = newGoal.trim();
    if (!goal || goal === step.goal) return null;
    return parseGuidedTurn({ goal, decisions: [], finish: false });
  }
  if (step.final) return null;
  const value = answer.trim();
  if (!value && !finish) return null;
  const decisions = value
    ? [...step.decisions, { question: step.question, answer: value }]
    : step.decisions;
  return parseGuidedTurn({
    goal: step.goal,
    decisions,
    previousDraft: step.draft,
    finish: finish || decisions.length === GUIDED_LIMITS.decisions,
  });
}
