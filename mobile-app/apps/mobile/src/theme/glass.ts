import { Platform, type ViewStyle } from "react-native";

export type GlassVariant = "surface" | "dock" | "drawer" | "floatingDark" | "card";

/**
 * Helper gaya iOS frosted glassmorphism lintas-platform (Web + Android/iOS):
 * - Web: memakai `backdropFilter: blur(...) saturate(180%)` asli agar latar di baliknya benar-benar buram halus.
 * - Native: memakai latar translusen terkalibrasi + garis tepi spekular tipis agar tetap 60/120fps tanpa overhead ekstra.
 */
export function iosGlassStyle(isDark: boolean, variant: GlassVariant = "surface"): ViewStyle {
  const isWeb = Platform.OS === "web";

  if (variant === "floatingDark") {
    return {
      backgroundColor: isWeb ? "rgba(17, 20, 24, 0.52)" : "rgba(17, 20, 24, 0.64)",
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.22)",
      ...(isWeb
        ? ({
            backdropFilter: "blur(16px) saturate(160%)",
            WebkitBackdropFilter: "blur(16px) saturate(160%)",
          } as unknown as ViewStyle)
        : {}),
    };
  }

  if (variant === "dock") {
    return {
      backgroundColor: isDark
        ? isWeb
          ? "rgba(18, 19, 24, 0.78)"
          : "rgba(18, 19, 24, 0.94)"
        : isWeb
          ? "rgba(255, 255, 255, 0.80)"
          : "rgba(255, 255, 255, 0.95)",
      borderWidth: 1,
      borderColor: isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(17, 20, 24, 0.08)",
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: isDark ? 0.42 : 0.12,
      shadowRadius: 24,
      elevation: 12,
      ...(isWeb
        ? ({
            backdropFilter: "blur(24px) saturate(190%)",
            WebkitBackdropFilter: "blur(24px) saturate(190%)",
            boxShadow: isDark
              ? "0 12px 32px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.12)"
              : "0 10px 30px rgba(17,20,24,0.12), inset 0 1px 0 rgba(255,255,255,0.85)",
          } as unknown as ViewStyle)
        : {}),
    };
  }

  if (variant === "drawer") {
    return {
      backgroundColor: isDark
        ? isWeb
          ? "rgba(15, 16, 20, 0.84)"
          : "rgba(15, 16, 20, 0.97)"
        : isWeb
          ? "rgba(248, 249, 251, 0.86)"
          : "rgba(248, 249, 251, 0.98)",
      borderColor: isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(17, 20, 24, 0.08)",
      ...(isWeb
        ? ({
            backdropFilter: "blur(28px) saturate(185%)",
            WebkitBackdropFilter: "blur(28px) saturate(185%)",
            boxShadow: isDark
              ? "8px 0 36px rgba(0,0,0,0.55)"
              : "8px 0 32px rgba(17,20,24,0.12)",
          } as unknown as ViewStyle)
        : {}),
    };
  }

  if (variant === "card") {
    return {
      backgroundColor: isDark
        ? isWeb
          ? "rgba(255, 255, 255, 0.06)"
          : "rgba(255, 255, 255, 0.07)"
        : isWeb
          ? "rgba(255, 255, 255, 0.78)"
          : "#FFFFFF",
      borderWidth: 1,
      borderColor: isDark ? "rgba(255, 255, 255, 0.10)" : "rgba(255, 255, 255, 0.9)",
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: isDark ? 0.2 : 0.04,
      shadowRadius: 8,
      elevation: 1,
      ...(isWeb
        ? ({
            backdropFilter: "blur(14px)",
            WebkitBackdropFilter: "blur(14px)",
            boxShadow: isDark
              ? "inset 0 1px 0 rgba(255,255,255,0.08)"
              : "0 2px 10px rgba(17,20,24,0.04), inset 0 1px 0 rgba(255,255,255,0.95)",
          } as unknown as ViewStyle)
        : {}),
    };
  }

  // default "surface" (top bar / translucent sheet header)
  return {
    backgroundColor: isDark
      ? isWeb
        ? "rgba(10, 10, 12, 0.84)"
        : "rgba(10, 10, 12, 0.96)"
      : isWeb
        ? "rgba(255, 255, 255, 0.86)"
        : "rgba(255, 255, 255, 0.97)",
    ...(isWeb
      ? ({
          backdropFilter: "blur(20px) saturate(180%)",
          WebkitBackdropFilter: "blur(20px) saturate(180%)",
        } as unknown as ViewStyle)
      : {}),
  };
}
