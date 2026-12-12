// A visible request marker, not a claim that the skill was actually executed.
export function skillRequestLine(id: string) { return "[IGseek skill: " + id + "]"; }
export function requestedSkillId(text: string): string | null {
  const match = text.match(/^\[IGseek skill: ([a-z0-9-]{1,64})\][ \t\r]*$/m);
  return match?.[1] ?? null;
}
