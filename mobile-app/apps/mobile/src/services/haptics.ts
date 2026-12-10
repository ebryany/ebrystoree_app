import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

/**
 * Umpan balik taktil aman izin.
 * Android: izin VIBRATE dicabut di app.json, jadi hanya `performAndroidHapticsAsync`
 * (View.performHapticFeedback, tanpa izin, mengikuti pengaturan sistem) yang dipakai.
 * iOS: API standar expo-haptics. Web: tidak ada aksi.
 */
function run(android: Haptics.AndroidHaptics, ios: () => Promise<void>): void {
  try {
    if (Platform.OS === "android") {
      void Haptics.performAndroidHapticsAsync(android).catch(() => {});
    } else if (Platform.OS === "ios") {
      void ios().catch(() => {});
    }
  } catch {
    // Haptik tidak boleh pernah menggagalkan interaksi
  }
}

/** Pergantian pilihan: tab, chip, toggle. */
export function hapticTick(): void {
  run(Haptics.AndroidHaptics.Clock_Tick, () => Haptics.selectionAsync());
}

/** Ketukan tombol biasa. */
export function hapticLight(): void {
  run(Haptics.AndroidHaptics.Context_Click, () =>
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  );
}

/** Aksi bermakna: double-tap suka, snap sheet. */
export function hapticMedium(): void {
  run(Haptics.AndroidHaptics.Gesture_Start, () =>
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
  );
}

export function hapticSuccess(): void {
  run(Haptics.AndroidHaptics.Confirm, () =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  );
}

export function hapticError(): void {
  run(Haptics.AndroidHaptics.Reject, () =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
  );
}
