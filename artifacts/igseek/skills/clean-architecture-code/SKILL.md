---
name: clean-architecture-code
description: Production-grade code writing, refactoring, and API architecture with zero placeholders.
source: adapted from obra/superpowers (MIT)
license: MIT
---

# Clean Architecture & Production Code

## Engineering Standards
- Deliver complete, immediately runnable code — zero `// TODO`, zero `...rest of code`, zero mock stubs unless requested.
- Design clear boundaries: validate inputs at the edge, keep business logic pure and small, handle external I/O failures explicitly with timeouts and actionable errors.
- Security by default: never hardcode secrets, use parameterized queries, validate auth/ownership on every mutating endpoint, escape untrusted HTML/Markdown.
- Keep abstractions earned: prefer readable, direct modules over premature class hierarchies.
- Include exact file paths, concise comments only for non-obvious invariants, and note any required env vars or migrations.
