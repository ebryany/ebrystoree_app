/**
 * Klien Valkey / Redis ringan untuk Mobile API (`api.ebrystore.my.id`).
 *
 * - Memakai `REDIS_CACHE_URL` (atau fallback `REDIS_URL`) dengan timeout perintah 350ms
 *   dan `enableOfflineQueue: false` agar gangguan Valkey tidak pernah membuat request mobile menggantung.
 * - Tanpa env URL (dev lokal / Vitest), seluruh helper kembali aman ke mode fallback in-memory.
 */
import Redis from "ioredis";

let redisClient: Redis | null = null;
let initialized = false;
let lastErrLogAt = 0;
let l2Hits = 0;
let l2Misses = 0;

function logThrottled(tag: string, err: unknown): void {
  const now = Date.now();
  if (now - lastErrLogAt < 30_000) return;
  lastErrLogAt = now;
  const msg = err instanceof Error ? err.message : String(err);
  const safe = msg.replace(/rediss?:\/\/[^@\s]+@/gi, "redis://<redacted>@");
  console.warn(`[mobile-api:redis:${tag}] ${safe}`);
}

export function getMobileRedisUrl(): string | null {
  const raw = (process.env.REDIS_CACHE_URL ?? process.env.REDIS_URL ?? "").trim();
  return raw.length > 0 ? raw : null;
}

export function getMobileRedis(): Redis | null {
  const url = getMobileRedisUrl();
  if (!url) return null;
  if (redisClient) return redisClient;
  if (initialized) return null;
  initialized = true;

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
    client.on("error", (err) => logThrottled("cache", err));
    redisClient = client;
    return redisClient;
  } catch (err) {
    logThrottled("init", err);
    return null;
  }
}

export async function redisGetJson<T>(key: string): Promise<T | null> {
  const client = getMobileRedis();
  if (!client || client.status !== "ready") return null;
  try {
    const raw = await client.get(key);
    if (!raw) {
      l2Misses += 1;
      return null;
    }
    l2Hits += 1;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function redisSetJson(key: string, value: unknown, ttlMs: number): Promise<boolean> {
  const client = getMobileRedis();
  if (!client || client.status !== "ready" || ttlMs <= 0) return false;
  try {
    const serialized = JSON.stringify(value);
    if (Buffer.byteLength(serialized, "utf8") > 512 * 1024) return false;
    await client.set(key, serialized, "PX", Math.trunc(ttlMs));
    return true;
  } catch {
    return false;
  }
}

/** Atomic SET NX PX untuk lock idempotensi & anti-double-submit terdistribusi. */
export async function redisSetNxPx(
  key: string,
  value: string,
  ttlMs: number,
): Promise<"OK" | "EXISTS" | "UNAVAILABLE"> {
  const client = getMobileRedis();
  if (!client || client.status !== "ready") return "UNAVAILABLE";
  try {
    const res = await client.set(key, value, "PX", Math.trunc(ttlMs), "NX");
    return res === "OK" ? "OK" : "EXISTS";
  } catch {
    return "UNAVAILABLE";
  }
}

export async function redisGetString(key: string): Promise<string | null> {
  const client = getMobileRedis();
  if (!client || client.status !== "ready") return null;
  try {
    return await client.get(key);
  } catch {
    return null;
  }
}

export async function redisMGetStrings(keys: string[]): Promise<Array<string | null>> {
  if (keys.length === 0) return [];
  const client = getMobileRedis();
  if (!client || client.status !== "ready") return keys.map(() => null);
  try {
    const res = await client.mget(...keys);
    return Array.isArray(res) ? res : keys.map(() => null);
  } catch {
    return keys.map(() => null);
  }
}

export async function redisSetStringPx(
  key: string,
  value: string,
  ttlMs: number,
): Promise<boolean> {
  const client = getMobileRedis();
  if (!client || client.status !== "ready" || ttlMs <= 0) return false;
  try {
    await client.set(key, value, "PX", Math.trunc(ttlMs));
    return true;
  } catch {
    return false;
  }
}

export async function redisDel(...keys: string[]): Promise<void> {
  const client = getMobileRedis();
  if (!client || client.status !== "ready" || keys.length === 0) return;
  try {
    await client.del(...keys);
  } catch {
    // Non-fatal
  }
}

export function getMobileRedisStats() {
  const configured = Boolean(getMobileRedisUrl());
  const client = configured ? getMobileRedis() : null;
  const status = client?.status ?? (configured ? "uninitialized" : "disabled");
  return {
    configured,
    connected: status === "ready",
    status,
    l2Hits,
    l2Misses,
  };
}

/** Hanya untuk pengujian unit deterministik. */
export function _setMobileRedisForTest(client: Redis | null): void {
  redisClient = client;
  initialized = client !== null;
  l2Hits = 0;
  l2Misses = 0;
}
