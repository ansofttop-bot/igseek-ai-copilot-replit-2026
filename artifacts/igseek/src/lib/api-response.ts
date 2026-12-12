/** Read-only normalization helpers. No automatic replay of POSTs or streams. */
export class ApiResponseError extends Error {
  constructor(public readonly status: number, message: string, public readonly retryAfter: string | null = null) {
    super(message);
    this.name = "ApiResponseError";
  }
}
export async function readApiError(response: Response): Promise<ApiResponseError> {
  const fallback = "HTTP " + response.status;
  let message = fallback;
  try {
    if ((response.headers.get("content-type") || "").includes("json")) {
      const data = await response.json();
      const value = typeof data?.error === "string" ? data.error : typeof data?.error?.message === "string" ? data.error.message : data?.message;
      if (typeof value === "string" && value.trim()) message = value.slice(0, 1000);
    }
  } catch { /* malformed or missing response body */ }
  return new ApiResponseError(response.status, message, response.headers.get("retry-after"));
}
export async function readApiJson<T>(response: Response): Promise<T> {
  if (!response.ok) throw await readApiError(response);
  if (!(response.headers.get("content-type") || "").includes("json")) throw new ApiResponseError(response.status, "Unexpected API response format");
  try { return await response.json() as T; } catch { throw new ApiResponseError(response.status, "Invalid API response"); }
}

/** Map transport failures to actionable, translated UI messages; keep diagnostics out of UI. */
export function apiErrorMessage(error: unknown, t: (key: string) => string): string {
  if (error instanceof ApiResponseError) {
    if (error.status === 401) return t("Authentication failed. Check your session or try later.");
    if (error.status === 402) return t("Service quota unavailable. This is not a subscription requirement.");
    if (error.status === 403) return t("Access denied");
    if (error.status === 429) {
      const seconds = Number(error.retryAfter);
      return t("Too many requests. Please try again later.") + (error.retryAfter && Number.isFinite(seconds) && seconds > 0 ? " (" + Math.ceil(seconds) + " s)" : "");
    }
    if (error.status >= 500) return t("Service unavailable. Please try again later.");
    return t("Request failed. Please try again.");
  }
  if (error instanceof TypeError) return t("Network request failed. Check your connection.");
  if (error instanceof Error && error.name === "AbortError") return "";
  if (error instanceof Error && /provider quota|not an IGseek subscription requirement|quota_exhausted|insufficient_balance/i.test(error.message)) return t("Service quota unavailable. This is not a subscription requirement.");
  return t("Request failed. Please try again.");
}
