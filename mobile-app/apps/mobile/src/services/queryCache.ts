import { Platform } from "react-native";
import * as FileSystem from "expo-file-system";
import type { QueryClient } from "@tanstack/react-query";
import { clearPpobRecentTargetsMobile } from "./ppobRecent";

const CACHE_FILE =
  Platform.OS !== "web" && FileSystem.cacheDirectory
    ? `${FileSystem.cacheDirectory}ebrystore_query_cache_v1.json`
    : null;
const WEB_KEY = "ebrystore_query_cache_v1";
const MAX_AGE_MS = 1000 * 60 * 60 * 12; // 12 jam

/**
 * Daftar prefix query yang aman dan bermanfaat untuk instant-launch cache (stale-while-revalidate).
 * Data sensitif privat (kode lisensi, detail chat, bukti pembayaran) tidak pernah di-cache ke disk.
 */
const PERSIST_PREFIXES = new Set([
  "catalog-home",
  "teras-feed",
  "teras-notes",
  "catalog-products",
  "catalog-services",
  "home-products",
  "home-services",
  "home-stores",
  "bootstrap",
  "buyer-orders",
  "seller-overview",
]);

type StoredEnvelope = {
  savedAt: number;
  userId: string | null;
  entries: Array<{ key: unknown[]; data: unknown; dataUpdatedAt: number }>;
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function shouldPersistKey(queryKey: readonly unknown[]): boolean {
  const head = queryKey[0];
  return typeof head === "string" && PERSIST_PREFIXES.has(head);
}

interface WebStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getWebSessionStorage(): WebStorageLike | null {
  const g = globalThis as { sessionStorage?: WebStorageLike };
  return g.sessionStorage ?? null;
}

/** Muat snapshot cache terakhir dari disk agar layar langsung tampil instan (<100ms) saat aplikasi dibuka. */
export async function hydrateQueryDiskCache(
  queryClient: QueryClient,
  expectedUserId: string | null,
): Promise<void> {
  try {
    let raw: string | null = null;
    if (Platform.OS === "web") {
      raw = getWebSessionStorage()?.getItem(WEB_KEY) ?? null;
    } else if (CACHE_FILE) {
      const info = await FileSystem.getInfoAsync(CACHE_FILE);
      if (info.exists) {
        raw = await FileSystem.readAsStringAsync(CACHE_FILE);
      }
    }
    if (!raw) return;

    const parsed = JSON.parse(raw) as StoredEnvelope;
    if (!parsed || typeof parsed.savedAt !== "number" || !Array.isArray(parsed.entries)) return;
    if (Date.now() - parsed.savedAt > MAX_AGE_MS) return;

    // Isolasi antar akun: jangan pernah hidratasi cache milik akun lain.
    if (parsed.userId && parsed.userId !== expectedUserId) return;

    for (const item of parsed.entries) {
      if (!Array.isArray(item.key) || !shouldPersistKey(item.key)) continue;
      const head = item.key[0];
      if ((head === "bootstrap" || head === "buyer-orders") && !expectedUserId) continue;
      if (queryClient.getQueryData(item.key) === undefined) {
        queryClient.setQueryData(item.key, item.data, {
          updatedAt: item.dataUpdatedAt || parsed.savedAt,
        });
      }
    }
  } catch {
    // Abaikan cache korup secara fail-safe
  }
}

/** Jadwalkan penyimpanan snapshot query terpilih secara debounced (tidak membebani render UI). */
export function scheduleSaveQueryDiskCache(
  queryClient: QueryClient,
  userId: string | null,
): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void writeQueryDiskCache(queryClient, userId);
  }, 1500);
}

async function writeQueryDiskCache(
  queryClient: QueryClient,
  userId: string | null,
): Promise<void> {
  try {
    const entries: StoredEnvelope["entries"] = [];
    for (const q of queryClient.getQueryCache().getAll()) {
      if (q.state.status !== "success" || q.state.data === undefined) continue;
      if (!shouldPersistKey(q.queryKey)) continue;
      entries.push({
        key: [...q.queryKey],
        data: q.state.data,
        dataUpdatedAt: q.state.dataUpdatedAt,
      });
      if (entries.length >= 16) break;
    }

    const payload = JSON.stringify({
      savedAt: Date.now(),
      userId,
      entries,
    } satisfies StoredEnvelope);

    if (payload.length > 800_000) return;

    if (Platform.OS === "web") {
      getWebSessionStorage()?.setItem(WEB_KEY, payload);
    } else if (CACHE_FILE) {
      await FileSystem.writeAsStringAsync(CACHE_FILE, payload);
    }
  } catch {
    // Non-fatal
  }
}

/** Wajib dipanggil saat logout agar tidak ada sisa cache akun sebelumnya di perangkat. */
export async function clearQueryDiskCache(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  try {
    if (Platform.OS === "web") {
      getWebSessionStorage()?.removeItem(WEB_KEY);
    } else if (CACHE_FILE) {
      await FileSystem.deleteAsync(CACHE_FILE, { idempotent: true });
    }
    await clearPpobRecentTargetsMobile();
  } catch {
    // Non-fatal
  }
}
