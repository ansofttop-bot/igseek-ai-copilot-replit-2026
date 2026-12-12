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
