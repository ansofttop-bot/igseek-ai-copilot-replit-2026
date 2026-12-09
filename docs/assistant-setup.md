# IGseek Pro personal assistant

## Interface and source build

The web app opens the new assistant from **Помощник Pro** in the existing sidebar. No global styling or APK shell has been changed.

The API build resolves the legacy `_handlers.mjs` import to the current TypeScript server entry, with a server-only TanStack route stub. `pnpm --filter @workspace/api-server run build` now includes current handlers and the assistant; manually editing a generated bundle is unnecessary.

## Required for interactive AI

- Add `APIMIRA_API_KEY` through the project's Secrets interface. Do not put a key in code or chat.
- Sign in with a verified Firebase account and activate/sync Pro.
- Connect the same Google account from the assistant. Existing online Google authorization works for manual use; it does not grant offline access.
- Enable Gmail API, Calendar API and Tasks API in the Google project. Authorize the application's actual domain in Firebase.
- Missing keys, permissions and quota failures produce errors, not sample AI output.
- ApiMira currently rejects `response_format`. The assistant requests JSON in the prompt and validates the returned structure instead.

## Optional closed-tab briefings

Background access needs a separate OAuth authorization-code flow because Firebase's popup does not provide a Google refresh token.

Configure these server values:

| Value | Purpose |
| --- | --- |
| `GOOGLE_CLIENT_ID` | Web OAuth client from the application's Google project |
| `GOOGLE_CLIENT_SECRET` | Add only via Secrets |
| `ASSISTANT_GOOGLE_REDIRECT_URI` | Exact HTTPS URL of `/api/assistant/oauth/callback`, registered on that OAuth client |
| `SESSION_SECRET` | Stable encryption secret; rotating it invalidates stored Google credentials and Web Push keys |
| `ASSISTANT_VAPID_SUBJECT` | Administrator contact URI, `mailto:` or `https:` |
| `ASSISTANT_BACKGROUND_ENABLED` | Set to `true` only on a continuously running server |
| `ASSISTANT_SERVICE_WORKER_PATH` | Optional same-origin service-worker URL; default `/sw.js` |
| `ASSISTANT_APP_PATH` | Optional same-origin path opened by notifications; default `/app?assistant=1` |

The administrator must determine the real published URL; a development URL is not a production callback URL. A runtime that sleeps or is only active during requests will not reliably run the minute-based scheduler. Do not enable or advertise delivery there without a continuously running worker.

Then, for each user:

1. Open assistant settings and grant background Google access. Grant all requested scopes.
2. Enable Web Push on the target browser/device.
3. Choose an IANA timezone, local delivery time and enable delivery.
4. Check readiness status and the last delivery/error. Notifications contain only a generic message, not email or calendar content.

Refresh tokens and Web Push subscription data are AES-256-GCM encrypted with user-bound authenticated data. OAuth uses PKCE, a one-time ten-minute state and verified account matching. Gmail restricted scopes may require Google verification for public use. Revoked credentials require reconnection.

## Execution and persistence

The new table `igseek_assistant_records` is created additively at first authenticated use or background startup, with a matching Drizzle declaration. No existing data is migrated or deleted.

Plans and user settings persist in PostgreSQL. Every query is owner-scoped. Google tokens do not enter plan responses. AI has a durable 100-operation daily cap per account; requests also have an in-process per-account rate limit.

Save/review a plan before confirming execution. Google writes happen only in the explicit execute operation, never during plan generation. Dependencies run in order. A durable `running` claim precedes each Google write. If the process crashes or a write has an ambiguous response, the step requires manual inspection instead of automatic replay. Explicit rejections can be retried; completed steps are skipped. Calendar creations also use a deterministic event ID.

The reminder step creates a Google Calendar event with a zero-minute popup reminder. It does not promise Android AlarmManager or an independent IGseek timer.

Briefings analyze today's primary-calendar events, up to ten task lists, and twenty latest inbox previews. Large or unavailable sources are explicitly reported; full email bodies are not silently assumed. Calendar overlap detection is deterministic. Source text is untrusted input, never an instruction to execute or change recipients.

Background generation is once per local calendar date at or after the configured time; missed scheduled times are caught up on the same day when the worker resumes. A failed delivery is shown in settings; it is not retried repeatedly in a way that could spam the device.

## Verification

Run:

```sh
pnpm run typecheck
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/igseek run test:assistant
```

An optional real-provider smoke pass uses only synthetic Google fixtures and performs no Google mutations:

```sh
pnpm --filter @workspace/igseek run test:assistant --live
```

It requires `APIMIRA_API_KEY` and makes four real AI requests, which may consume provider credit. It does not verify actual Google access or closed-tab delivery.

## Android WebView

The assistant is available in the APK drawer and in Settings, as well as in the browser. APK mode does not disable its rendering or its `?assistant=1` entry.

The panel is layered above the native-style dock and accounts for safe-area insets. Devices without Web Push show an explicit limitation instead of offering a broken notification subscription.

The APK displays its configured remote website, not this workspace automatically. Deploy the updated frontend **and** `/api/assistant` to that website before expecting installed APKs to receive these changes. The archived wrapper sources use a Vercel URL; verify the URL used by the installed build before changing hosting or rebuilding the APK.

Real Google sends and closed-tab delivery need configured credentials, a test account and explicit safe test data. Do not bypass authentication to make a screenshot pass.
