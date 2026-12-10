/**
 * Klien Valkey / Redis terpusat (server-only) untuk Web SSR & Workers EBRYSTORE.
 *
 * Arsitektur dual-endpoint untuk keamanan memori & keandalan antrean:
 * - `REDIS_CACHE_URL` (atau fallback `REDIS_URL`): cache L2 (`allkeys-lru`, non-persisten, timeout cepat 350ms).
 * - `REDIS_QUEUE_URL` (atau fallback `REDIS_URL`): antrean durable BullMQ (`noeviction`, AOF persisten).
 *
 * Fail-safe:
 * - Jika env URL kosong (dev lokal / Vitest), fungsi mengembalikan `null` tanpa membuka koneksi jaringan.
 * - Kegagalan Valkey cache tidak pernah memblokir SSR/API (`enableOfflineQueue: false`, timeout singkat).
 * - Kredensial/password URL tidak pernah dicetak ke log atau respons klien.
 */
import Redis from "ioredis";
import type { ConnectionOptions } from "bullmq";

export type RedisHealthStatus = {
  configured: boolean;
  connected: boolean;
  status: string;
  role: "cache" | "queue";
};

let cacheClient: Redis | null = null;
let cacheSubClient: Redis | null = null;
let cacheInitialized = false;
let lastCacheErrorLogAt = 0;

const invalidationListeners = new Set<(namespace: string) => void>();
const CACHE_INVALIDATE_CHANNEL = "ebry:cache:invalidate";

function logRedisErrorThrottled(tag: string, err: unknown): void {
  const now = Date.now();
  if (now - lastCacheErrorLogAt < 30_000) return;
  lastCacheErrorLogAt = now;
  const msg = err instanceof Error ? err.message : String(err);
  // Pastikan password/auth URL tidak pernah masuk log
  const safeMsg = msg.replace(/rediss?:\/\/[^@\s]+@/gi, "redis://<redacted>@");
  console.warn(`[redis:${tag}] ${safeMsg}`);
}

export function getRedisCacheUrl(): string | null {
  const raw = (process.env.REDIS_CACHE_URL ?? process.env.REDIS_URL ?? "").trim();
  return raw.length > 0 ? raw : null;
}

export function getRedisQueueUrl(): string | null {
  const raw = (process.env.REDIS_QUEUE_URL ?? process.env.REDIS_URL ?? "").trim();
  return raw.length > 0 ? raw : null;
}

/** Parse Redis/Valkey URL menjadi `ConnectionOptions` aman untuk BullMQ (tanpa `maxRetriesPerRequest` terbatas). */
export function buildBullMqConnectionOptions(urlOverride?: string | null): ConnectionOptions | null {
  const raw = (urlOverride ?? getRedisQueueUrl() ?? "").trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    const dbNum = parsed.pathname && parsed.pathname.length > 1 ? Number(parsed.pathname.slice(1)) : 0;
    const opts: Record<string, unknown> = {
      host: parsed.hostname || "127.0.0.1",
      port: parsed.port ? Number(parsed.port) : 6379,
      db: Number.isInteger(dbNum) && dbNum >= 0 ? dbNum : 0,
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      connectTimeout: 4_000,
      retryStrategy: (times: number) => Math.min(times * 500, 10_000),
    };
    if (parsed.username) opts.username = decodeURIComponent(parsed.username);
    if (parsed.password) opts.password = decodeURIComponent(parsed.password);
    if (parsed.protocol === "rediss:") opts.tls = {};
    return opts as ConnectionOptions;
  } catch {
    return null;
  }
}

export function getRedisCacheClient(): Redis | null {
  const url = getRedisCacheUrl();
  if (!url) return null;
  if (cacheClient) return cacheClient;
  if (cacheInitialized) return null;
  cacheInitialized = true;

  try {
    const client = new Redis(url, {
      lazyConnect: false,
      connectTimeout: 1_500,
      commandTimeout: 350,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      enableReadyCheck: true,
      retryStrategy: (times) => Math.min(times * 400, 10_000),
    });
    client.on("error", (err) => logRedisErrorThrottled("cache", err));
    cacheClient = client;
    ensureInvalidationSubscriber(url);
    return cacheClient;
  } catch (err) {
    logRedisErrorThrottled("cache-init", err);
    return null;
  }
}

function ensureInvalidationSubscriber(url: string): void {
  if (cacheSubClient || process.env.NODE_ENV === "test") return;
  try {
    const sub = new Redis(url, {
      lazyConnect: false,
      connectTimeout: 2_000,
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      retryStrategy: (times) => Math.min(times * 500, 10_000),
    });
    sub.on("error", (err) => logRedisErrorThrottled("pubsub", err));
    sub.on("message", (channel, message) => {
      if (channel !== CACHE_INVALIDATE_CHANNEL) return;
      for (const listener of invalidationListeners) {
        try {
          listener(message);
        } catch {
          // Listener invalidasi tidak boleh menjatuhkan subscriber
        }
      }
    });
    void sub.subscribe(CACHE_INVALIDATE_CHANNEL).catch((err) => {
      logRedisErrorThrottled("pubsub-sub", err);
    });
    cacheSubClient = sub;
  } catch (err) {
    logRedisErrorThrottled("pubsub-init", err);
  }
}

export function onRemoteCacheInvalidation(listener: (namespace: string) => void): () => void {
  invalidationListeners.add(listener);
  return () => {
    invalidationListeners.delete(listener);
  };
}

export function publishCacheInvalidation(namespace: string): void {
  const client = getRedisCacheClient();
  if (!client || client.status !== "ready") return;
  void client.publish(CACHE_INVALIDATE_CHANNEL, namespace).catch(() => {});
}

export function getRedisCacheHealth(): RedisHealthStatus {
  const url = getRedisCacheUrl();
  if (!url) {
    return { configured: false, connected: false, status: "disabled", role: "cache" };
  }
  const client = getRedisCacheClient();
  const status = client?.status ?? "uninitialized";
  return {
    configured: true,
    connected: status === "ready",
    status,
    role: "cache",
  };
}

/** Hanya untuk pengujian unit agar klien cache dapat disuntik atau dibersihkan deterministik. */
export function _setRedisCacheClientForTest(client: Redis | null): void {
  cacheClient = client;
  cacheInitialized = client !== null;
}
