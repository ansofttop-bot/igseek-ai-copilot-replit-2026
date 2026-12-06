/**
 * Supabase PostgREST HTTP Adapter
 * Works with NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY)
 * over standard HTTPS without requiring a direct TCP PostgreSQL connection string.
 */

export function getSupabaseRestConfig(): { url: string; key: string } | null {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ""
  ).trim();

  if (!url || !key) return null;
  return { url, key };
}

export function isSupabaseRestConfigured(): boolean {
  return Boolean(getSupabaseRestConfig());
}

function buildHeaders(
  key: string,
  extraHeaders?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: key,
    "content-type": "application/json",
    ...extraHeaders,
  };
  // Legacy JWT keys (eyJ...) also use Authorization: Bearer; new sb_publishable_* / sb_secret_* keys work via apikey + Authorization
  headers.authorization = `Bearer ${key}`;
  return headers;
}

export async function supabaseRestSelect<T = Record<string, any>>(
  table: string,
  queryParams: Record<string, string>,
  tenantHeaders?: Record<string, string>,
): Promise<T[] | null> {
  const cfg = getSupabaseRestConfig();
  if (!cfg) return null;

  const qs = new URLSearchParams(queryParams).toString();
  const endpoint = `${cfg.url}/rest/v1/${encodeURIComponent(table)}${qs ? `?${qs}` : ""}`;
  try {
    const res = await fetch(endpoint, {
      method: "GET",
      headers: buildHeaders(cfg.key, tenantHeaders),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) ? (data as T[]) : null;
  } catch {
    return null;
  }
}

export async function supabaseRestUpsert(
  table: string,
  rowOrRows: Record<string, any> | Array<Record<string, any>>,
  onConflictCols: string,
  tenantHeaders?: Record<string, string>,
): Promise<{ ok: boolean; status: number }> {
  const cfg = getSupabaseRestConfig();
  if (!cfg) return { ok: false, status: 0 };

  const endpoint = `${cfg.url}/rest/v1/${encodeURIComponent(table)}?on_conflict=${encodeURIComponent(onConflictCols)}`;
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: buildHeaders(cfg.key, {
        Prefer: "resolution=merge-duplicates,return=minimal",
        ...tenantHeaders,
      }),
      body: JSON.stringify(rowOrRows),
      signal: AbortSignal.timeout(7000),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function supabaseRestInsertAtomic(
  table: string,
  row: Record<string, any>,
  tenantHeaders?: Record<string, string>,
): Promise<{ ok: boolean; conflict: boolean; status: number }> {
  const cfg = getSupabaseRestConfig();
  if (!cfg) return { ok: false, conflict: false, status: 0 };

  const endpoint = `${cfg.url}/rest/v1/${encodeURIComponent(table)}`;
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: buildHeaders(cfg.key, {
        Prefer: "return=minimal",
        ...tenantHeaders,
      }),
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(7000),
    });
    if (res.status === 409) {
      return { ok: false, conflict: true, status: 409 };
    }
    return { ok: res.ok, conflict: false, status: res.status };
  } catch {
    return { ok: false, conflict: false, status: 0 };
  }
}

export async function supabaseRestDelete(
  table: string,
  queryParams: Record<string, string>,
  tenantHeaders?: Record<string, string>,
): Promise<boolean> {
  const cfg = getSupabaseRestConfig();
  if (!cfg) return false;

  const qs = new URLSearchParams(queryParams).toString();
  if (!qs) return false;
  const endpoint = `${cfg.url}/rest/v1/${encodeURIComponent(table)}?${qs}`;
  try {
    const res = await fetch(endpoint, {
      method: "DELETE",
      headers: buildHeaders(cfg.key, {
        Prefer: "return=minimal",
        ...tenantHeaders,
      }),
      signal: AbortSignal.timeout(7000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
