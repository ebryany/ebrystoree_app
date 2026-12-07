import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Platform, useColorScheme } from "react-native";
import * as SecureStore from "expo-secure-store";
import { DARK_PALETTE, LIGHT_PALETTE, type EbryPalette } from "./tokens";

export type ThemePreference = "system" | "light" | "dark";

const THEME_STORAGE_KEY = "ebrystore_theme_pref";

function isThemePreference(v: unknown): v is ThemePreference {
  return v === "system" || v === "light" || v === "dark";
}

type WebGlobals = {
  localStorage?: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
  };
  document?: {
    documentElement?: { style?: { backgroundColor?: string; colorScheme?: string } };
    body?: { style?: { backgroundColor?: string } };
  };
};

function getWebGlobals(): WebGlobals {
  return globalThis as unknown as WebGlobals;
}

function readInitialWebTheme(): ThemePreference {
  if (Platform.OS !== "web") return "system";
  try {
    const raw = getWebGlobals().localStorage?.getItem(THEME_STORAGE_KEY);
    if (isThemePreference(raw)) return raw;
  } catch {
    // Abaikan jika storage web tidak tersedia
  }
  return "system";
}

interface ThemeContextValue {
  colors: EbryPalette;
  preference: ThemePreference;
  isDark: boolean;
  setPreference: (next: ThemePreference) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(readInitialWebTheme);

  // Hidrasi preferensi tema persisten di perangkat native (Android/iOS)
  useEffect(() => {
    if (Platform.OS === "web") return;
    let mounted = true;
    void SecureStore.getItemAsync(THEME_STORAGE_KEY)
      .then((saved) => {
        if (mounted && isThemePreference(saved)) {
          setPreferenceState(saved);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    if (Platform.OS === "web") {
      try {
        getWebGlobals().localStorage?.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Abaikan jika mode private menolak localStorage
      }
    } else {
      void SecureStore.setItemAsync(THEME_STORAGE_KEY, next).catch(() => {});
    }
  }, []);

  const resolvedMode: "light" | "dark" =
    preference === "system" ? (systemScheme === "dark" ? "dark" : "light") : preference;

  const colors = resolvedMode === "dark" ? DARK_PALETTE : LIGHT_PALETTE;

  // Sinkronkan warna dasar root browser agar overscroll & scrollbar ikut halus
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const doc = getWebGlobals().document;
    if (!doc) return;
    if (doc.documentElement?.style) {
      doc.documentElement.style.backgroundColor = colors.background;
      doc.documentElement.style.colorScheme = resolvedMode;
    }
    if (doc.body?.style) {
      doc.body.style.backgroundColor = colors.background;
    }
  }, [colors.background, resolvedMode]);

  const toggleTheme = useCallback(() => {
    setPreference(resolvedMode === "dark" ? "light" : "dark");
  }, [resolvedMode, setPreference]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      colors,
      preference,
      isDark: resolvedMode === "dark",
      setPreference,
      toggleTheme,
    }),
    [colors, preference, resolvedMode, setPreference, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme harus dipanggil di dalam ThemeProvider.");
  }
  return ctx;
}
