/**
 * The provider boundary already inserts the complete shared system block.
 * A retry may cut an exact, server-built copy of that block in the middle.
 * Drop only that redundant partial copy; keep the previous byte/character
 * budget and don't add any protocol instructions or conversation content.
 *
 * Inputs are already sanitized by the caller.
 */
export function trimRetrySystemBlock(
  content: string,
  canonical: string,
  maxChars: number,
): string {
  const bounded = content.slice(0, maxChars);
  if (canonical && bounded.length < canonical.length &&
      content.startsWith(canonical) && canonical.startsWith(bounded)) {
    return "";
  }
  return bounded;
}
