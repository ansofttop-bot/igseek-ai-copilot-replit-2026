# Creator polls and verified aggregates

Owner-reviewed deployment prerequisite: apply **docs/migrations/creator-polls-v1.sql** to the existing PostgreSQL database using the already-authorized server database role. Do not expose `igseek_creator` through client-accessible PostgREST schemas. No startup DDL or fallback local store; a missing migration is a 503, not a fake successful vote.

Configure a stable server-only `IGSEEK_POLL_VOTER_SECRET` (at least 32 UTF-8 bytes) or use existing `SESSION_SECRET`. Never place it in browser/client assets. Do not rotate while an active poll exists; the stored key tag detects a change and pauses voting rather than permitting duplicate votes. A creator may close a paused poll.

* Only a server-verified creator:polls capability can draft, edit, publish, close, see owned polls or their final results. Publication and close require explicit confirmation; publish atomically binds the reviewed title, kind and option list under a row lock. One global published poll can be open at a time.
* A signed-in, non-anonymous account sees a published poll when checking at login. GET does not consume it; explicit skip or one answer persists once per account. A retry or competing device returns the first saved disposition. No user identity is exposed to creators.
* Text answers are classified locally on the server into fixed broad themes. No raw text, transcript, credentials, or personal identifiers are stored. No model or external search call analyzes responses. Display the privacy note before text submission.
* Results are unavailable until close; this prevents repeated tally differencing. Small groups (1–4) suppress choices and/or totals. Free-text summaries only name themes shared by at least five respondents. A poll-specific keyed digest is retained for deduplication and never returned to clients.
* Creator:stats capability only: totals or active users are explicitly unavailable until trustworthy source-wide counts exist. Subscription numbers count actually verified, unexpired PG entitlement proofs only; grants and redeemed keys are included, not payment events, and other backing stores may have additional subscriptions. No profile enumeration or raw identities in API results.

No production data, credentials, external provider, or deployment is needed for unit tests. SQL fixture uses a fresh in-memory PostgreSQL-compatible PGlite instance with the migration applied solely to synthetic rows.
