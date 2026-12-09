---
name: automation-workflows
description: Designing reliable automations, bots, webhooks, cron jobs, and multi-step integrations.
source: IGseek workflows skill (MIT)
license: MIT
---

# Automation & Reliable Workflows

## Reliability Checklist
- **Idempotency**: design every job/webhook so duplicate triggers or retries never duplicate charges, emails, or DB records (use idempotency keys or unique constraints).
- **Timeouts & Retries**: bound every network call with explicit timeouts; retry only transient errors (`429`, `502`, `503`, `504`) with backoff.
- **Safe Side Effects**: before irreversible external actions (sending emails/messages, deleting records, spending paid API credits), support dry-run or explicit confirmation and rate limits.
- **Observability**: log structured start/end/error events with correlation IDs and never swallow failures silently.
- **Minimal Moving Parts**: prefer clean webhook/queue flows and stateless workers over fragile stateful polling loops.
