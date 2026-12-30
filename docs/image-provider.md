# Image generation operations

The primary Supabase project must have the quota migration in `scripts/image-quota-supabase.sql`. Run it as an operator; it enables RLS, restricts the quota RPC to service_role and reloads the PostgREST schema. Quotas are not silently bypassed when storage is unavailable.

New images and reference edits use the official Hugging Face Gradio queue API, not the retired `image.pollinations.ai` URL (an HTTP 200 on that legacy host can contain an unrelated cached image). Anonymous GPU access is shared and may be exhausted. To optionally increase quota, provision a dedicated read-only/fine-grained Hugging Face token from a **free personal account**, in Vercel Production as sensitive `IGSEEK_HF_IMAGE_TOKEN`. The server verifies free account status before submitting a request, never sends tokens cross-origin, and does not fall back to paid gateways. Hugging Face's current [quota and API documentation](https://huggingface.co/docs/hub/spaces-api-endpoints) describes the included GPU time.

A successful generation requires a completed queue event and structurally valid PNG/JPEG/WebP bytes. A provider quota or authorization error is not an IGseek plan error. The existing per-user daily allowance is reserved atomically and refunded on failed free generation.
