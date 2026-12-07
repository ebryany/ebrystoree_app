import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

/**
 * Adapter sesi terenkripsi berbasis Android Keystore / iOS Keychain pada native.
 * Fallback `sessionStorage` hanya aktif saat preview Expo Web.
 */
type WebStorageLike = {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
};

function getWebSessionStorage(): WebStorageLike | null {
  const g = globalThis as { sessionStorage?: WebStorageLike };
  return g.sessionStorage ?? null;
}

const secureStorageAdapter =
  Platform.OS === "web"
    ? {
        getItem: async (key: string) => getWebSessionStorage()?.getItem(key) ?? null,
        setItem: async (key: string, value: string) => {
          getWebSessionStorage()?.setItem(key, value);
        },
        removeItem: async (key: string) => {
          getWebSessionStorage()?.removeItem(key);
        },
      }
    : {
        getItem: (key: string) => SecureStore.getItemAsync(key),
        setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
        removeItem: (key: string) => SecureStore.deleteItemAsync(key),
      };

export const supabase = createClient(
  SUPABASE_URL || "https://placeholder.supabase.co",
  SUPABASE_ANON_KEY || "placeholder-anon-key",
  {
    auth: {
      storage: secureStorageAdapter,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  },
);

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
