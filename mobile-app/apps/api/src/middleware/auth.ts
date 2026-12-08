import type { MiddlewareHandler } from "hono";
import type { DbClient, SupabaseFactory } from "../lib/supabase.js";
import { fail } from "../lib/response.js";
import { checkAtomicDbRateLimit, emitMobileSecurityEvent, extractClientIp } from "../lib/soc-telemetry.js";

export interface AuthVariables {
  userId: string;
  userEmail: string | null;
  accessToken: string;
  sb: DbClient;
  activeStoreId?: string;
}

/**
 * Middleware baca publik dengan konteks sesi opsional:
 * Jika ada Bearer JWT yang valid, memuat identitas & klien RLS user;
 * jika tidak ada atau kedaluwarsa, jatuh ke mode tamu (`anon` client) tanpa membocorkan data privat.
 */
export function optionalAuth(): MiddlewareHandler<ApiAppEnv> {
  return async (c, next) => {
    const factory = c.get("supabaseFactory");
    const authHeader = c.req.header("authorization") ?? "";
    if (authHeader.toLowerCase().startsWith("bearer ")) {
      const token = authHeader.slice(7).trim();
      const verified = token ? await factory.verifyToken(token) : null;
      if (verified) {
        c.set("userId", verified.id);
        c.set("userEmail", verified.email);
        c.set("accessToken", token);
        c.set("sb", factory.forUser(token));
        await next();
        return;
      }
    }
    c.set("sb", factory.anon());
    await next();
  };
}

export interface ApiAppEnv {
  Variables: AuthVariables & {
    supabaseFactory: SupabaseFactory;
    requestId?: string;
  };
}

/**
 * Middleware autentikasi Fail-Closed:
 * Memverifikasi Bearer JWT ke Supabase Auth sebelum mengizinkan akses.
 * Token tidak valid/kadaluarsa dicatat ke SOC Security Events secara non-blocking.
 */
export function requireAuth(): MiddlewareHandler<ApiAppEnv> {
  return async (c, next) => {
    const authHeader = c.req.header("authorization") ?? "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) {
      return fail(c, "UNAUTHENTICATED", "UNAUTHENTICATED", 401);
    }
    const token = authHeader.slice(7).trim();
    const factory = c.get("supabaseFactory");
    const verified = await factory.verifyToken(token);
    if (!verified) {
      emitMobileSecurityEvent({
        admin: factory.admin(),
        c,
        eventType: "mobile_auth_invalid_token",
        severity: "LOW",
        category: "access_denial",
        reasonCode: "INVALID_OR_EXPIRED_JWT",
        actionName: "mobile.auth.verify",
        statusCode: 401,
      });
      return fail(c, "UNAUTHENTICATED", "UNAUTHENTICATED", 401);
    }

    c.set("userId", verified.id);
    c.set("userEmail", verified.email);
    c.set("accessToken", token);
    c.set("sb", factory.forUser(token));
    await next();
  };
}

/**
 * Middleware otorisasi Seller: wajib memiliki toko dengan `status === 'active'`.
 * Membaca `owner_id` melalui `admin` (service_role) setelah `requireAuth()` karena
 * kolom `owner_id` dicabut (`REVOKE`) dari role `authenticated` demi privasi pemilik toko.
 */
export function requireActiveStore(): MiddlewareHandler<ApiAppEnv> {
  return async (c, next) => {
    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    if (admin) {
      const { data: store, error } = await admin
        .from("stores")
        .select("id, status")
        .eq("owner_id", userId)
        .maybeSingle();

      if (error || !store || store.status !== "active") {
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "forbidden_role_access",
          severity: "MEDIUM",
          category: "access_denial",
          reasonCode: "STORE_NOT_ACTIVE",
          actionName: "mobile.seller.guard",
          actorUserId: userId,
          statusCode: 403,
        });
        return fail(c, "STORE_NOT_ACTIVE", "STORE_NOT_ACTIVE", 403);
      }
      c.set("activeStoreId", String(store.id));
      await next();
      return;
    }

    const storeIdRes = await sb.rpc("my_store_id");
    const myStoreId = (storeIdRes.data as string | null) ?? null;
    if (storeIdRes.error || !myStoreId) {
      return fail(c, "STORE_NOT_ACTIVE", "STORE_NOT_ACTIVE", 403);
    }
    const { data: store, error } = await sb
      .from("stores")
      .select("id, status")
      .eq("id", myStoreId)
      .maybeSingle();

    if (error || !store || store.status !== "active") {
      return fail(c, "STORE_NOT_ACTIVE", "STORE_NOT_ACTIVE", 403);
    }
    c.set("activeStoreId", String(store.id));
    await next();
  };
}

interface Bucket {
  count: number;
  resetAt: number;
}

const SENSITIVE_DB_RL_SCOPES = new Set([
  "order.create",
  "orders.create",
  "payment.proof",
  "payments.proof",
  "qris.create",
  "payments.qris",
  "topup.create",
  "payments.topup",
  "refund.request",
  "orders.refund",
  "seller.payout",
  "seller.withdraw",
  "teras.post",
  "teras.report",
  "teras.reel_view",
]);

const FAIL_CLOSED_RL_SCOPES = new Set([
  "order.create",
  "orders.create",
  "payment.proof",
  "payments.proof",
  "qris.create",
  "payments.qris",
  "topup.create",
  "payments.topup",
  "refund.request",
  "orders.refund",
  "seller.payout",
  "seller.withdraw",
]);

/**
 * Rate limiter hybrid: sliding-window cepat di memori + sinkronisasi atomik DB (`check_rate_limit`)
 * untuk aksi finansial/sensitif agar seluruh pelanggaran terpantau langsung di Dashboard SOC
 * (`/as/see/securityserv/ratelimit` & `/alerts`).
 */
export function rateLimit(
  scope: string,
  maxRequests: number,
  windowMs: number,
  opts?: { atomicDb?: boolean; failClosed?: boolean },
): MiddlewareHandler<ApiAppEnv> {
  const buckets = new Map<string, Bucket>();
  const useDb = opts?.atomicDb ?? SENSITIVE_DB_RL_SCOPES.has(scope);
  const failClosed = opts?.failClosed ?? FAIL_CLOSED_RL_SCOPES.has(scope);
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));

  return async (c, next) => {
    const now = Date.now();
    if (buckets.size > 5000) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }
    const userId = c.get("userId");
    const ip = extractClientIp(c);
    const actor = userId ?? (ip ? `ip:${ip}` : "anon");
    const key = `${scope}:${actor}`;
    const existing = buckets.get(key);
    const admin = c.get("supabaseFactory").admin();

    if (existing && existing.resetAt > now && existing.count >= maxRequests) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      c.header("Retry-After", String(retrySec));
      emitMobileSecurityEvent({
        admin,
        c,
        eventType: "rate_limit_exceeded",
        severity: failClosed ? "HIGH" : "MEDIUM",
        category: "suspicious_activity",
        endpoint: `rateLimit:${scope}`,
        reasonCode: "RATE_LIMIT_EXCEEDED",
        actionName: scope,
        actorUserId: userId ?? null,
        statusCode: 429,
        metadata: { bucket: scope, limit: maxRequests, windowSeconds },
      });
      return fail(c, "RATE_LIMITED", "RATE_LIMITED", 429);
    }

    if (useDb && admin) {
      const dbRes = await checkAtomicDbRateLimit({
        admin,
        bucket: scope,
        subject: actor,
        limit: maxRequests,
        windowSeconds,
        failClosed,
      });
      if (!dbRes.allowed) {
        if (dbRes.unavailable) {
          return fail(
            c,
            "SERVICE_BUSY",
            "Layanan sedang sibuk dan permintaan Anda belum diproses. Coba lagi sebentar.",
            503,
          );
        }
        c.header("Retry-After", String(windowSeconds));
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "rate_limit_exceeded",
          severity: failClosed ? "HIGH" : "MEDIUM",
          category: "suspicious_activity",
          endpoint: `rateLimit:${scope}`,
          reasonCode: "RATE_LIMIT_EXCEEDED",
          actionName: scope,
          actorUserId: userId ?? null,
          statusCode: 429,
          metadata: { bucket: scope, limit: maxRequests, windowSeconds, atomicDb: true },
        });
        return fail(c, "RATE_LIMITED", "RATE_LIMITED", 429);
      }
    }

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
    } else {
      existing.count += 1;
    }

    await next();
  };
}
