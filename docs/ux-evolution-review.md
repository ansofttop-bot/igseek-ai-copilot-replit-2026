# IGseek UX evolution — review and acceptance

Branch: `ux/igseek-evolution-2026`. Base: `8a944ddf893dcb295809246a5f665d862160014d`.
No production deployment, merge or database migration is part of this change.

## Before / after
- Landing: competing decorative effects → scoped shaders, concise positioning, explicit demo CTA, pause/next example, feature bento, legal footer and opt-in trailer.
- Workspace: global pointer effects and decorative fog → calmer workspace, existing theme/accent settings, consolidated token layer, focus rings, consistent composer styling and keyboard composition guards.
- Navigation: existing sidebar and APK dock retained; quick actions, searchable command palette, dismissible contextual onboarding and one per-user pinned tool.
- Skills: searchable live catalog on both runtimes, explicit request chip, project-map details, server-owned context, offline catalog marked as unverified. A requested skill is not a claim of model execution.
- Images: keyboard-operable tiles, visible source, thumbnail fallback, preview dialog with retry and focus restoration.
- Wave: permission failure recovery, authenticated chat call, actual track mute, stale-session guards, pagehide cleanup, accessible status and translated controls.
- Video: authenticated requests, focus-trapped dialog, status recovery instead of falsely marking failed, non-overlapping polling, capability retry, translated controls.
- API: shared typed JSON/HTTP errors, rate-limit and provider-quota distinction, no blind replay of chat POSTs; existing SSE streaming and backend contracts preserved.
- Android: visualViewport keyboard adjustment for APK runtime; native wrapper remains unchanged and needs real-device validation.
- Library / memory: shared empty/error state, clearing filters, retry on failed memory fetch.

## Verification
Six dependency-free tests in `artifacts/igseek/tests/ux-regression.test.ts` were executed using Node 22 on byte-identical copies of the committed files (Git blob hashes verified). All six passed. This does **not** substitute for typecheck, build, browser or device tests.

Run:
```sh
pnpm install --frozen-lockfile
pnpm run typecheck
PORT=5173 BASE_PATH=/ pnpm --filter @workspace/igseek run build
pnpm --filter @workspace/igseek run test:ux
pnpm --filter @workspace/igseek run test:assistant
pnpm --filter @workspace/scripts exec tsx --test ../artifacts/igseek/tests/app-features.test.ts
```

## Manual release gate (unchecked until actually verified)
- [ ] Landing: 320/375/768/1024/1440 widths; theme, translations, demo, trailer and CTA.
- [ ] Existing and new accounts: Firebase login/register/reset, OAuth callback, logout, guest and account isolation.
- [ ] Chat: send/stop/regenerate/edit, attachments, images, streaming, quota, network failure and no duplicate mutation.
- [ ] Engine / Flow: open existing projects, create/preview/export, preserve library and history.
- [ ] Skills: list/detail on Vercel and Replit, select/remove marker, project-map context actually reaches model, offline fallback.
- [ ] Wave: permission denied / granted, mute, unmute, text fallback, interrupt, end, page hide, new call, no lingering microphone.
- [ ] Video: capability retry, code and cloud mode, authenticated generation, recover polling after network loss, valid final status, export.
- [ ] Library, memory, saved, assistant, Gmail, Calendar, Tasks: load, empty, error, retry, existing data and connections.
- [ ] APK on physical Android: soft keyboard, system back, safe areas, dock, OAuth, microphone, file picker, update/cache.
- [ ] Five UI languages and RTL; keyboard focus, contrast and reduced motion.
- [ ] No new console errors; compare performance against baseline (LCP, CLS, INP).
- [ ] Typecheck, build, tests and review completed before merge.

## Rollback
All work is isolated in the review branch. Do not merge until acceptance. To discard, close the draft PR and delete the review branch; main remains unchanged. To selectively undo a change, revert the corresponding commit in the review branch. No schema migration or new runtime dependency was introduced.
