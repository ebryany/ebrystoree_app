import { Platform } from "react-native";
import * as FileSystem from "expo-file-system";
import type { PpobGroupKey } from "@ebrystore/shared";

const RECENT_FILE =
  Platform.OS !== "web" && FileSystem.cacheDirectory
    ? `${FileSystem.cacheDirectory}ebrystore_ppob_recent_v1.json`
    : null;
const WEB_KEY = "ebrystore_ppob_recent_v1";
const MAX_PER_GROUP = 5;

type StoredRecent = {
  userId: string;
  groups: Partial<Record<PpobGroupKey, string[]>>;
};

interface WebStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getWebSessionStorage(): WebStorageLike | null {
  const g = globalThis as { sessionStorage?: WebStorageLike };
  return g.sessionStorage ?? null;
}

async function readStore(userId: string): Promise<StoredRecent> {
  try {
    let raw: string | null = null;
    if (Platform.OS === "web") {
      raw = getWebSessionStorage()?.getItem(WEB_KEY) ?? null;
    } else if (RECENT_FILE) {
      const info = await FileSystem.getInfoAsync(RECENT_FILE);
      if (info.exists) {
        raw = await FileSystem.readAsStringAsync(RECENT_FILE);
      }
    }
    if (!raw) return { userId, groups: {} };
    const parsed = JSON.parse(raw) as StoredRecent;
    // Isolasi ketat antar akun: jangan pernah membaca riwayat nomor milik akun lain.
    if (!parsed || parsed.userId !== userId || typeof parsed.groups !== "object") {
      return { userId, groups: {} };
    }
    return parsed;
  } catch {
    return { userId, groups: {} };
  }
}

export async function readRecentPpobTargetsMobile(
  userId: string | null | undefined,
  group: PpobGroupKey,
): Promise<string[]> {
  if (!userId) return [];
  const store = await readStore(userId);
  const list = store.groups[group];
  if (!Array.isArray(list)) return [];
  return list.filter((v): v is string => typeof v === "string" && v.length >= 5).slice(0, MAX_PER_GROUP);
}

export async function saveRecentPpobTargetMobile(
  userId: string | null | undefined,
  group: PpobGroupKey,
  target: string,
): Promise<string[]> {
  if (!userId) return [];
  const clean = target.trim();
  if (clean.length < 5 || clean.length > 64) return [];

  const store = await readStore(userId);
  const prev = Array.isArray(store.groups[group]) ? store.groups[group]! : [];
  const next = [clean, ...prev.filter((v) => v !== clean)].slice(0, MAX_PER_GROUP);
  const payload: StoredRecent = {
    userId,
    groups: { ...store.groups, [group]: next },
  };
  try {
    const serialized = JSON.stringify(payload);
    if (Platform.OS === "web") {
      getWebSessionStorage()?.setItem(WEB_KEY, serialized);
    } else if (RECENT_FILE) {
      await FileSystem.writeAsStringAsync(RECENT_FILE, serialized);
    }
  } catch {
    // Non-fatal
  }
  return next;
}

/** Wajib dipanggil saat logout agar riwayat nomor PPOB akun sebelumnya bersih total. */
export async function clearPpobRecentTargetsMobile(): Promise<void> {
  try {
    if (Platform.OS === "web") {
      getWebSessionStorage()?.removeItem(WEB_KEY);
    } else if (RECENT_FILE) {
      await FileSystem.deleteAsync(RECENT_FILE, { idempotent: true });
    }
  } catch {
    // Non-fatal
  }
}
