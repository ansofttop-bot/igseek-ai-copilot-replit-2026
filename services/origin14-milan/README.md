# Origin 14B closed team preview (Milan)
Normal chat model selector, not separate lab. The existing Origin V5 endpoint and selection remain unchanged. The new route uses the existing exact two-UID allowlist and current server-authenticated creator/co-owner grants, never a request-supplied UID. The route has no model or provider fallback and permits text-only turns.

Server-only configuration (do not put these in VITE_* variables, the browser, source, or chat):
- `IGSEEK_ORIGIN_LAB_ALLOWED_UIDS`: the existing exactly-two verified account UIDs. Keep unchanged.
- `IGSEEK_ORIGIN14_HOST`: canonical exact public DNS name (or public dotted-decimal IPv4 literal if TLS cert validates for the IP).
- `IGSEEK_ORIGIN14_URL`: exactly `https://<host>/v1/chat/completions`, no custom port/credentials/query/fragment.
- `IGSEEK_ORIGIN14_TOKEN`: unique strong Bearer credential (24–4096 chars, no whitespace).
- `IGSEEK_ORIGIN14_V1_CHECKPOINT`: lowercase 64-hex digest of the canonical base GGUF SHA, adapter SHA and scale; V1 is an experimental fine-tuned preview, not a proven quality upgrade.
- `IGSEEK_ORIGIN14_MAX_TOKENS`: optional integer, default 128, range 16–512. Choose using measured CPU latency.

The former base preview is preserved as an offline rollback, not silently relabeled. Its previous checkpoint is incompatible with the V1 route. The upstream must implement OpenAI-compatible JSON POST at the URL, validate the Bearer token and expected checkpoint, serve the exact `igseek-origin-14b-v1` model alias, and include response header `x-igseek-checkpoint` containing the configured digest. Use signed, publicly trusted TLS; hostname/DNS addresses are checked and pinned, redirects and private/reserved endpoints rejected. No third-party provider fallback. Server sends a fixed application system instruction plus recent plain-text history (max 15 messages, 6000 chars total; last prompt at most 4000 chars). Upstream returns exactly one assistant choice, finish reason stop or length. The latter is explicitly labeled truncated. Status means configuration exists, not live model health.

The route is buffered, not streamed, to verify checkpoint/model/content before displaying text. It uses a 260s bounded inference deadline within the existing Vercel 300s function limit, and propagates incoming abort signals. Short CPU completions may still take a long time. No inference speed or successful live serving is implied by unit fixtures, configuration, or this branch. Before enabling staff testing, verify upstream model identity, actual responses and latency from the deployment environment. Stop/decommission the endpoint or remove its environment variables when the paid trial ends; no silent fallback.
