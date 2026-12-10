/**
 * Sanitizes upstream error messages so third-party provider, vendor, or raw model names
 * never leak to end users — all user-facing errors are cleanly branded as IGseek.
 */
const INVALID_API_KEY_PATTERN = /(?:invalid_api_key|incorrect\s+api\s+key|invalid\s+api\s+key|api\s+key.{0,24}\binvalid\b)/i;
const INVALID_API_KEY_USER_MESSAGE =
  "The configured chat provider API key was rejected (HTTP 401). Replace the server-side KEYVAULT24_API_KEY in Vercel Production with a valid key from the provider dashboard (/app/keys). Do not share the secret in chat.";

const THIRD_PARTY_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:OPENROUTER|GROQ|DEEPSEEK|APIMIRA|OPENAI|ANTHROPIC|GEMINI|GOOGLE_AI|FIREBASE|SUPABASE)_API_KEY\b/gi, "IGseek API key"],
  [/\b(?:google|deepseek|openai|anthropic|qwen|meta-llama|mistralai|x-ai|cohere|perplexity)\/[a-z0-9._:-]+\b/gi, "IGseek AI"],
  [/\b(?:OpenRouter|DeepSeek|Groq|OpenAI|ChatGPT|Pollinations(?:\.ai)?|APIMIRA|ApiMira|Anthropic|Claude|Gemini|Google\s+AI|Whisper|ElevenLabs|Perplexity|Replicate|Together(?:\.ai)?|Tavily|GPT\s*Image\s*2|GPT-\d+[a-z0-9-]*|Flux|DALL-?E(?:\s*\d)?|Midjourney|Stability\s*AI|Mistral|Cohere|Hugging\s*Face|Firebase(?:\s+Console)?|Firestore|Supabase)\b/gi, "IGseek"],
];

export function sanitizeErrorForUser(raw: unknown, fallback = "IGseek AI request failed. Please try again."): string {
  const input =
    typeof raw === "string"
      ? raw
      : raw instanceof Error
        ? raw.message
        : String(raw ?? "");

  let cleaned = input.trim();
  if (!cleaned) return fallback;

  // Provider-side 402 responses must never be presented as an IGseek subscription
  // or billing problem. KeyVault24's key check and its chat API quota are separate.
  try {
    const parsed = JSON.parse(cleaned);
    const providerError = parsed?.error ?? parsed;
    const code = String(providerError?.code ?? providerError?.type ?? "").toLowerCase();
    const message = String(providerError?.message ?? "").toLowerCase();
    if (code === "invalid_api_key" || INVALID_API_KEY_PATTERN.test(message)) {
      return INVALID_API_KEY_USER_MESSAGE;
    }
    if (
      code === "insufficient_balance" ||
      code === "insufficient_quota" ||
      code === "quota_exhausted" ||
      /your balance is empty|insufficient.*balance|top it up.*billing|quota_exhausted/i.test(message)
    ) {
      return "The AI provider rejected this request because its API balance or quota is insufficient (HTTP 402). This is a provider-side response, not an IGseek subscription requirement. Check the API key and quota at the provider.";
    }
  } catch {
    // The upstream error may be plain text or truncated JSON rather than valid JSON.
    if (INVALID_API_KEY_PATTERN.test(cleaned)) return INVALID_API_KEY_USER_MESSAGE;
    if (/your balance is empty|insufficient.*balance|top it up.*\/app\/billing/i.test(cleaned)) {
      return "The AI provider rejected this request because its API balance or quota is insufficient (HTTP 402). This is a provider-side response, not an IGseek subscription requirement. Check the API key and quota at the provider.";
    }
  }

  for (const [pattern, replacement] of THIRD_PARTY_PATTERNS) {
    cleaned = cleaned.replace(pattern, replacement);
  }

  // Collapse duplicated "IGseek IGseek" or "IGseek (IGseek)"
  cleaned = cleaned
    .replace(/\bIGseek\s+IGseek\b/gi, "IGseek")
    .replace(/\(\s*IGseek\s*\)/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return (cleaned || fallback).slice(0, 260);
}
