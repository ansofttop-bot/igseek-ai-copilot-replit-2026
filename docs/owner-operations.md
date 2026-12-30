# Owner operations: actual service controls
This section is separate from the co-owner cabinet and subscriptions. It has
no shell, Vercel API token, arbitrary release command, provider credential
access, or access to Firebase grants. It controls only the explicitly
supported application features listed by the server.

Deployment prerequisites (not applied automatically):
1. Provision the private owner account and select the owner PostgreSQL storage
   according to the owner foundation instructions. Use the same DB for both.
2. Run `artifacts/igseek/db/owner-operations.sql` as the trusted DB storage role.
   It creates a private singleton configuration and append-only application
   event history. Initial settings permit all existing features; re-running the
   migration preserves them.
3. After the owner foundation is ready, explicitly configure
   `IGSEEK_OWNER_ENABLED=true` and `IGSEEK_OWNER_OPERATIONS_ENABLED=1`.
   Both are required. No runtime gate makes a database request while disabled.
   Rollback to an unconfigured gate is a deployment operation for the trusted
   operator, not an app API.
4. Verify the owner operations endpoint with the verified owner account. Do not
   activate maintenance, pause, or model/feature toggles as a smoke test against
   a production app. Run all toggle tests against disposable storage.

Each settings change requires a preview, a separate explicit confirmation,
and the exact expected revision. The foundation handles one-use claims and
audit; the configuration CAS and event insert occur within the same SQL
transaction. The Restore action restores only the immediately prior persisted
configuration, not a deployment rollback. It too requires a preview and CAS.
An old action is never replayed into a new config.

Scope:
- Maintenance blocks new server API writes (non-GET/HEAD/OPTIONS), the
  side-effecting assistant cron/OAuth callbacks, and new assistant background
  ticks. Owner recovery and health remain available. Existing in-flight work
  may finish. This does **not** disable client-direct Firebase/offline writes
  or external services, and some server GET endpoints update incidental
  account/metrics state. It is not a storage-wide or hosting maintenance lock.
- Pause blocks new AIKeys text-completion transport calls, including retries,
  internal agents and the assistant. It does not disable independent image,
  video, speech or other providers.
- Model toggles are the actual allowlisted provider IDs, checked immediately
  before each text completion (not presentation-only flags).
- Feature toggles block the six supported server generation entry points:
  Chat, Video generation, Wave server TTS, Playbook, Assistant reference and
  AIR revision. Existing video status/watch and browser-local TTS can keep
  working; Chat and Video overlapping entry paths are both checked.
- The configured runtime gate fails closed for protected requests on storage
  outage, but never blocks health or owner recovery.
- Deployment metadata shows the current running Vercel instance if Vercel
  supplies its Git/deployment environment metadata. No deployment history or
  rollback claim is fabricated. Provider configuration is not proof of
  upstream availability. The monitor reports recent actual HTTP-header
  outcomes (last 15 minutes, current instance only) for supported text models;
  no secret, user prompt, response body, external health test or paid call.
  A fresh instance can have no observations. The owner UI can refresh this
  endpoint, but it does not represent global telemetry.

The API reports unsupported real provider switching and deployment rollback in
`controls.providerSwitch` and `controls.deploymentRollback`, each with
`available:false` and a machine-readable reason. Current text providers resolve
to the one AIKeys adapter; no second independently configured provider is
available. No scoped infrastructure integration is provisioned. Neither
operation accepts client input or supplies a decorative success response.
