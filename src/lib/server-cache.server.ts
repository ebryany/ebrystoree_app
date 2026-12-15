/**
 * Cache 2-lapis berbatas (L1 in-memory bounded Map + singleflight, L2 Valkey/Redis terbagi
 * lintas worker `ebrystore` port 3000 & `ebrystore-worker2` port 3001).
 *
 * Jaminan keamanan & keandalan:
 * - Hanya namespace publik non-rahasia (`catalog:*`, `terasppob*`, `mobile:*`, `tx-settings`)
 *   yang disimpan di Valkey L2; namespace sensitif berisi konfigurasi rahasia tetap di L1 saja.
 * - `clearServerCache(namespace)` melakukan invalidasi O(1) via counter epoch di Valkey +
 *   broadcast Pub/Sub agar Worker 1 dan Worker 2 serempak membersihkan L1 dalam < 2ms.
 * - Kegagalan atau ketiadaan Valkey otomatis fallback mulus ke L1 + loader tanpa error.
 */
import { createHash } from "node:crypto";
import { withTimeout } from "./circuit-breaker.server";
import {
  getRedisCacheClient,
  onRemoteCacheInvalidation,
  publishCacheInvalidation,
} from "./redis.server";

type CacheEntry<T> = {
  at: number;
  value: T;
};

type NamespaceStore = {
  entries: Map<string, CacheEntry<unknown>>;
  inflight: Map<string, Promise<unknown>>;
};

const stores = new Map<string, NamespaceStore>();
const l2Epochs = new Map<string, { epoch: number; syncedAt: number }>();

const SHARED_L2_PREFIXES = [
  "catalog:",
  "terasppob",
  "mobile:",
  "tx-settings",
  "public-settings",
  "store-presence",
];

/**
 * Ekspansi namespace agregat & alias lama (mis. `clearServerCache("catalog")`,
 * `clearServerCache("mobile")`, atau `clearServerCache("catalog:home")`) agar
 * invalidasi L1 & L2 Valkey tidak pernah menjadi silent no-op lintas worker.
 */
const KNOWN_NAMESPACE_EXPANSIONS: Record<string, readonly string[]> = {
  catalog: [
    "catalog:home",
    "catalog:shelves",
    "catalog:home-ecosystem-stats",
    "catalog:products",
    "catalog:product",
    "catalog:categories",
    "catalog:platform-services",
    "catalog:marketplace-services",
    "catalog:store",
    "catalog:articles",
  ],
  "catalog:home": ["catalog:home", "catalog:shelves", "catalog:home-ecosystem-stats"],
  mobile: [
    "mobile:bootstrap",
    "mobile:home",
    "mobile:products",
    "mobile:services",
    "mobile:store",
    "mobile:config",
  ],
  terasppob: ["terasppob", "terasppob:pln", "terasppob:buyer-catalog"],
};

function matchesNamespacePattern(candidate: string, pattern: string): boolean {
  if (candidate === pattern) return true;
  if (pattern.endsWith(":")) return candidate.startsWith(pattern);
  return candidate.startsWith(`${pattern}:`);
}

function expandInvalidationTargets(namespace: string): string[] {
  const targets = new Set<string>([namespace]);
  const mapped = KNOWN_NAMESPACE_EXPANSIONS[namespace];
  if (mapped) {
    for (const item of mapped) targets.add(item);
  }
  for (const key of stores.keys()) {
    if (matchesNamespacePattern(key, namespace)) targets.add(key);
  }
  for (const key of l2Epochs.keys()) {
    if (matchesNamespacePattern(key, namespace)) targets.add(key);
  }
  return Array.from(targets);
}

const EPOCH_SYNC_TTL_MS = 5_000;
const MAX_L2_PAYLOAD_BYTES = 512 * 1024; // 512 KB cap agar tidak membanjiri Valkey 128 MB

let l1Hits = 0;
let l2Hits = 0;
let swrHits = 0;
let staleFallbackHits = 0;
let misses = 0;

function isSharedL2Namespace(namespace: string, override?: boolean): boolean {
  if (typeof override === "boolean") return override;
  return SHARED_L2_PREFIXES.some((prefix) => namespace === prefix || namespace.startsWith(prefix));
}

function getStore(namespace: string): NamespaceStore {
  let store = stores.get(namespace);
  if (!store) {
    store = { entries: new Map(), inflight: new Map() };
    stores.set(namespace, store);
  }
  return store;
}

function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 24);
}

function epochRedisKey(namespace: string): string {
  return `ebry:c:v:${namespace}`;
}

function dataRedisKey(namespace: string, epoch: number, key: string): string {
  return `ebry:c:d:${namespace}:${epoch}:${hashKey(key)}`;
}

async function resolveNamespaceEpoch(namespace: string): Promise<number> {
  const now = Date.now();
  const cached = l2Epochs.get(namespace);
  if (cached && now - cached.syncedAt < EPOCH_SYNC_TTL_MS) {
    return cached.epoch;
  }
  const client = getRedisCacheClient();
  if (!client || client.status !== "ready") {
    return cached?.epoch ?? 0;
  }
  try {
    const raw = await client.get(epochRedisKey(namespace));
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    const epoch = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    l2Epochs.set(namespace, { epoch, syncedAt: now });
    return epoch;
  } catch {
    return cached?.epoch ?? 0;
  }
}

// Dengarkan broadcast invalidasi dari worker lain (port 3000 <-> port 3001)
onRemoteCacheInvalidation((ns) => {
  if (ns === "*") {
    stores.clear();
    l2Epochs.clear();
    return;
  }
  for (const target of expandInvalidationTargets(ns)) {
    stores.delete(target);
    l2Epochs.delete(target);
  }
});

export interface ServerCacheOptions<T> {
  maxEntries?: number;
  shouldCache?: (value: T) => boolean;
  /** Paksa aktifkan atau matikan cerminan Valkey L2 untuk namespace ini. */
  sharedL2?: boolean;
  /**
   * Jendela Stale-While-Revalidate (ms) setelah `ttlMs` habis.
   * Selama masih berada di jendela `ttlMs + staleTtlMs`, data lama langsung dikirim (<1ms)
   * sambil 1 proses singleflight menyegarkan cache di latar belakang.
   * Default: otomatis aktif untuk namespace publik L2 (`max(ttlMs * 4, 180_000)`), `0` untuk privat.
   */
  staleTtlMs?: number;
  /** Batas waktu pemuatan upstream (ms) agar singleflight tidak macet tak terbatas. */
  timeoutMs?: number;
}

export async function getOrLoad<T>(
  namespace: string,
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  options: ServerCacheOptions<T> = {},
): Promise<T> {
  const store = getStore(namespace);
  const now = Date.now();
  const maxEntries = options.maxEntries ?? 64;
  const shouldCache = options.shouldCache ?? (() => true);
  const useL2 = isSharedL2Namespace(namespace, options.sharedL2);
  const staleTtlMs =
    typeof options.staleTtlMs === "number"
      ? Math.max(0, options.staleTtlMs)
      : useL2 && ttlMs > 0
        ? Math.max(ttlMs * 4, 180_000)
        : 0;
  const totalWindowMs = ttlMs + staleTtlMs;

  const writeL1 = (value: T, at = Date.now()) => {
    if (store.entries.size >= maxEntries && !store.entries.has(key)) {
      const oldestKey = store.entries.keys().next().value;
      if (oldestKey !== undefined) store.entries.delete(oldestKey);
    }
    store.entries.set(key, { at, value });
  };

  const writeL2Async = (value: T, at: number) => {
    const client = useL2 ? getRedisCacheClient() : null;
    if (!client || client.status !== "ready" || totalWindowMs <= 0) return;
    void (async () => {
      try {
        const serialized = JSON.stringify({ v: value, at });
        if (Buffer.byteLength(serialized, "utf8") <= MAX_L2_PAYLOAD_BYTES) {
          const epoch = await resolveNamespaceEpoch(namespace);
          await client.set(
            dataRedisKey(namespace, epoch, key),
            serialized,
            "PX",
            totalWindowMs,
          );
        }
      } catch {
        // Non-fatal: L1 tetap valid
      }
    })();
  };

  const runLoader = () =>
    options.timeoutMs && options.timeoutMs > 0
      ? withTimeout(loader, options.timeoutMs, `cache:${namespace}`)
      : loader();

  const triggerBackgroundRevalidate = () => {
    if (store.inflight.has(key)) return;
    const bgTask = (async () => {
      try {
        const fresh = await runLoader();
        if (shouldCache(fresh)) {
          const refreshedAt = Date.now();
          writeL1(fresh, refreshedAt);
          writeL2Async(fresh, refreshedAt);
        }
        return fresh;
      } catch {
        // Kegagalan revalidasi latar belakang ditelan aman; entri stale tetap menjaga layanan responsif.
        return undefined as unknown as T;
      } finally {
        store.inflight.delete(key);
      }
    })();
    store.inflight.set(key, bgTask);
    void bgTask;
  };

  const hit = store.entries.get(key) as CacheEntry<T> | undefined;
  if (hit) {
    const age = now - hit.at;
    if (age < ttlMs) {
      l1Hits += 1;
      return hit.value;
    }
    if (staleTtlMs > 0 && age < totalWindowMs) {
      swrHits += 1;
      triggerBackgroundRevalidate();
      return hit.value;
    }
  }

  const pending = store.inflight.get(key) as Promise<T> | undefined;
  if (pending) {
    return pending;
  }

  let handedOffToSwr = false;
  const task = (async () => {
    try {
      // L2 Valkey lookup (terbagi lintas Worker 1 & Worker 2, mendukung SWR lintas worker)
      const client = useL2 ? getRedisCacheClient() : null;
      if (client && client.status === "ready") {
        try {
          const epoch = await resolveNamespaceEpoch(namespace);
          const raw = await client.get(dataRedisKey(namespace, epoch, key));
          if (raw) {
            const parsed = JSON.parse(raw) as { v: T; at?: number };
            if (parsed && "v" in parsed && shouldCache(parsed.v)) {
              const entryAt =
                typeof parsed.at === "number" && Number.isFinite(parsed.at) ? parsed.at : Date.now();
              const age = Date.now() - entryAt;
              if (age < ttlMs) {
                l2Hits += 1;
                writeL1(parsed.v, entryAt);
                return parsed.v;
              }
              if (staleTtlMs > 0 && age < totalWindowMs) {
                swrHits += 1;
                writeL1(parsed.v, entryAt);
                // Bebaskan inflight dulu sebelum memicu revalidasi latar belakang
                store.inflight.delete(key);
                handedOffToSwr = true;
                triggerBackgroundRevalidate();
                return parsed.v;
              }
            }
          }
        } catch {
          // Fallback diam-diam ke loader bila L2 timeout / JSON rusak
        }
      }

      misses += 1;
      try {
        const value = await runLoader();
        if (shouldCache(value)) {
          const savedAt = Date.now();
          writeL1(value, savedAt);
          writeL2Async(value, savedAt);
        }
        return value;
      } catch (err) {
        // Stale-on-Error: jika upstream gagal namun kita masih punya salinan sebelumnya yang valid,
        // kembalikan salinan tersebut agar halaman publik tidak meledak 500.
        if (hit && staleTtlMs > 0) {
          staleFallbackHits += 1;
          return hit.value;
        }
        throw err;
      }
    } finally {
      if (!handedOffToSwr) {
        store.inflight.delete(key);
      }
    }
  })();

  store.inflight.set(key, task);
  return task;
}

export function clearServerCache(namespace?: string) {
  const client = getRedisCacheClient();
  if (namespace) {
    const targets = expandInvalidationTargets(namespace);
    for (const target of targets) {
      stores.delete(target);
      l2Epochs.delete(target);
    }
    if (client && client.status === "ready") {
      for (const target of targets) {
        if (isSharedL2Namespace(target)) {
          void client.incr(epochRedisKey(target)).catch(() => {});
        }
      }
      publishCacheInvalidation(namespace);
    }
    return;
  }
  const existingNamespaces = Array.from(stores.keys());
  stores.clear();
  l2Epochs.clear();
  if (client && client.status === "ready") {
    for (const ns of existingNamespaces) {
      if (isSharedL2Namespace(ns)) {
        void client.incr(epochRedisKey(ns)).catch(() => {});
      }
    }
    publishCacheInvalidation("*");
  }
}

export function getServerCacheStats() {
  let l1Entries = 0;
  let inflight = 0;
  for (const s of stores.values()) {
    l1Entries += s.entries.size;
    inflight += s.inflight.size;
  }
  return {
    namespaces: stores.size,
    l1Entries,
    inflight,
    l1Hits,
    l2Hits,
    swrHits,
    staleFallbackHits,
    misses,
  };
}
