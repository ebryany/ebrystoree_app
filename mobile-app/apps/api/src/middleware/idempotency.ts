import { createHash } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import type { ApiAppEnv } from "./auth.js";
import { fail } from "../lib/response.js";
import {
  redisDel,
  redisGetString,
  redisSetNxPx,
  redisSetStringPx,
} from "../lib/redis.js";

interface StoredIdempotencyRecord {
  state: "pending" | "done";
  status: number;
  body: string;
  contentType: string;
  expiresAt: number;
}

const MAX_RECORDS = 2000;
const PENDING_TTL_MS = 30_000;
const TTL_MS = 10 * 60_000; // 10 menit
const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

function toRedisKey(cacheKey: string): string {
  const digest = createHash("sha256").update(cacheKey).digest("hex").slice(0, 32);
  return `ebry:mob:idem:${digest}`;
}

function parseRecord(raw: string | null): StoredIdempotencyRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredIdempotencyRecord;
    if (
      parsed &&
      (parsed.state === "pending" || parsed.state === "done") &&
      typeof parsed.status === "number" &&
      typeof parsed.body === "string"
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Middleware Idempotency-Key persisten untuk mutasi finansial & transaksi Mobile API.
 * - Menggunakan Valkey/Redis atomic `SET NX PX` agar tahan restart & bebas race condition
 *   double-order / double-topup / double-withdrawal saat jaringan seluler putus-nyambung.
 * - Otomatis fallback ke bounded in-memory Map apabila Valkey belum terkonfigurasi.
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

    // SEC-CRITICAL: Jangan pernah memutar ulang / mengunci cache idempotency lintas pengguna atau tanpa auth!
    // Verifikasi Bearer JWT secara otoritatif bila `requireAuth()` belum berjalan di sub-router.
    let verifiedUserId = c.get("userId");
    if (!verifiedUserId) {
      const authHeader = c.req.header("authorization") ?? "";
      if (!authHeader.toLowerCase().startsWith("bearer ")) {
        await next();
        return;
      }
      const token = authHeader.slice(7).trim();
      const factory = c.get("supabaseFactory");
      const verified = token && factory ? await factory.verifyToken(token) : null;
      if (!verified?.id) {
        // Biarkan handler / requireAuth() menolak dengan 401 tanpa pernah membaca cache!
        await next();
        return;
      }
      verifiedUserId = verified.id;
    }

    const now = Date.now();
    if (store.size > MAX_RECORDS) {
      for (const [k, v] of store.entries()) {
        if (v.expiresAt <= now) store.delete(k);
      }
    }

    const cacheKey = `user:${verifiedUserId}:${c.req.path}:${rawKey}`;
    const rKey = toRedisKey(cacheKey);

    const pendingRecord: StoredIdempotencyRecord = {
      state: "pending",
      status: 200,
      body: "",
      contentType: "application/json; charset=UTF-8",
      expiresAt: now + PENDING_TTL_MS,
    };

    // 1. Coba kunci atomik di Valkey L2 terlebih dahulu
    const lockResult = await redisSetNxPx(rKey, JSON.stringify(pendingRecord), PENDING_TTL_MS);

    if (lockResult === "EXISTS") {
      const remote = parseRecord(await redisGetString(rKey));
      if (remote) {
        if (remote.state === "pending") {
          return fail(
            c,
            "IDEMPOTENCY_IN_PROGRESS",
            "Permintaan sebelumnya masih diproses. Tunggu sebentar.",
            409,
          );
        }
        c.header("X-Idempotent-Replayed", "true");
        c.header("Content-Type", remote.contentType || "application/json; charset=UTF-8");
        return c.body(remote.body, remote.status as any);
      }
      // Kunci kedaluwarsa tepat di celah antara SET NX dan GET -> coba kunci ulang sekali
      const retryLock = await redisSetNxPx(rKey, JSON.stringify(pendingRecord), PENDING_TTL_MS);
      if (retryLock === "EXISTS") {
        return fail(
          c,
          "IDEMPOTENCY_IN_PROGRESS",
          "Permintaan sebelumnya masih diproses. Tunggu sebentar.",
          409,
        );
      }
    } else if (lockResult === "UNAVAILABLE") {
      // Fallback ke store in-memory lokal bila Valkey nonaktif / belum siap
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
    }

    store.set(cacheKey, pendingRecord);

    try {
      await next();
      const res = c.res;
      const contentType = res?.headers.get("content-type") ?? "";
      if (contentType.toLowerCase().includes("text/event-stream")) {
        store.delete(cacheKey);
        if (lockResult === "OK") await redisDel(rKey);
        return;
      }
      if (res && res.status >= 200 && res.status < 500) {
        const cloned = res.clone();
        const body = await cloned.text();
        const doneRecord: StoredIdempotencyRecord = {
          state: "done",
          status: res.status,
          body,
          contentType: contentType || "application/json; charset=UTF-8",
          expiresAt: Date.now() + TTL_MS,
        };
        store.set(cacheKey, doneRecord);
        if (lockResult === "OK") {
          await redisSetStringPx(rKey, JSON.stringify(doneRecord), TTL_MS);
        }
      } else {
        store.delete(cacheKey);
        if (lockResult === "OK") await redisDel(rKey);
      }
    } catch (err) {
      store.delete(cacheKey);
      if (lockResult === "OK") await redisDel(rKey);
      throw err;
    }
  };
}
