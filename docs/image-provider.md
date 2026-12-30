# Image generation operations

The primary Supabase project must have `scripts/image-quota-supabase.sql` applied. It enables RLS, restricts the quota RPC to service_role and reloads PostgREST. The Free and Pro rolling two-hour limits use atomic compare-and-swap reservations; successful images finalize slots and failed generations refund slots (an ambiguous cancelled Pro dispatch conservatively retains its reservation). Storage failure is not a quota bypass.

| Plan | Image route |
|---|---|
| Free | 5 weak Pollinations images per rolling two hours |
| Pro | 5 advanced images per rolling two hours; additional generations use weak Pollinations without an IGseek image limit |
| Ultra | Advanced model without an IGseek image limit |

## Provider configuration

- Advanced: [Cloudflare Workers AI FLUX.2 Klein 4B](https://developers.cloudflare.com/workers-ai/models/flux-2-klein-4b/). Production variables: `IGSEEK_CF_IMAGE_ACCOUNT_ID`, sensitive `IGSEEK_CF_IMAGE_TOKEN` (Workers AI only, scoped to the project's account), and `IGSEEK_CF_IMAGE_FREE_PLAN=1` **only after confirming the Workers Free plan in the account**. Remove the attestation if the provider plan changes. Cloudflare's [free daily allocation](https://developers.cloudflare.com/workers-ai/platform/pricing/) is account-wide, not unlimited. No paid plan or automatic upgrade is authorized. Up to four reference files are resized to fit Klein's documented input dimensions.
- Weak: official [Pollinations Free API Classic](https://github.com/pollinations/pollinations/blob/main/gen.pollinations.ai/src/docs/quick-start.md), SANA model, 768×768 maximum, no key or payment. The documented per-IP rate is one image per 45 seconds. The route requires a verified SANA response and valid image bytes and reports upstream throttling instead of circumventing the provider limit. An optional sensitive `IGSEEK_POLLINATIONS_IMAGE_TOKEN` and `IGSEEK_POLLINATIONS_FREE_MODEL` switch to the [authenticated Pollinations API](https://github.com/pollinations/pollinations/blob/main/gen.pollinations.ai/src/docs/image-generation.md) with official zero-price catalog verification. Weak generation does not perform reference edits.
- Optional former advanced provider: explicitly configured `IGSEEK_HF_IMAGE_TOKEN` from a verified free personal Hugging Face account, no anonymous queue traffic or paid fallback. It is not a silent fallback from a configured Cloudflare route.

A provider quota is not an IGseek plan limit. A user-facing success requires validated complete PNG/JPEG/WebP bytes; no quota is charged for a confirmed provider failure. Provider credentials are never sent to unverified origins.
