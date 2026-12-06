---
name: ApiMira request compatibility
description: Structured output limitation verified against the actual provider
---

Do not assume ApiMira implements every OpenAI-compatible request parameter. In live checks it rejected `response_format` with HTTP 400 and `unsupported_parameter`, even though the same model accepted ordinary completions.

**Why:** A structurally valid OpenAI-style request failed at the provider before generation. Prompting for JSON and validating the response worked.

**How to apply:** When structured output fails on ApiMira, inspect the provider's supported parameters before changing models or blaming credentials. Keep schema validation even when JSON output is requested through the prompt.
