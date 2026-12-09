---
name: systematic-debugging
description: Root-cause-first debugging process for bugs, test failures, build errors, and unexpected behavior.
source: https://github.com/obra/superpowers/tree/main/skills/systematic-debugging
license: MIT
---

# Systematic Debugging

**Iron Law:** NO fixes without root-cause investigation first. Patching symptoms creates regressions.

## Four Phases
1. **Root Cause Investigation**
   - Read the exact error message, HTTP status, and full stack trace carefully.
   - Trace the data flow backward to where the bad value or failed state originates.
   - In multi-layer systems (UI → API → DB/External), isolate WHICH boundary fails before changing code.
2. **Pattern Analysis**
   - Compare against working code in the same codebase; list every difference (headers, auth, env vars, schema, edge runtime vs node).
3. **Single Hypothesis & Minimal Test**
   - State one specific hypothesis ("X fails because Y").
   - Make the smallest targeted change to address that root cause — do not bundle unrelated refactors.
4. **Verification & Architecture Check**
   - Verify the exact failing path now passes without breaking neighbors.
   - If 2–3 targeted fixes fail, stop patching and question the underlying architecture.
