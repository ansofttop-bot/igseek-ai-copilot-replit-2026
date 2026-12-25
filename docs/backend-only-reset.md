# Backend-only maintenance state

The previous visual application has been removed from the active tree and is recoverable from the exact backup branch `backup/pre-interface-reset-2026-12-26`. There is no replacement frontend, blank page, React entry point, stylesheet, SPA route or public UI build. The Vercel output directory contains only `robots.txt` (required as a nonempty output, not a page). Non-API routes have no UI fallback and the legacy standalone server returns 404.

`pnpm run build:backend` / `pnpm run vercel-build` regenerate the existing server handlers from `artifacts/igseek/src/vercel-entry.ts`; `/api/*` routing, server authentication, models, memory, assistant, tools, data and API contracts remain unchanged. The shared nonvisual modules and test fixtures/dependencies are intentionally preserved so a future UI can reuse existing functionality; historical UI-specific tests and references are not runnable without the archived UI. No production runtime was unpaused, and no data migration took place.

## Design candidate branch

This document describes the backend-only **main** branch at the time of the reset. A separately reviewed Goop interface candidate restores the UI under artifacts/igseek, retaining the preserved backend. This branch is not production and does not reopen hosting.
