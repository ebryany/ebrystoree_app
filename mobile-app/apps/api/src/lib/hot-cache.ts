/**
 * Bounded in-memory TTL cache for public, non-personalized Mobile API read endpoints
 * (`GET /v1/catalog/home`, `GET /v1/catalog/products`, `GET /v1/catalog/services`,
 * and unauthenticated `GET /v1/teras/feed` / `GET /v1/teras/notes`).
 *
 * Security invariants:
 * - Never store user-scoped / authenticated payloads (`likedByMe`, `isMine`, wallet, orders).
 * - Bounded to MAX_ENTRIES so memory stays well inside the VPS 256MB ceiling.
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const MAX_ENTRIES = 120;
const store = new Map<string, CacheEntry<unknown>>();

export function getHotCache<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setHotCache<T>(key: string, value: T, ttlMs = 15_000): void {
  if (ttlMs <= 0) return;
  if (store.has(key)) {
    store.delete(key);
  } else if (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) {
      store.delete(oldestKey);
    }
  }
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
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
}
