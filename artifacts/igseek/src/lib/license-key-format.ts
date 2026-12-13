// Shared by the browser and the server; no Node or secret dependencies.
const CYRILLIC: Record<string, string> = {
  А:"A", В:"B", С:"C", Е:"E", Н:"H", К:"K", М:"M", О:"O", Р:"P", Т:"T", Х:"X", У:"Y",
};
export function normalizeLicenseKey(raw: string): string {
  const clean = String(raw || "").normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "")
    .trim().replace(/^["'\x60«»“”„]+|["'\x60«»“”„]+$/g, "")
    .toUpperCase().replace(/[АВСЕНКМОРТХУ]/g, ch => CYRILLIC[ch] || ch)
    .replace(/[\u2010-\u2015\u2212_\s]+/g, "-");
  const compact = clean.replace(/-/g, "");
  if (!compact.startsWith("IGSK")) return clean;
  const body = compact.slice(4);
  if (body.length === 12) return "IGSK-" + body.match(/.{4}/g)!.join("-");
  if (body.length === 22) return "IGSK-" + body.slice(0,6) + "-" + body.slice(6).match(/.{4}/g)!.join("-");
  return clean;
}
export function isValidLicenseKeyFormat(key: string): boolean {
  return /^IGSK-(?:[A-HJ-NP-Z1-9]{4}(?:-[A-HJ-NP-Z1-9]{4}){2}|[A-HJ-NP-Z1-9]{6}(?:-[A-HJ-NP-Z1-9]{4}){4})$/.test(key);
}
