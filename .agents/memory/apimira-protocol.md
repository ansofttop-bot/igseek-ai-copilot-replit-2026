---
name: KeyVault24 request compatibility
description: KeyVault24 provider configuration and conservative API compatibility notes
---

KeyVault24 is the configured upstream AI gateway for IGseek.

- Base URL: https://app.keyvault24.com/v1
- API key environment variable: KEYVAULT24_API_KEY
- Optional base URL override: KEYVAULT24_BASE_URL
- Use the model IDs returned by the authenticated KeyVault24 /models endpoint. Do not infer model IDs from display names.
- Keep API keys server-side. Never place the key in browser bundles, mobile APK assets, source control, logs, or public build variables.
- IGseek's DeepSeek model guard must reject DeepSeek model IDs newer than V4.0 and premium variants. Do not weaken or bypass that guard.
- Treat tool calling, image generation/editing, streaming, and reasoning parameters as capabilities that must be verified against KeyVault24 documentation and a live authenticated test. Use conservative Chat Completions requests when a capability is not confirmed.
