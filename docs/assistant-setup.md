# IGseek Pro personal assistant

## Interface and source build

Open **Assistant** from the workspace menu or visit `/app?tab=assistant`. The two modes share a single workspace:

- **Conversation** holds chat, **Run task** for selected documents, and **Briefing & Autopilot**. The existing `/app?assistant=1` notification link still opens the briefing panel for eligible users.
- **Plans** holds the former Flow board: create or reopen a plan, review its steps, start it yourself, and view progress, logs, and outputs. A plan uses the existing plan quota, confirmation rules, and Pro requirement for Autopilot. **Run task** does not inherit plan tools or permissions.

Legacy `/app?tab=flow` bookmarks and saved navigation cards open **Assistant → Plans** (`/app?tab=assistant&mode=plans`). Existing plan history, Library artifacts, and the `/api/flow` protocol need no migration.

Deploy both the frontend and API from the same commit. The website lives in `artifacts/igseek`. The root-level `src` and `public` copies are outside the current build.

The API build resolves the legacy `_handlers.mjs` import to the current TypeScript server entry. Run `pnpm run vercel-build` for Vercel or `pnpm --filter @workspace/api-server run build` for the persistent API. The compiled handlers are generated automatically.

## Required for interactive AI

- Store `AIKEYS_API_KEY` and the matching `AIKEYS_BASE_URL` in server secrets. Legacy setups can use `KEYVAULT24_API_KEY` and `KEYVAULT24_BASE_URL`. An explicit `AIKEYS_BASE_URL` has priority. Keep secrets out of client builds.
- Set `DATABASE_URL` or `POSTGRES_URL` for PostgreSQL, with permission to initialize the assistant and quota tables. Keep `SESSION_SECRET` and `SUBSCRIPTION_SIGNING_SECRET` stable across instances.
- Sign in with a verified Firebase account and activate/sync Pro.
- Connect the same Google account from the assistant. Existing online Google authorization works for manual use; it does not grant offline access.
- Enable Gmail API, Calendar API and Tasks API in the Google project. Authorize the application's actual domain in Firebase.
- If the AI key or PostgreSQL is missing, a verified Pro user can still view available Google sources in Briefing and Inbox. Preview mode skips AI analysis and offers no plan execution. Database-dependent operations stay disabled when storage is unavailable.

## Device permissions and images

Use HTTPS and allow microphone and camera for the site. Start Wave, tap dictation, or select Camera to trigger the corresponding request. The **Allow** action on the notification card or in Settings requests browser permission. Previously blocked permissions may need resetting in the browser or device settings. Test the microphone and an immediate notification in Settings. For transcription when Web Speech is unavailable, configure `GROQ_API_KEY` or `GEMINI_API_KEY` and sign in.

Foreground reminders and workspace polling run while the app is open. Closed-tab assistant briefings require the separate setup below. A successful foreground notification does not verify the background subscription.

Photo search uses Wikipedia, Commons and web results. For generation, configure an image-capable model provider. `POLLINATIONS_API_KEY` optionally enables a text-to-image fallback. Reference edits require the primary provider. On serverless hosts, choose a durable quota store. The first configured store in this list takes precedence.

1. Direct PostgreSQL also supports assistant plans and background delivery.
2. For Supabase REST, run [image-quota-supabase.sql](../scripts/image-quota-supabase.sql) once and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SECRET_KEY` on the server.
3. For Redis REST, use `KV_REST_API_URL` with `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` with `UPSTASH_REDIS_REST_TOKEN`. The REST endpoint must support GET and EVAL.

REST options cover image quotas only. A failed quota check stops generation before provider billing. Avoid switching stores without preserving existing usage.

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
| `ASSISTANT_BACKGROUND_ENABLED` | Set to `true` once the scheduler is configured |
| `CRON_SECRET` | Serverless only. Use a random secret shared with your scheduler |
| `ASSISTANT_SERVICE_WORKER_PATH` | Optional same-origin service-worker URL; default `/sw.js` |
| `ASSISTANT_APP_PATH` | Optional same-origin path opened by notifications; default `/app?assistant=1` |

Register the exact deployed callback URL. The persistent API starts its own one-minute timer. For Vercel, configure a scheduled GET to `/api/assistant/cron` every few minutes with the header `Authorization: Bearer <CRON_SECRET>`. Allow enough execution time for the configured workload. The endpoint alone does not schedule delivery. Verify an authenticated invocation, a rejected unauthenticated request and the delivery record.

Then, for each user:

1. Open assistant settings and grant background Google access. Grant all requested scopes.
2. Enable Web Push on the target browser/device.
3. Choose an IANA timezone, local delivery time and enable delivery.
4. Check readiness status and the last delivery/error. Notifications contain only a generic message, not email or calendar content.

Refresh tokens and Web Push subscription data are AES-256-GCM encrypted with user-bound authenticated data. OAuth uses PKCE, a one-time ten-minute state and verified account matching. Gmail restricted scopes may require Google verification for public use. Revoked credentials require reconnection.

## Execution and persistence

The new table `igseek_assistant_records` is created additively at first authenticated use or background startup, with a matching Drizzle declaration. No existing data is migrated or deleted.

Plans and user settings persist in PostgreSQL. Every query is owner-scoped. Google tokens do not enter plan responses. AI has a durable 100-operation daily cap per account; requests also have an in-process per-account rate limit.

Save/review a plan before confirming execution. The final confirmation is tied to the exact saved steps and result statuses shown on screen. If another device edits or runs the plan, refresh and review it again. Previously saved plans need no migration; clients opened before a matching API update must reload before executing. Google writes happen only in the explicit execute operation, never during plan generation. Dependencies run in order. A durable `running` claim precedes each Google write. If the process crashes or a write has an ambiguous response, the step requires manual inspection instead of automatic replay. Explicit rejections can be retried; completed steps are skipped. Calendar creations also use a deterministic event ID.

### Inline Workspace cards in Assistant chat

Chat cards are separate from saved Pro plans. A calendar creation must show a title, start, end and time zone; a task creation must have a title. Incomplete proposals cannot be confirmed. Connecting Google does not confirm the proposed write.

Confirming a write submits that card once. A session-scoped receipt prevents a second submission from the same card after a double-click or reload of that tab. A definite rejection (for example 429) permits a manual retry; if the request outcome is unknown, check Google before creating another request. Read-only cards can still be refreshed. These local receipts contain no payload or credentials and are not an across-device idempotency guarantee.

The reminder step creates a Google Calendar event with a zero-minute popup reminder. It does not promise Android AlarmManager or an independent IGseek timer.

Briefings analyze today's primary-calendar events, up to ten task lists, and twenty latest inbox previews. Large or unavailable sources are explicitly reported; full email bodies are not silently assumed. Calendar overlap detection is deterministic. Source text is untrusted input, never an instruction to execute or change recipients.

Background generation is once per local calendar date at or after the configured time; missed scheduled times are caught up on the same day when the worker resumes. Failures before sending may be retried up to three total attempts, at least 15 minutes apart. An ambiguous send is never automatically repeated.

## Verification

Run:

```sh
pnpm run typecheck
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/igseek run test:assistant
```

Optional browser regression tests exercise the real `/app` route using local Assistant fixtures. They require Playwright and its Chromium browser, but do not require provider credentials; the runner blocks outgoing requests. For an isolated installation, from the repository root:

```sh
browser_tools=$(mktemp -d)
npm install --prefix "$browser_tools" playwright@1.62.1
"$browser_tools/node_modules/.bin/playwright" install chromium
NODE_PATH="$browser_tools/node_modules" node --test artifacts/igseek/tests/browser/assistant-panel.mjs
```

An optional real-provider smoke pass uses only synthetic Google fixtures and performs no Google mutations:

```sh
pnpm --filter @workspace/igseek run test:assistant --live
```

It requires the configured AI provider and PostgreSQL. Real requests may consume provider credit. It does not verify actual Google access or closed-tab delivery.

## Android WebView

The assistant is available in the APK drawer and in Settings, as well as in the browser. APK mode does not disable its rendering or its `?assistant=1` entry.

The panel is layered above the native-style dock and accounts for safe-area insets. Devices without Web Push show an explicit limitation instead of offering a broken notification subscription.

The APK loads its configured remote website. Its host must forward media requests and handle Android runtime permissions. When a WebView lacks Web Push or Google login support, use a supported external browser or PWA. A website update alone cannot add native Android permissions. Deploy the updated frontend **and** `/api/assistant` to that website before expecting installed APKs to receive these changes. The archived wrapper sources use a Vercel URL; verify the URL used by the installed build before changing hosting or rebuilding the APK.

Real Google sends and closed-tab delivery need configured credentials, a test account and explicit safe test data. Do not bypass authentication to make a screenshot pass.

## Run task: file workflows

In **Assistant → Conversation**, choose **Run task**, set a measurable goal and select one to three local files. For an example, use the built-in sales CSV: the task summarizes its numeric columns, finds lines containing the word renewal, and returns a downloadable Markdown report.

The planner receives the goal and only the filenames/formats; the service's bounded executor reads the selected excerpts in memory to perform steps. Supported steps are text statistics, numeric CSV/TSV summaries, literal line matches, and exact normalized line comparisons. A final report is offered only after a validated plan runs and the result is checked. Stop or close the dialog to cancel. A failed, incomplete, or unsupported task does not produce a verified report. These runs are not background jobs; they do not send messages, operate other accounts, browse the web, run commands, or persist input/output in chat history.

To test after the production build: `node --test artifacts/igseek/tests/workspace-task-dispatch.mjs`, and `python artifacts/igseek/tests/browser/assistant_task.py --real-dispatch --chromium /path/to/chromium`. The latter runs through the built UI and shipped API with only the planner model stubbed.
