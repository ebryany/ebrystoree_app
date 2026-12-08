import { Platform, Text, TextInput } from "react-native";

let configured = false;

/**
 * Safeguard tipografi lintas-OEM Android (khususnya Realme/OPPO ColorOS, OnePlus OxygenOS,
 * dan Xiaomi MIUI pada React Native Fabric):
 * - Mencegah pemotongan 1-2 karakter terakhir pada font kustom (`Teras` -> `Tera`, `Masuk` -> `Masu`)
 *   akibat mismatch metrik line-breaker Android dengan `textBreakStrategy="simple"`.
 * - Membatasi `maxFontSizeMultiplier` ke 1.15 agar tab bar, pill filter, dan header tetap
 *   terbaca tanpa pecah saat pengguna memakai ukuran font sistem besar.
 */
export function configureGlobalTypography(): void {
  if (configured) return;
  configured = true;

  const TextAny = Text as unknown as { defaultProps?: Record<string, unknown> };
  const InputAny = TextInput as unknown as { defaultProps?: Record<string, unknown> };

  TextAny.defaultProps = {
    ...(TextAny.defaultProps ?? {}),
    maxFontSizeMultiplier: 1.15,
    ...(Platform.OS === "android" ? { textBreakStrategy: "simple" } : {}),
  };

  InputAny.defaultProps = {
    ...(InputAny.defaultProps ?? {}),
    maxFontSizeMultiplier: 1.15,
  };
}
