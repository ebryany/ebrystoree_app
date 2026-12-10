/**
 * Bounded L1 in-memory TTL + Stale-While-Revalidate + Singleflight cache,
 * backed by L2 Valkey/Redis (`ebry:mob:hc:*`) for public, non-personalized Mobile API endpoints.
 *
 * Security invariants:
 * - Never store user-scoped / authenticated payloads (`likedByMe`, `isMine`, wallet, orders, reseller pricing).
 * - Bounded to MAX_ENTRIES so memory stays well inside the VPS 256MB ceiling.
 * - Singleflight coalesces thundering-herd concurrent misses into 1 Supabase query.
 */
import { createHash } from "node:crypto";
import { getMobileRedisStats, redisDel, redisGetJson, redisSetJson } from "./redis.js";

interface CacheEntry<T> {
  value: T;
  freshUntil: number;
  staleUntil: number;
}

const MAX_ENTRIES = 300;
const store = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
let cacheHits = 0;
let cacheMisses = 0;

function toL2Key(key: string): string {
  const digest = createHash("sha256").update(key).digest("hex").slice(0, 28);
  return `ebry:mob:hc:${digest}`;
}

export function getHotCache<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  const now = Date.now();
  if (now >= entry.freshUntil) {
    if (now >= entry.staleUntil) store.delete(key);
    return null;
  }
  cacheHits += 1;
  return entry.value as T;
}

/**
 * Cek L1 in-memory lalu fallback ke Valkey L2 (untuk cold-start pasca-restart atau lonjakan baca publik).
 * Jika kena di L2, hasil langsung dicerminkan ke L1 dengan TTL lokal singkat.
 */
export async function getHotCacheAsync<T>(
  key: string,
  localTtlMs = 15_000,
): Promise<{ value: T; layer: "L1" | "L2" } | null> {
  const l1 = getHotCache<T>(key);
  if (l1 !== null) {
    return { value: l1, layer: "L1" };
  }
  const l2 = await redisGetJson<{ value: T; freshUntil: number }>(toL2Key(key));
  if (l2 && "value" in l2) {
    const remainingMs = Math.max(2_000, Math.min(localTtlMs, l2.freshUntil - Date.now()));
    writeL1(key, l2.value, remainingMs, remainingMs * 2);
    cacheHits += 1;
    return { value: l2.value, layer: "L2" };
  }
  return null;
}

export function getHotCacheSWR<T>(key: string): { value: T; stale: boolean } | null {
  const entry = store.get(key);
  if (!entry) return null;
  const now = Date.now();
  if (now >= entry.staleUntil) {
    store.delete(key);
    return null;
  }
  cacheHits += 1;
  return { value: entry.value as T, stale: now >= entry.freshUntil };
}

function writeL1<T>(key: string, value: T, ttlMs: number, staleTtlMs: number): void {
  if (store.has(key)) {
    store.delete(key);
  } else if (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) {
      store.delete(oldestKey);
    }
  }
  const now = Date.now();
  store.set(key, {
    value,
    freshUntil: now + ttlMs,
    staleUntil: now + ttlMs + Math.max(0, staleTtlMs),
  });
}

export function setHotCache<T>(
  key: string,
  value: T,
  ttlMs = 15_000,
  staleTtlMs = 45_000,
): void {
  if (ttlMs <= 0) return;
  writeL1(key, value, ttlMs, staleTtlMs);
  const now = Date.now();
  void redisSetJson(toL2Key(key), { value, freshUntil: now + ttlMs }, ttlMs + Math.max(0, staleTtlMs));
}

/**
 * Singleflight coalescing: jika 30 request bersamaan mengalami cache-miss pada key yang sama,
 * hanya 1 query DB yang dieksekusi dan hasilnya dibagikan ke seluruh caller.
 */
export async function withSingleflight<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  cacheMisses += 1;
  const promise = loader().finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, promise);
  return promise;
}

export function invalidateHotCacheByPrefix(prefix: string): void {
  const toDelete: string[] = [];
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
      toDelete.push(toL2Key(key));
    }
  }
  if (toDelete.length > 0) {
    void redisDel(...toDelete);
  }
}

export function clearHotCache(): void {
  store.clear();
  inflight.clear();
  cacheHits = 0;
  cacheMisses = 0;
}

export function getHotCacheStats() {
  return {
    entries: store.size,
    inflight: inflight.size,
    hits: cacheHits,
    misses: cacheMisses,
    redis: getMobileRedisStats(),
  };
}
