import type { MiddlewareHandler } from "hono";
import type { DbClient, SupabaseFactory } from "../lib/supabase.js";
import { fail } from "../lib/response.js";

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
  };
}

/**
 * Middleware autentikasi Fail-Closed:
 * Memverifikasi Bearer JWT ke Supabase Auth sebelum mengizinkan akses.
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

/**
 * Rate limiter sliding-window ringan di memori (per user/IP + scope aksi).
 */
export function rateLimit(scope: string, maxRequests: number, windowMs: number): MiddlewareHandler<ApiAppEnv> {
  const buckets = new Map<string, Bucket>();

  return async (c, next) => {
    const now = Date.now();
    if (buckets.size > 5000) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }
    const actor =
      c.get("userId") ??
      c.req.header("cf-connecting-ip") ??
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
      "anon";
    const key = `${scope}:${actor}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      await next();
      return;
    }

    if (existing.count >= maxRequests) {
      c.header("Retry-After", String(Math.max(1, Math.ceil((existing.resetAt - now) / 1000))));
      return fail(c, "RATE_LIMITED", "RATE_LIMITED", 429);
    }

    existing.count += 1;
    await next();
  };
}
