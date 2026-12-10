import { NativeModules, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";
import type { NotificationCategoryDTO, NotificationSeverityDTO } from "@ebrystore/shared";
import { hapticError, hapticLight, hapticSuccess, hapticTick } from "./haptics";

export type SoundEffect = "notification" | "success" | "tick" | "error";

const SOUND_PREF_KEY = "ebrystore_sound_enabled_v1";

interface SoundPrefStore {
  enabled: boolean;
  hydrated: boolean;
  setEnabled: (next: boolean) => void;
  setHydrated: (enabled: boolean) => void;
}

export const useSoundPrefStore = create<SoundPrefStore>((set) => ({
  enabled: true,
  hydrated: false,
  setEnabled: (enabled) => set({ enabled }),
  setHydrated: (enabled) => set({ enabled, hydrated: true }),
}));

const lastPlayedAt: Record<SoundEffect, number> = {
  notification: 0,
  success: 0,
  tick: 0,
  error: 0,
};

const DEFAULT_VOLUMES: Record<SoundEffect, number> = {
  notification: 0.78,
  success: 0.85,
  tick: 0.48,
  error: 0.62,
};

function getNativeSound(): {
  preload?: () => void;
  play?: (kind: string, volume: number) => void;
} | null {
  if (Platform.OS !== "android") return null;
  const mod = (NativeModules as Record<string, unknown>).EbrySound as
    | { preload?: () => void; play?: (kind: string, volume: number) => void }
    | undefined;
  return mod ?? null;
}

/** Muat preferensi suara pengguna & preload SoundPool native saat aplikasi dibuka. */
export async function initNotificationSounds(): Promise<void> {
  try {
    if (Platform.OS === "web") {
      const g = globalThis as { localStorage?: { getItem(k: string): string | null } };
      const saved = g.localStorage?.getItem(SOUND_PREF_KEY);
      useSoundPrefStore.getState().setHydrated(saved !== "0");
    } else {
      const saved = await SecureStore.getItemAsync(SOUND_PREF_KEY);
      useSoundPrefStore.getState().setHydrated(saved !== "0");
      getNativeSound()?.preload?.();
    }
  } catch {
    useSoundPrefStore.getState().setHydrated(true);
  }
}

/** Simpan preferensi suara aktif/senyap di perangkat. */
export async function setNotificationSoundEnabled(enabled: boolean): Promise<void> {
  useSoundPrefStore.getState().setEnabled(enabled);
  try {
    if (Platform.OS === "web") {
      const g = globalThis as { localStorage?: { setItem(k: string, v: string): void } };
      g.localStorage?.setItem(SOUND_PREF_KEY, enabled ? "1" : "0");
    } else {
      await SecureStore.setItemAsync(SOUND_PREF_KEY, enabled ? "1" : "0");
    }
  } catch {
    // Non-fatal
  }
  if (enabled) {
    playAppSound("notification", { force: true });
  }
}

function playWebChime(kind: SoundEffect): void {
  try {
    const g = globalThis as {
      AudioContext?: new () => any;
      webkitAudioContext?: new () => any;
    };
    const Ctor = g.AudioContext ?? g.webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    const now = ctx.currentTime;
    const notes: Array<{ f: number; t: number; d: number; v: number }> =
      kind === "success"
        ? [
            { f: 1046.5, t: 0, d: 0.16, v: 0.12 },
            { f: 1318.5, t: 0.07, d: 0.18, v: 0.14 },
            { f: 1567.98, t: 0.14, d: 0.24, v: 0.16 },
          ]
        : kind === "tick"
          ? [
              { f: 880, t: 0, d: 0.06, v: 0.08 },
              { f: 1174.66, t: 0.03, d: 0.08, v: 0.1 },
            ]
          : kind === "error"
            ? [
                { f: 293.66, t: 0, d: 0.09, v: 0.11 },
                { f: 220, t: 0.09, d: 0.12, v: 0.12 },
              ]
            : [
                { f: 659.25, t: 0, d: 0.16, v: 0.12 },
                { f: 987.77, t: 0.08, d: 0.2, v: 0.14 },
              ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.f, now + n.t);
      gain.gain.setValueAtTime(0.0001, now + n.t);
      gain.gain.exponentialRampToValueAtTime(n.v, now + n.t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.t);
      osc.stop(now + n.t + n.d + 0.02);
    }
    setTimeout(() => {
      try {
        void ctx.close?.();
      } catch {
        // Ignore
      }
    }, 550);
  } catch {
    // Ignore autoplay restrictions on web
  }
}

/**
 * Putar suara notifikasi / interaksi secara halus & non-blocking:
 * - `notification`: notifikasi masuk (Realtime / push foreground / pesan chat baru)
 * - `success`: pembayaran lunas & top-up berhasil (chime selebrasi)
 * - `tick`: pil checklist ala Threads selesai (follow, keranjang, simpan, hapus)
 * - `error`: kegagalan aksi
 */
export function playAppSound(
  kind: SoundEffect,
  opts?: { force?: boolean; volume?: number },
): void {
  if (!opts?.force && !useSoundPrefStore.getState().enabled) return;
  const now = Date.now();
  if (!opts?.force && now - lastPlayedAt[kind] < 110) return;
  lastPlayedAt[kind] = now;

  if (Platform.OS === "web") {
    playWebChime(kind);
    return;
  }

  const native = getNativeSound();
  if (native?.play) {
    native.play(kind, opts?.volume ?? DEFAULT_VOLUMES[kind]);
  }
}

const ALERT_DEDUP_MS = 15_000;
const alertPlayedAt = new Map<string, number>();

/**
 * Tandai bahwa notifikasi `id` sudah memicu suara/haptik. Mengembalikan `true` hanya pada
 * pemanggilan pertama dalam 15 detik, sehingga push foreground dan Realtime tidak berbunyi ganda.
 */
export function markNotificationAlertPlayed(id: string | null | undefined): boolean {
  if (!id) return true;
  const now = Date.now();
  for (const [key, at] of alertPlayedAt) {
    if (now - at > ALERT_DEDUP_MS) alertPlayedAt.delete(key);
  }
  if (alertPlayedAt.has(id)) return false;
  alertPlayedAt.set(id, now);
  return true;
}

/** Isyarat suara + haptik yang sesuai kategori dan tingkat urgensi notifikasi. */
export function playNotificationCategoryCue(
  category: NotificationCategoryDTO | null | undefined,
  severity: NotificationSeverityDTO | null | undefined,
): void {
  if (severity === "urgent" || severity === "warning") {
    playAppSound("error");
    hapticError();
    return;
  }
  if (category === "social") {
    playAppSound("tick", { volume: 0.5 });
    hapticTick();
    return;
  }
  if (
    severity === "positive" &&
    (category === "finance" || category === "order" || category === "transaction")
  ) {
    playAppSound("success");
    hapticSuccess();
    return;
  }
  playAppSound("notification");
  hapticLight();
}
