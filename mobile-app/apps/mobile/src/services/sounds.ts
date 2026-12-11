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
  success: 0.9,
  tick: 0.48,
  error: 0.62,
};

let sharedWebAudioCtx: any = null;

function getOrCreateWebAudioContext(): any | null {
  if (Platform.OS !== "web") return null;
  try {
    const g = globalThis as {
      AudioContext?: new () => any;
      webkitAudioContext?: new () => any;
    };
    const Ctor = g.AudioContext ?? g.webkitAudioContext;
    if (!Ctor) return null;
    if (!sharedWebAudioCtx || sharedWebAudioCtx.state === "closed") {
      sharedWebAudioCtx = new Ctor();
    }
    return sharedWebAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Panggil tepat di dalam handler `onPress` tombol Bayar/Checkout agar browser
 * mengizinkan pemutaran chime sukses setelah respons API selesai (anti blokir autoplay).
 */
export function unlockWebAudio(): void {
  if (Platform.OS !== "web") return;
  try {
    const ctx = getOrCreateWebAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume?.();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.00001, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.01);
  } catch {
    // Non-fatal
  }
}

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
    unlockWebAudio();
    playAppSound("notification", { force: true });
  }
}

function playWebChime(kind: SoundEffect): void {
  try {
    const ctx = getOrCreateWebAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume?.();
    }
    const now = ctx.currentTime;
    const notes: Array<{
      f: number;
      t: number;
      d: number;
      v: number;
      type?: "sine" | "triangle";
    }> =
      kind === "success"
        ? [
            // Chime selebrasi harmonik ala Apple Pay / fintech premium (C6 -> E6 -> G6 -> C7 kristal)
            { f: 1046.5, t: 0, d: 0.22, v: 0.13, type: "triangle" },
            { f: 1318.51, t: 0.065, d: 0.24, v: 0.14, type: "sine" },
            { f: 1567.98, t: 0.13, d: 0.28, v: 0.15, type: "triangle" },
            { f: 2093.0, t: 0.195, d: 0.42, v: 0.14, type: "sine" },
            { f: 1046.5, t: 0.195, d: 0.36, v: 0.06, type: "sine" },
          ]
        : kind === "tick"
          ? [
              { f: 880, t: 0, d: 0.06, v: 0.08, type: "sine" },
              { f: 1174.66, t: 0.03, d: 0.08, v: 0.1, type: "sine" },
            ]
          : kind === "error"
            ? [
                { f: 293.66, t: 0, d: 0.09, v: 0.11, type: "triangle" },
                { f: 220, t: 0.09, d: 0.14, v: 0.12, type: "triangle" },
              ]
            : [
                { f: 659.25, t: 0, d: 0.16, v: 0.12, type: "sine" },
                { f: 987.77, t: 0.08, d: 0.2, v: 0.14, type: "sine" },
              ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type ?? "sine";
      osc.frequency.setValueAtTime(n.f, now + n.t);
      gain.gain.setValueAtTime(0.0001, now + n.t);
      gain.gain.exponentialRampToValueAtTime(n.v, now + n.t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.t);
      osc.stop(now + n.t + n.d + 0.03);
    }
  } catch {
    // Ignore autoplay restrictions on web
  }
}

/**
 * Putar suara notifikasi / interaksi secara halus & non-blocking:
 * - `notification`: notifikasi masuk (Realtime / push foreground / pesan chat baru)
 * - `success`: pembayaran lunas & top-up berhasil (chime selebrasi harmonik)
 * - `tick`: pil checklist selesai (follow, keranjang, simpan, salin, hapus)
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
