# Device connector server

The companion connects only to the same IGseek account. The Firebase-authenticated
companion starts a pairing and shows its one-time 8-digit code. Confirm the code
in the signed-in IGseek browser; the browser needs the same Firebase UID.
The code expires in 10 minutes. A confirmed device credential expires after
12 hours and can be revoked sooner. The companion must keep its device token
private: it is not a pairing code, and is never returned by list endpoints.
No device credential is sent in a URL.

`POST /api/device-connector` accepts JSON only and returns JSON (never cached).
Owner calls use `Authorization: Bearer <Firebase ID token>`:
`pair_start`, `pair_confirm`, `device_list`, `device_revoke`,
`task_create`, and `task_list`. Device calls use
`X-IGseek-Device-Token`: `pair_status`, `task_next`, and `task_progress`.
Never send both credentials. An expired or revoked token returns 401.

The original save_text action supports TXT/Markdown (maximum 96 KiB of UTF-8).
The filename is a suggestion, not a path. There is at most one active task
per paired device; it expires in 10 minutes. Opening a task is not approval.
The companion must still ask the person on that device before saving. Terminal
receipts distinguish a reported system write from the person's own confirmation
of a browser download. There is no ability to run code, fetch a URL, upload a
local file, or enumerate device folders.

The server drops active payloads from the task row when finishing or revoking
a task. Expired tasks are undeliverable, and their live payload rows are
cleared during subsequent connector traffic. Receipt metadata is kept for up
to seven days before eligibility for that cleanup; this is not a purge of
infrastructure logs/backups. Pairing codes and device tokens are never stored in
plaintext or put into server logs.

The API requires the existing writable application PostgreSQL and verified
Firebase project. Configure a random `DEVICE_CONNECTOR_CODE_SECRET` (or use
the existing `SESSION_SECRET`); the secret must be consistent across servers.
Pairing fails closed if neither secret is set. Rotating that secret invalidates
pending pairing codes but not already activated device credentials.

The integration tests are safe to run only on a fresh disposable loopback PG
cluster. The fixture accepts only `IGSEEK_CONNECTOR_TEST_PORT` (high port),
`IGSEEK_CONNECTOR_TEST_PASSWORD`, and the test user `igseek_fixture`; it
does not read the app's Postgres configuration. The tests verify creation,
confirmation, owner isolation, revocation, TTL, strict task states, and receipts.

## Typed tasks (protocol v2)

Each newly paired browser advertises `save_text`, `choose_text_files` and
`open_https_link`. A foreground Linux client instead pairs with a declared
subset of `git_status` and `disk_space`. Other task kinds fail closed. Existing
pilot pairings preserve only `save_text`; pair again to get the new capabilities.
The older `task_create` shape without `kind` still means `save_text`.

| Task kind | Create parameters | Completed receipt after local confirmation |
| --- | --- | --- |
| `save_text` | `filename` and `text` | Existing `saved` flow |
| `git_status` | None | `completed`, `terminal_exit`, `result:{output}` |
| `disk_space` | None | `completed`, `terminal_exit`, `result:{output}` |
| `choose_text_files` | None | `completed`, `user_shared`, `result:{files:[{name,size}]}` |
| `open_https_link` | `url` | `completed`, `browser_open_requested`, no result |

Local terminal output is limited to 16 KiB, and must be treated as untrusted
plain text. File inventory shares only the name and size of up to 20 selected
TXT/Markdown files, not paths or file content. Link validation is lexical:
HTTPS with a public-looking hostname, no credentials, query, fragment,
non-default port or IP literals. The server never resolves, fetches or verifies
the destination. “Open requested” doesn't mean the browser loaded the page.

Short results are visible only within the pairing's owning account and expire
ten minutes after completion; an expired result isn't returned even before
traffic-driven data cleanup. Revocation clears pending payloads and recent
results for the revoked device. The pilot migration is transactional and keeps
legacy save rows; don't expose the older backend against a v2 database while
typed tasks or v2 pairings are active.

## Isolated Vercel deployments

Vercel Preview deliberately never falls back to the app's PostgreSQL or
session secret. Set `DEVICE_CONNECTOR_PREVIEW_DATABASE_URL` to a separate,
empty TLS PostgreSQL database and `DEVICE_CONNECTOR_PREVIEW_CODE_SECRET`
to a new random value (scoped to the connector preview branch). Do not use
a connection string belonging to the production database. The usual Firebase
sign-in is still required; no Firebase credentials should be sent to a device.

Vercel Production likewise requires the dedicated `DEVICE_CONNECTOR_DATABASE_URL`
and `DEVICE_CONNECTOR_CODE_SECRET`. It never uses the application’s default pool
or a Preview secret. Until configured, it reports that pairing is unavailable.

## Online-only delivery

A paired device is shown as online only while its receiver is actively
checking for a task. If the receiver is unavailable, the send request fails
with `409 DEVICE_OFFLINE` and there is nothing to retry or deliver later.
An in-flight offer is allowed only a brief window to reach a receiver that
was online when the owner sent it. If that window closes before receipt, the
payload is discarded and reconnecting does not deliver it. A delivered task
still requires its normal local approval and has a separate time limit for the
result. PostgreSQL still stores pairing, brief handoffs, and receipts; there
is no offline backlog.

## Sharing the project's PostgreSQL instance

A production DSN may point at the same PostgreSQL instance as IGseek. Set
`DEVICE_CONNECTOR_DATABASE_URL` only in Vercel Production, as a sensitive
server variable, and use the database provider's direct or session-pooler
URI. The public Supabase URL and anon key do not grant PostgreSQL access.
Never paste a database password or DSN into chat or put it in Git.

Use a dedicated database role that owns the `igseek_connector` schema and
has only the privileges it needs there. A database administrator must create
`igseek_connector` with that role as owner before deploying. The connector
will not create it or fall back to `public`. Do not expose this schema through
the Supabase Data API or grant access to browser roles. The connector does not move or reuse any `public`
tables. Keep the Preview DSN pointed at separate non-production storage.
Redeploy after saving the environment variables.
