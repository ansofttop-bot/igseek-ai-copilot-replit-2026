# IGseek candidate: usability and release checks

The reference is the [Goop Linear-style UI Kit](https://www.figma.com/community/file/1707078538037983611/linear-style-theme-design-system-ui-kit-for-figma-goop) by Goop.so and Jordy Arnoldussen, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The implementation adapts its typography, neutral surfaces, control states and list hierarchy to IGseek, not to the Linear product. The fox, user-selected accent, routes and service integrations belong to the IGseek product. The public About page links both the source and the license.

## Local checks (no provider credentials)

From `artifacts/igseek`, build the static bundle first, then run
`node --test tests/browser/linear-public-account.mjs tests/browser/guest-animation.mjs tests/browser/public-landing.mjs`.
Set `IGSEEK_TEST_CHROMIUM` to an installed Chromium binary if needed. The suites use disposable browser contexts, intercept external requests and do not send messages or mutate accounts. Do not treat mocked receipts or a visible provider button as live authentication.

- Guest sign-in: landing appears without a session, original fox and editable draft are intact, About can be opened and closed without losing text. Its four topics point to existing actions. Attribution and terms are readable.
- Account: 360, 390, 768 and 1440 px, both themes. Dominant heading, no clipping, stable neutral surfaces, visible focus, meaningful button names. Log in and Register switch modes; email label survives typing; Show/Hide password changes only visibility. Password recovery and opt-in consent remain real forms; do not send a real email or create accounts during this check.
- Guest example: starts paused, drag slider, switch variant, play/pause, reset, navigate back, check draft. No server request or persisted run is needed.
- Text zoom: 200% plus keyboard navigation on the narrowest width. No clipped primary action; scrolling is allowed. Confirm focus-visible, Escape dismissal, and return of focus in dialogs.
- Without credentials, signed-out app routes show the sign-in gate rather than a detached interface or a pretend assistant reply.

## Whole-candidate verification before any production change

These are acceptance criteria, **not claims that all have passed**:

1. On phone and desktop, verify the existing Chat, Assistant, Engine, Wave and Settings destinations using a disposable signed-in account on an authorized preview. Check back navigation, side drawer/sheet, search, localization, and focused input above the virtual keyboard. In a new chat preserve original fox and composer; verify three interactive prompt choices on the new orbit.
2. Chat: edit a draft, send one benign text query, confirm streaming, stop, retry and genuine error states. No label may promise a completed operation without a corresponding result.
3. Assistant: enter a conversation; verify original avatar, open a formerly separate tool from the same composer, run one benign tool and inspect the actual result. Verify keyboard and pointer access to manual browser takeover without starting new production jobs.
4. Engine: open an existing disposable project, edit reversible local text, preview, switch tabs and return. Wave: without microphone permission show an honest, actionable state; on a physical supported device test grant/deny, start and stop. Never send live traffic just to satisfy a design review.
5. Check every overlay supports close/Escape/back, keyboard focus stays in native modal dialogs, focus returns. Apply RTL; at large type look for clipped labels, overlapping controls and horizontal scrolling. All actual controls must be reachable and primary touch targets at least 44 CSS px.
6. Physical iOS/Android, Google OAuth, email signup, reset email delivery, cloud persistence, microphone and live model outputs need separate authorized checks. A local Chromium render, mocked backend, or build does not verify them. Keep maintenance mode and production unchanged until the owner authorizes reopening.
