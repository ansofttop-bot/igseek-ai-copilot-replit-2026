// A visible request marker, not a claim that the skill was actually executed.
export function skillRequestLine(id: string) { return "[IGseek skill: " + id + "]"; }
export function requestedSkillId(text: string): string | null {
  const match = text.match(/^\[IGseek skill: ([a-z0-9-]{1,64})\][ \t\r]*$/m);
  return match?.[1] ?? null;
}

// Keep the UI marker parser unchanged. Only the server uses this explicit
// natural-language request matcher to select a built-in skill for this turn.
export function requestedChatSkillId(text: string): string | null {
  const marker = requestedSkillId(text);
  if (marker) return marker;
  const request = String(text || "").normalize("NFKC").toLowerCase();
  const negated = /(?:не\s+(?:применяй|используй|включай|запускай)|(?:do not|don't|never)\s+(?:use|apply|activate))[^.!?;\n]{0,40}(?:навык[^.!?;\n]{0,16}анализ[а-яё]*\s+данных|data[- ]analysis(?:\s+skill)?)/iu;
  if (negated.test(request)) return null;
  const russian = /(?:^|[\s;,:.!?])(?:примени|используй|подключи|активируй|задействуй|включи)\s+(?:встроенн[а-яё]+\s+)?(?:навык|скилл)\s+(?:[«"']\s*)?анализ[а-яё]*\s+данных(?:\s*[»"'])?(?:$|[\s.,;:!?])/iu;
  const english = /\b(?:use|apply|activate|invoke)\s+(?:the\s+)?(?:built-in\s+)?data[- ]analysis\s+skill\b/i;
  return russian.test(request) || english.test(request) ? "data-analysis" : null;
}
