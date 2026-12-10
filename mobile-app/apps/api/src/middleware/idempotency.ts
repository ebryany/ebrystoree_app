import type { MiddlewareHandler } from "hono";
import type { ApiAppEnv } from "./auth.js";
import { fail } from "../lib/response.js";

interface StoredIdempotencyRecord {
  state: "pending" | "done";
  status: number;
  body: string;
  contentType: string;
  expiresAt: number;
}

const MAX_RECORDS = 2000;
const TTL_MS = 10 * 60_000; // 10 menit
const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * Middleware Idempotency-Key untuk mutasi finansial & transaksi Mobile API.
 * Mencegah double-order / double-topup / double-withdrawal saat jaringan seluler putus-nyambung.
 */
export function idempotencyGuard(): MiddlewareHandler<ApiAppEnv> {
  const store = new Map<string, StoredIdempotencyRecord>();

  return async (c, next) => {
    if (c.req.method !== "POST") {
      await next();
      return;
    }

    const rawKey = c.req.header("idempotency-key")?.trim();
    if (!rawKey) {
      await next();
      return;
    }
    if (!KEY_RE.test(rawKey)) {
      return fail(c, "INVALID_IDEMPOTENCY_KEY", "Format Idempotency-Key tidak valid.", 400);
    }

    const now = Date.now();
    if (store.size > MAX_RECORDS) {
      for (const [k, v] of store.entries()) {
        if (v.expiresAt <= now) store.delete(k);
      }
    }

    const actor = c.get("userId") ?? c.req.header("cf-connecting-ip") ?? "anon";
    const cacheKey = `${actor}:${c.req.path}:${rawKey}`;
    const existing = store.get(cacheKey);

    if (existing && existing.expiresAt > now) {
      if (existing.state === "pending") {
        return fail(
          c,
          "IDEMPOTENCY_IN_PROGRESS",
          "Permintaan sebelumnya masih diproses. Tunggu sebentar.",
          409,
        );
      }
      c.header("X-Idempotent-Replayed", "true");
      c.header("Content-Type", existing.contentType);
      return c.body(existing.body, existing.status as any);
    }

    store.set(cacheKey, {
      state: "pending",
      status: 200,
      body: "",
      contentType: "application/json; charset=UTF-8",
      expiresAt: now + 30_000,
    });

    try {
      await next();
      const res = c.res;
      const contentType = res?.headers.get("content-type") ?? "";
      if (contentType.toLowerCase().includes("text/event-stream")) {
        store.delete(cacheKey);
        return;
      }
      if (res && res.status >= 200 && res.status < 500) {
        const cloned = res.clone();
        const body = await cloned.text();
        store.set(cacheKey, {
          state: "done",
          status: res.status,
          body,
          contentType: contentType || "application/json; charset=UTF-8",
          expiresAt: Date.now() + TTL_MS,
        });
      } else {
        store.delete(cacheKey);
      }
    } catch (err) {
      store.delete(cacheKey);
      throw err;
    }
  };
}
