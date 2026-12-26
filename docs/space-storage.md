# Space: deployment and privacy boundary

Space uses a server-only PostgreSQL connection to the separately linked Space resource. It does not use browser storage or the application's existing chat/account database as a substitute.

## Required configuration

* Configure a trusted PostgreSQL connection for the dedicated resource under one of `SPACE_POSTGRES_URL`, `SPACE_POSTGRES_PRISMA_URL`, `SPACE_DATABASE_URL`, `SPACE_POSTGRES_URL_NON_POOLING`, `SPACE_SUPABASE_DB_URL`, or `SPACE_SUPABASE_POSTGRES_URL`. Values are server-side secrets; never expose or copy them into the frontend. Hosted Supabase and Neon connections require certificate verification.
* Use a database role allowed to create and own the private `igseek_space` schema and its three tables. The API initializes this schema transactionally and verifies ownership, absence of row policies, and absence of access for public/anon/authenticated/service-role grants. Do not expose this schema via a public API, grant third-party access, or disable row-level security.
* Set `IGSEEK_SPACE_MODERATOR_UIDS` to an explicit comma/whitespace-separated list of trusted Firebase account UIDs, or set `IGSEEK_SPACE_MODERATOR_EMAILS` to the exact email addresses of authorized moderators. Email authorization requires a verified email on a non-anonymous, cryptographically verified Firebase ID token. No moderator is automatically appointed. Only approved operators should set these server-side variables.

The isolated storage requirement is intentional. Without a trusted connection or when the private schema checks fail, `GET /api/space?health=1` returns HTTP 503. It must not be made to succeed by using an anon key, a process-local map, or private app account/chat data.

## Verification before availability

1. Confirm `GET /api/space?health=1` returns `{"ok":true,"durable":true}`.
2. Verify guest listing and a deliberately harmless, explicitly consented sample published by a signed-in test user. Confirm the snapshot is visible from a separate guest request, contains only the reviewed text, and disappears after the owner removes it. No samples should remain in the public feed.
3. Verify a generated raster submission appears as **pending**, only its owner and an explicitly configured moderator can open it, and an authorized moderator can approve it or reject/delete it. Remove any test image afterwards.
4. Verify a separate signed-in user cannot delete another user's content, and a guest cannot submit, report or moderate. Verify report quarantine, moderator access, and feed pagination. Rechecking on a separate server instance verifies shared durable storage.

## Data handling

Publication requires signed-in non-anonymous Firebase authorization and explicit confirmation of a bounded snapshot. Unsupported fields, visible private identifiers, and unsafe content are rejected. Only the public summary is returned by list endpoints; encrypted or hashed credentials are not published or fetched. The owner ID remains private. Snapshot sources are never executed on the server. Public apps are inert previews/source, not automatically running third-party JavaScript. No server-fetched image URLs are accepted. Raster images are structurally checked with common metadata removed; this does not classify the content of pixels or certify their origin.

All images and suspicious text or app content are held for manual moderator review. The lexical checks are not a comprehensive moderation system. A pending item is not yet a public publication. The moderator must review content before approving it, including private information and safety concerns. The owner can delete pending, public, and quarantined posts. Any verified non-owner can report a public post; a privacy/harm report quarantines it immediately, while two distinct spam/other reports quarantine it for review. Reports are not public. The moderation queue contains pending and quarantined posts only.

The store enforces 5 publications per user/day, 100 globally/day, at most 30 retained posts per owner, 500 retained posts globally and 100 MiB of snapshot-related content globally. Reports are similarly rate-limited (10 per user/day and 300 globally/day). Daily limits and ownership checks are persisted rather than process-local.

The focused `space-server.test.ts` exercises strict contracts, private-content rejection, real raster fixtures, authorization, moderator authorization, deletion, reporting, and fail-closed storage behavior via injected test fixtures. It does not replace the live durable-storage verification above.
