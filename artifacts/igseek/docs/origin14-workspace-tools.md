# Origin 14B V1: private Chat integration

Choose Origin in the normal Chat account/model picker. The API still denies every account outside the existing two verified staff identities. There is no separate chat, background scan, public API, new subscription, training change or automatic fallback to another assistant.

Use the **Tools** button in the composer. Tapping prefills an editable command; only **Send** runs it. One command per request, only on the latest user message. The API does not accept a posted tool list, source URL, UID or workspace override.

| Tool | Example | What it actually does |
|---|---|---|
| My profile | `/profile` or `Покажи мой профиль` | Read approved display name, account role/plan, language/theme and dates on the authenticated account. Does not read credentials or change settings. |
| Saved memory | `/memory расписание` or `Найди в моей памяти расписание` | Look up one literal phrase in the signed-in user's **synchronized** memory. Up to 3 matching excerpts, 240 characters each. Does not include attachments, chat history or internal row identifiers. Notes are treated as untrusted text. Access to an unsynchronized device record is not implied. |
| Personal Library | `/library План.md` or `Прочитай из моей библиотеки План.md` | One exact file name, inline plain text/Markdown/CSV only, up to 900 characters, truncated flag if necessary. Refuses ambiguous names, paths, links, binaries and sensitive-looking files. No downloads/object-store signed URLs or attachments. |
| Unit converter | `/convert 72 km/h to m/s` or `Переведи 1,5 км в м` | Executes IGseek's rational-arithmetic unit converter. |
| Analyze data | `/analyze {"rows":[{"label":"A","previous":10,"current":12}],"metrics":["growth"]}` | Runs IGseek's bounded statistical tool on numbers in the message; no external retrieval. |
| Schedule | `/schedule {"jobs":[{"id":"A","duration":2,"due":3},{"id":"B","duration":1,"due":1}]}` | Computes an order on supplied jobs with IGseek's optimizer. Never writes to a calendar. |

### Model-info card
A short direct “what model are you?” question returns IGseek's own labeled service information without running inference. Only after staff authorization, history checks, safety checks and verification of configured model identity. It makes no claim that the backend is currently online and is not included in throughput measurements. A combined question goes to the verified model. A narrow post-check corrects first-person self-attribution without blocking factual discussion of other models.

## Boundaries, provenance and time

The existing entry point is `POST /api/chat?purpose=origin14-milan`. Each request rechecks the verified role and exact UID, endpoint and checkpoint configuration. Queries use server-derived owner scope. Private sources are read on demand. A down or unsupported storage backend is an explicit unavailable result. The application cannot assert that an entire Library or memory is empty because a query failed to find a match. If measurements are missing, do not claim a live tool run.

The deployed proxy speaks text-only chat completions. IGseek dispatches exactly one allowlisted capability based on an explicit app/user command, then sends the request and a bounded untrusted result as separate JSON fields in the current user turn. No `tools` or native tool-result role is sent to Milan. Tool text is untrusted data; nothing from the model or source is sent back to an executor. Only the server-derived enabled name is given to the system prompt. Plain chat has no source access or extra model round trip. The assistant answer is withheld until model alias, checkpoint response header and content checks have all passed. A server tool badge is displayed separately from the reply and never treated as authority in later requests.

Terminal, browser, phone control, billing, email, calendar writes, arbitrary network calls, in-app Deep Research, Engine and Assistant are **not** wired to this preview. Those require separately approved least-privilege adapters. Setting a model prompt or displaying an icon does not enable them.

The service cannot fit an arbitrary conversation plus workspace results in a finite context. It never silently crops the current user's question in order to fit a tool result. The source excerpts are explicitly bounded. Existing history/window limits remain in place. A full-context request rejected by the upstream must not be retried with another user's data, another model or shortened question. The optional tiny Milan proxy companion preserves context-error status (413) without exposing upstream details. Without that companion, the existing proxy may report generic 503 for context overflow.

## Offline verification and a deployment smoke check

Run `node --test artifacts/igseek/tests/origin14-milan.test.mjs artifacts/igseek/tests/origin14-tool-sources.test.mjs`, then `IGSEEK_TEST_CHROMIUM=/path/to/chromium node --test artifacts/igseek/tests/browser/origin14-milan.mjs`. Bundled route and browser tests use injected services, fixture accounts and no third-party network. SQL adapter tests assert the actual query projections, ownership predicates, parameters and transaction cleanup against recording fixtures. They do not prove a live database contains data.

After a separately authorized deployment, test an authorized account in the normal app with `/convert 72 km/h to m/s` (20 m/s), then a harmless exact-name account-owned text fixture from that account. Test signed-out/non-staff access separately. Record TTFT, total time and whether the receipt appeared; no production timing gain is implied by these fixtures.
