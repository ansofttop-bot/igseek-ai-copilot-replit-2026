import { readImageQuota } from "../../lib/image-quota-store";
import { resolvePhotoQuotaActorKey } from "../../lib/photo-limits-server";
import { getUserFromToken } from "../../lib/memory-server";
import {
  LicenseKeyError,
  PRO_DURATION_DAYS,
  getUserSubscriptionStatus,
  redeemLicenseKey,
} from "../../lib/subscription-server";
import { sanitizeErrorForUser } from "../../lib/error-sanitizer";

function getClientIp(request: Request): string {
  const realIp = (request.headers.get("x-real-ip") || request.headers.get("x-vercel-forwarded-for") || "").trim();
  if (realIp) return realIp.split(",").pop()!.trim().slice(0, 64);
  const fwd = request.headers.get("x-forwarded-for") || "";
  if (fwd) return fwd.split(",").pop()!.trim().slice(0, 64);
  return "unknown";
}

export async function handleSubscriptionRequest(request: Request): Promise<Response> {
  const response = await handleSubscription(request);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

async function handleSubscription(request: Request): Promise<Response> {
  try {
    const authHeader = request.headers.get("authorization") || request.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    const authed = await getUserFromToken(token);

    const subProofHeader = request.headers.get("x-igseek-sub-proof") || null;

    if (request.method === "GET") {
      if (!authed || !authed.isJwt) {
        if (token) {
          return Response.json(
            { error: "Сессия истекла. Обновите авторизацию и повторите попытку." },
            { status: 401 },
          );
        }
        return Response.json({
          plan: "free",
          isPro: false,
          isUltra: false,
          status: "free",
          startedAt: null,
          expiresAt: null,
          daysLeft: 0,
          lastKeyId: null,
          durationDays: PRO_DURATION_DAYS,
        });
      }

      const state = await getUserSubscriptionStatus(authed, subProofHeader);
      if (new URL(request.url).searchParams.get("usage") === "images") {
        const actor = resolvePhotoQuotaActorKey(request, authed.id);
        return Response.json(await readImageQuota(actor, state.isPro ? "pro" : "free"));
      }
      return Response.json(state);
    }

    if (request.method === "POST") {
      if (!authed || !authed.isJwt) {
        return Response.json(
          { error: "Войдите в аккаунт IGseek (через Google), чтобы активировать ключ Pro или Ultra." },
          { status: 401 },
        );
      }

      let body: Record<string, any> = {};
      try {
        body = (await request.json()) as Record<string, any>;
      } catch {
        return Response.json({ error: "Некорректный JSON-запрос." }, { status: 400 });
      }

      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return Response.json({ error: "Некорректный JSON-запрос." }, { status: 400 });
      }
      const candidate = body.key ?? body.licenseKey ?? body.code;
      if (typeof candidate !== "string" || candidate.length > 128) {
        return Response.json({ error: "Введите полный ключ IGSK." }, { status: 400 });
      }
      const rawKey = candidate.trim();
      if (!rawKey) {
        return Response.json(
          { error: "Введите полный ключ IGSK." },
          { status: 400 },
        );
      }

      const result = await redeemLicenseKey(authed, rawKey, {
        clientIp: getClientIp(request),
        fallbackProof: subProofHeader,
      });

      return Response.json(result);
    }

    return Response.json({ error: "Method not allowed" }, { status: 405 });
  } catch (err: any) {
    if (err instanceof LicenseKeyError) {
      return Response.json({ error: sanitizeErrorForUser(err.message, "IGseek subscription error.") }, { status: err.status });
    }
    console.error("[subscription] Error:", err);
    return Response.json(
      { error: "Не удалось подтвердить подписку. Повторите попытку с тем же ключом позже." },
      { status: 500 },
    );
  }
}
