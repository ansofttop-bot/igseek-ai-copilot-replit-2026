# Global stability and chat review

Branch: fix/global-stability-security. Production main is not changed by this PR.

## Audit remediation

| ID | Change |
|---|---|
| C01 | Local model download managers and directories scoped by authenticated UID. Existing shared files are not assigned to a user automatically. |
| C02 | Resolve public DNS and pin the selected IP in the real HTTP/TLS connection; reject reserved IPs and unsafe redirects. |
| C03 | Job-specific signed, expiring video playback proof; old unsigned links require regeneration. Possession of a signed link permits playback, by design. |
| C04 | Confirm cloud deletion, report errors, retain local copy until remote confirmation. |
| C05 | PostgreSQL atomic reservations/refunds for image quota; serverless generation fails closed without durable quota storage. |
| M01 | Await sync fallback and expose persistence/deletion failure rather than unconditional success. |
| M02 | Verify ranges, size, metadata and checksum before publishing model files. |
| M03 | PostgreSQL idempotency claims and stored responses; ambiguous in-flight execution is not automatically repeated. |
| M04 | Auth required for AI-backed code video; guest deterministic template path preserved. |
| M05 | Incremental SSE parser, explicit completion, timeout, partial output warning, no incomplete engine file application. |
| M06–07 | Strict sync mutation schemas and stable document ID validation. |
| M08 | HEAD verification of uploaded objects before ready; pending files excluded from ready listing and download. |
| M09 | Reuse the locked PostgreSQL connection for nested assistant operations and AI quota. |
| M10 | Scheduler no longer capped at 500; bounded retry before delivery; ambiguous push is not automatically resent. |
| M11 | Landing module CTA routes to correct workspace. |
| M12 | Vercel routes use live TypeScript exports instead of stale bundled handlers. |
| m01–03 | Remove duplicate return, unify skill catalog loader, provide Vite defaults. |

## Additional chat changes

- Empty model replies use bounded retries and a non-streaming completion fallback; reasoning is not substituted for the final answer.
- Parse UTF-8 SSE across arbitrary chunk boundaries, respect completion, normalize known model control markers and malformed heading/emphasis syntax outside code.
- Explicit real-photo queries are separate from generation; match subject/title, check image URL and MIME availability, prefer thumbnails, use localized Wikipedia fallback, render structured cards. Arbitrary Markdown images are links, not automatically loaded remote content.
- Account switch guard prevents a mismatched UID from being accepted by cloud auth.

## Deployment and validation notes

- Configure durable PostgreSQL for image quotas/idempotency and a persistent video signing secret (VIDEO_PLAYBACK_SECRET, or existing SUBSCRIPTION_SIGNING_SECRET/SESSION_SECRET). Legacy unsigned video links and shared local model files require manual migration/recreation if needed.
- CI uses test-only secrets and an isolated PostgreSQL instance; never changes production databases. Real provider behavior, live photo availability, browser interaction and deployed Vercel/Replit environment require a smoke test with real credentials. Title matching is not a guarantee of visual correctness; unavailable or uncertain candidates are omitted.
- Existing local-only deployments still need their configured persistent filesystem. Full cross-device conflict resolution and all possible malformed model Markdown are outside the automated guarantees.
