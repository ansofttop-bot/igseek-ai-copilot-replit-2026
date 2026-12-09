---
name: verification-before-completion
description: Evidence-before-claims discipline before declaring work fixed, tested, or production-ready.
source: https://github.com/obra/superpowers/tree/main/skills/verification-before-completion
license: MIT
---

# Verification Before Completion

**Core Principle:** Evidence before claims, always.

## Rules
- Never claim "works", "fixed", or "tested" based on intuition alone — explicitly distinguish what was verified vs. what still needs runtime verification.
- Check every requirement line by line against the actual code/output.
- For code changes, mentally or actually trace: imports, types, null/empty inputs, error paths, auth/security boundaries, and environment variables.
- When something cannot be verified directly in the current environment, state that plainly and give the exact 1-step check to confirm it.
