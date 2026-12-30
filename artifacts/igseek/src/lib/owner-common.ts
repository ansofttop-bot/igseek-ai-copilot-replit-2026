// Shared server-only owner error/response contract. Never expose storage or provider errors.
export class OwnerAccessError extends Error {
  constructor(public readonly status: number, public readonly code: string) {
    super(code); this.name = "OwnerAccessError";
  }
}
export function ownerJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: {
    "cache-control": "private, no-store", vary: "Authorization",
    "x-content-type-options": "nosniff"
  } });
}
export function ownerError(error: unknown): Response {
  if (error instanceof OwnerAccessError && [400, 401, 403, 404, 405, 409, 413, 422, 429, 503].includes(error.status)
      && /^[a-z][a-z0-9_]{2,64}$/.test(error.code)) {
    return ownerJson({ok:false, code:error.code},error.status);
  }
  return ownerJson({ok:false,code:"owner_service_unavailable"},503);
}
export const validOwnerUid=(uid:unknown):uid is string =>
  typeof uid==="string" && /^[\p{L}\p{N}_-]{1,128}$/u.test(uid);
