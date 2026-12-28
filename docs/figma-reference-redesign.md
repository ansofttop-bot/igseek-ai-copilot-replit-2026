# Reference-led public and account redesign (2026-12-28)

The seven supplied screenshots depict four public landing views, login, registration, and the logged-in account. Their layout, graphic artwork, typography, spacing and contrast guide these screens; the signed-in chat, Kitsun, Engine and other workspace pages keep their existing controls and behavior.

- The decorative knot and three plan illustrations in `artifacts/igseek/public/redesign` come from the supplied design artwork; they are individual image assets, not an interactive page screenshot.
- The three interface overview thumbnails were captured from the actual mobile app in an isolated browser using a synthetic example conversation, no private account or provider call. They are illustrative, not live conversation state.
- The owner confirmed the public prices: Free 0 ₽, Pro 100 ₽, Ultra 400 ₽. The license key defines the subscription duration; no monthly cadence is inferred. Plan limits are based on the existing prompt, image, memory and subscription enforcement. The reference's example profile and studio balance are not production data. The account page uses authenticated state and existing account actions; where quota data is not exposed, the interface must not invent a value. Payment continues through the existing licensed-plan flow.
- Public authentication uses the existing Firebase and native OAuth bridge. Keep validation, consent, password recovery, account gating and guest modal behavior intact even when those steps are absent from static reference images.
- Inter font files are licensed under OFL; see `public/redesign/fonts/OFL.txt`. The public/account font is scoped and has system fallbacks for other scripts.

Treat the desktop light screenshot as the reference for design. Responsive mobile layouts and dark/custom accents are intentional adaptations. The owner approved a pure black page canvas (#000000) for dark mode, with neutral charcoal raised surfaces and independent custom accent colors.
