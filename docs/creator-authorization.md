# Creator access: owner-operated setup

The creator workspace has six explicitly scoped capabilities, **not an
administrator role or a subscription bypass**. No account is granted access
by deploying these changes. The operator must authorize exactly one verified
Firebase UID that the intended person owns. Display names, email strings,
local flags, browser settings, model outputs and Ultra activation do not
establish creator identity.

1. Establish the recipient's identity via the agreed private channel. Have
   the recipient register via the existing app and personally accept the
   current agreements, or create a credential only through authorized
   Firebase administration and allow the recipient to accept the terms
   at first login. Do not mark an invented email address verified; do not
   bypass the existing registration agreement or impersonate the person's
   acceptance. No password, ID token, key or other secret belongs in logs,
   source, shared chat, or a query string.
2. The database owner reviews and applies `artifacts/igseek/db/creator-grants.sql`.
   It installs empty role-grant and personal-consent tables, with RLS and no
   public/anonymous/authenticated client privileges. The existing server
   Supabase service role can only read grants and read/append consent.
3. Only after verifying the exact Firebase UID, the authorized database owner
   creates a role record for that UID containing the approved subset of
   `creator:dashboard`, `creator:stats`, `creator:ideas`, `creator:posts`,
   `creator:polls`, `creator:customization`; no automatic grant, public endpoint,
   fallback or environment list. Revoking the grant by setting its revoked
   timestamp blocks the next server check. The service verifies the database
   record for every protected request. If the schema/query is unavailable,
   the app fails closed.
4. Sign in as the recipient. `GET /api/creator/me` gives no capabilities until
   the current grant and an append-only personal acceptance record exist.
   The first-login UI must show the existing IGseek user agreement and privacy
   policy and let the recipient make an explicit, unchecked choice.
   `POST /api/creator/consent` accepts only the current authenticated and
   already-granted UID with explicit agreement and the current consent
   version. Repeated consent does not create another record or extend access.
   Increment the version when the displayed agreement changes.

## Subscription is separate

The ordinary subscription system uses a durable `igseek_user_subscriptions`
record carrying a cryptographically signed proof bound to the exact user ID.
Mutating a frontend profile or marking a user creator does **not** make them
Ultra. "Lifetime" is currently represented by `LIFETIME_TERM = 36500` days
and a valid active `ultra` proof; it is not a perpetual mathematical expiry.
Do not use the 10-year key for this purpose or a generic extra Ultra hash
(which defaults to 30 days). Use the existing authorized activation workflow
with a legitimately registered lifetime Ultra key, only for the recipient's
verified current account, and verify subsequent subscription status reports
active Ultra with `durationDays: 36500`. If an approved key is unavailable,
do not simulate or claim activation. The creator authorization code does not
issue activation keys or write subscription data.

## Server/UI contract

The bearer token is a Firebase ID token verified server-side. Unauthenticated
or anonymous sessions cannot access the creator API. The current user's
verified UID is the entire identity boundary.

* `GET /api/creator/me` -> `{role, capabilities}`; an existing grant pending
  consent -> `{role:"member",capabilities:[],consentRequired:true,consentVersion:"creator-terms-v1"}`.
* `POST /api/creator/consent` -> authenticated grant only, strict JSON body
  `{"accepted":true,"version":"creator-terms-v1"}`; verification of the stored
  consent is required before success. GET does not change anything.
* Other backend routes must call `requireCreatorCapability(request, capability)`.
  A failed lookup or missing capability is never an authorization. Browser/UI
  rendering decisions are not security controls.


## Creator profile and pins

Apply the private storage migration `docs/migrations/creator-login-v2.sql` after the original poll schema. Bind the sole official profile by inserting only `owner_id` into `igseek_creator.profiles` as database owner. Use the same verified account ID as the grant. A binding cannot grant permissions. No client can create or change the binding. The display name defaults to IGseek until the owner changes it.

The five capabilities for this workspace are dashboard, posts, ideas, polls and customization. Statistics are independent. After personal consent the sidebar shows three fixed conversations outside ordinary history. Each Telegram delivery requires review of its fixed destination and exact message.

Private appearance and the public Space card are saved separately. The public route returns only name, bio, color, avatar, emoji and status. The server checks the current grant and consent for the medal and Space bylines. An unavailable or revoked binding hides the medal. The profile editor does not accept a UID or verification flag.
