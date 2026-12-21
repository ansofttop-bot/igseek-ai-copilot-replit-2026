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

Only a plain TXT/Markdown file is supported (maximum 96 KiB of UTF-8).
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
