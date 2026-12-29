# Kitsun: tabs and a scoped page watch

Signed-in assistant dialogs keep their original private Chromium context between actions and turns, until idle/worker expiry, explicit close or a runtime failure. Switching dialogs does not move tabs, credentials or monitoring history. These commands do not call an AI model:

* «Открой в новой вкладке https://example.com/» keeps the current tab. Up to six tabs share that dialog's browser. Public popups can also appear in the list.
* «Покажи вкладки», «переключись на вкладку 2», «закрой вкладку 2». IDs remain stable. Closing the final tab requires «закрой браузер».
* «Следи за https://example.com/news» starts a single watch after a successful initial read. «Статус мониторинга» shows successful reads, document changes and failures. «Останови мониторинг» cancels timers and in-flight work.
* English equivalents: “open new tab URL”, “list tabs”, “switch to tab 2”, “close tab 2”, “monitor URL”, “monitor status”, “stop monitoring”.

A watch reads one public HTTPS text/HTML/JSON/XML document (up to 512 KiB) without browser cookies, form input, scripts, following redirects, query strings, or fragments. It compares document bytes, not a rendered SPA or a CSS selector. It checks about once a minute, at most ten times for up to ten minutes, only while the browser worker survives. The last result is available on request in the same session: no push, durable background schedule, or notifications after expiry. Model calls and page content cannot start a watch on their own.

## Background checks beyond the Chromium lifetime

“Следи постоянно за https://example.com/news” / “monitor continuously URL” stores one encrypted public target for the signed-in account, bound to that assistant dialog. The server checks approximately every 15 minutes for 24 hours; start again explicitly to renew. “Статус постоянного мониторинга” / “background monitor status” reports completed checks and changes. “Останови постоянный мониторинг” / “stop background monitoring” forgets the target and cancels future checks; an already-running request may finish but its result is discarded. There are no proactive messages or pushes. When expired, canceled or failed the URL and digest are removed.

This option uses the existing Postgres assistant store, SESSION_SECRET and administrator-enabled background scheduler. It does not need Google OAuth, push, an AI key or the owner's login cookie. A persistent server uses its existing scheduler timer. A serverless deployment needs an existing external authenticated call to /api/assistant/cron roughly every minute; no cron, external service, or secret is provisioned here. Until two appropriately spaced recent heartbeats exist it will **not** create a job, and stale scheduler status is reported honestly. A lost tick is not replayed for every missed interval.
