import test from "node:test";
import assert from "node:assert/strict";
import {TEN_YEAR_TERM, LIFETIME_TERM, addSubscriptionTerm, isLifetimeTerm, formatSubscriptionTerm} from "../src/lib/subscription-term.ts";

test("ten years uses calendar anniversaries, including leap years", () => {
  const starts = [["2026-12-29T11:00:00Z", "2036-12-29T11:00:00.000Z"], ["2028-02-29T12:15:00Z", "2038-02-28T12:15:00.000Z"], ["2030-01-30T00:00:00Z", "2040-01-30T00:00:00.000Z"]];
  for (const [start, expected] of starts) assert.equal(new Date(addSubscriptionTerm(Date.parse(start), TEN_YEAR_TERM)).toISOString(), expected);
  assert.equal(addSubscriptionTerm(0, 30), 30 * 86400000);
});
test("ten years never displays as lifetime, including extended terms", () => {
  assert.equal(isLifetimeTerm({durationDays:TEN_YEAR_TERM,lastKeyId:"key_finite"}), false);
  assert.equal(isLifetimeTerm({durationDays:30,lastKeyId:"key_extension"}), false);
  assert.equal(isLifetimeTerm({durationDays:LIFETIME_TERM}), true);
  assert.equal(isLifetimeTerm({lastKeyId:"pro_lifetime"}), true);
  assert.equal(formatSubscriptionTerm(TEN_YEAR_TERM, true), "10 лет");
  assert.equal(formatSubscriptionTerm(TEN_YEAR_TERM, false), "10 years");
  assert.equal(formatSubscriptionTerm(30, true), "30 дн.");
});
