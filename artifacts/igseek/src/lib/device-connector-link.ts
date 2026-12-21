const SPECIAL_SUFFIX = new Set([
  "alt", "arpa", "corp", "example", "home", "internal", "intranet", "invalid",
  "lan", "local", "localdomain", "localhost", "onion", "test",
]);

/**
 * A lexical filter, not a DNS/public-routing guarantee. Neither server nor
 * companion should prefetch this URL. A human on the receiving device opens it.
 */
export function normalizeConnectorHttpsLink(raw: string): string | null {
  const value = raw.trim();
  if (value.length > 2048 || /[\s\u0000-\u0020\u007f-\u009f\\?#]/u.test(value)) return null;
  const authority = /^https:\/\/([^/]+)/i.exec(value)?.[1];
  if (!authority || !/^[a-z0-9.-]+(?::443)?$/i.test(authority)) return null;
  try {
    const url = new URL(value);
    const labels = url.hostname.split(".");
    const tld = labels.at(-1) ?? "";
    if (url.protocol !== "https:" || url.port || url.username || url.password || url.search || url.hash ||
        url.hostname.length > 253 || labels.length < 2 || SPECIAL_SUFFIX.has(tld) ||
        !/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(tld) ||
        labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
    const href = url.href;
    return href.length <= 2048 ? href : null;
  } catch { return null; }
}
