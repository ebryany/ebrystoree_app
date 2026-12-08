/**
 * Bounded in-memory TTL + Stale-While-Revalidate + Singleflight cache for public,
 * non-personalized Mobile API read endpoints.
 *
 * Security invariants:
 * - Never store user-scoped / authenticated payloads (`likedByMe`, `isMine`, wallet, orders).
 * - Bounded to MAX_ENTRIES so memory stays well inside the VPS 256MB ceiling.
 * - Singleflight coalesces thundering-herd concurrent misses into 1 Supabase query.
 */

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

export function getHotCacheSWR<T>(
  key: string,
): { value: T; stale: boolean } | null {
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

export function setHotCache<T>(
  key: string,
  value: T,
  ttlMs = 15_000,
  staleTtlMs = 45_000,
): void {
  if (ttlMs <= 0) return;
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
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}

export function clearHotCache(): void {
  store.clear();
  inflight.clear();
  cacheHits = 0;
  cacheMisses = 0;
}

export function getHotCacheStats(): { entries: number; inflight: number; hits: number; misses: number } {
  return {
    entries: store.size,
    inflight: inflight.size,
    hits: cacheHits,
    misses: cacheMisses,
  };
}
