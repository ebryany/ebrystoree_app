import { useMemo } from "react";
import { Platform, type ViewStyle } from "react-native";
import { parsePpobDenomination, type PpobCatalogItemDTO } from "@ebrystore/shared";
import { useTheme } from "../../theme/ThemeProvider";

export interface PpobPalette {
  isDark: boolean;
  bg: string;
  panel: string;
  card: string;
  cardFoot: string;
  field: string;
  line: string;
  lineStrong: string;
  rimTop: string;
  text: string;
  muted: string;
  mutedDim: string;
  primary: string;
  primaryFg: string;
  primarySoft: string;
  heroTop: string;
  heroMid: string;
  heroBot: string;
  heroGlass: string;
  heroGlassBorder: string;
  ribbonBg: string;
  ribbonFg: string;
  hematOrange: string;
  hematFold: string;
  dealText: string;
  dealBgStart: string;
  dealBgEnd: string;
  infoStripBg: string;
  infoStripText: string;
  success: string;
  successSoft: string;
  avatarBg: string;
  avatarFg: string;
  danger: string;
  dangerSoft: string;
}

export interface PpobShadowSet {
  panel: ViewStyle;
  tile: ViewStyle;
  card: ViewStyle;
  sheetUp: ViewStyle;
  cta: ViewStyle;
  ribbon: ViewStyle;
}

const LIGHT_PPOB: PpobPalette = {
  isDark: false,
  bg: "#F3F4F6",
  panel: "#FFFFFF",
  card: "#F7F8FA",
  cardFoot: "#EEF1F5",
  field: "#F4F6F9",
  line: "#E8ECF2",
  lineStrong: "#D4DCE6",
  rimTop: "rgba(255, 255, 255, 0.95)",
  text: "#111418",
  muted: "#64748B",
  mutedDim: "#94A3B8",
  primary: "#111418",
  primaryFg: "#FFFFFF",
  primarySoft: "rgba(17, 20, 24, 0.07)",
  heroTop: "#111418",
  heroMid: "#1B2028",
  heroBot: "#0C0E12",
  heroGlass: "rgba(255, 255, 255, 0.11)",
  heroGlassBorder: "rgba(255, 255, 255, 0.18)",
  ribbonBg: "#111418",
  ribbonFg: "#FFFFFF",
  hematOrange: "#EA580C",
  hematFold: "#9A3412",
  dealText: "#9A5B04",
  dealBgStart: "#FFF8EB",
  dealBgEnd: "#FEF0D2",
  infoStripBg: "#EEF2F7",
  infoStripText: "#1E293B",
  success: "#0B6158",
  successSoft: "#E8F6F4",
  avatarBg: "#EEF1F5",
  avatarFg: "#111418",
  danger: "#DC2626",
  dangerSoft: "#FDECEC",
};

const DARK_PPOB: PpobPalette = {
  isDark: true,
  bg: "#0A0A0A",
  panel: "#141518",
  card: "#1C1E23",
  cardFoot: "#101115",
  field: "#17191E",
  line: "rgba(255, 255, 255, 0.085)",
  lineStrong: "rgba(255, 255, 255, 0.18)",
  rimTop: "rgba(255, 255, 255, 0.12)",
  text: "#F5F7FA",
  muted: "#9AA2AD",
  mutedDim: "#6E7681",
  primary: "#F5F5F7",
  primaryFg: "#0A0A0A",
  primarySoft: "rgba(255, 255, 255, 0.10)",
  heroTop: "#161920",
  heroMid: "#1D222B",
  heroBot: "#0E1015",
  heroGlass: "rgba(255, 255, 255, 0.10)",
  heroGlassBorder: "rgba(255, 255, 255, 0.18)",
  ribbonBg: "#F5F5F7",
  ribbonFg: "#0A0A0A",
  hematOrange: "#EA580C",
  hematFold: "#9A3412",
  dealText: "#F5C451",
  dealBgStart: "#332815",
  dealBgEnd: "#231C0F",
  infoStripBg: "#1B1F27",
  infoStripText: "#E2E8F0",
  success: "#6EE7B7",
  successSoft: "rgba(16, 185, 129, 0.16)",
  avatarBg: "#23262E",
  avatarFg: "#F5F7FA",
  danger: "#F87171",
  dangerSoft: "#2C1518",
};

function makeShadow(
  offsetY: number,
  radius: number,
  opacity: number,
  elevation: number,
): ViewStyle {
  return Platform.select({
    android: { elevation, shadowColor: "#000000" },
    default: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: offsetY },
      shadowOpacity: opacity,
      shadowRadius: radius,
    },
  }) as ViewStyle;
}

const LIGHT_SHADOWS: PpobShadowSet = {
  panel: makeShadow(4, 14, 0.055, 2),
  tile: makeShadow(2, 6, 0.045, 1),
  card: makeShadow(3, 10, 0.05, 2),
  sheetUp: makeShadow(-4, 14, 0.08, 6),
  cta: makeShadow(6, 16, 0.18, 6),
  ribbon: makeShadow(2, 4, 0.18, 3),
};

const DARK_SHADOWS: PpobShadowSet = {
  panel: makeShadow(8, 16, 0.42, 6),
  tile: makeShadow(4, 8, 0.34, 3),
  card: makeShadow(5, 10, 0.36, 4),
  sheetUp: makeShadow(-8, 18, 0.5, 12),
  cta: makeShadow(8, 16, 0.4, 8),
  ribbon: makeShadow(2, 4, 0.4, 4),
};

/**
 * Hook tema TerasPPOB yang menyatu otomatis dengan mode Terang/Gelap Teras Sosial.
 */
export function usePpobTheme(): { palette: PpobPalette; shadows: PpobShadowSet } {
  const { isDark } = useTheme();
  return useMemo(
    () => ({
      palette: isDark ? DARK_PPOB : LIGHT_PPOB,
      shadows: isDark ? DARK_SHADOWS : LIGHT_SHADOWS,
    }),
    [isDark],
  );
}

export interface MobilePpobPricing {
  headline: string;
  strikePrice: number | null;
  savings: number;
  isDeal: boolean;
}

export function computeMobilePpobPricing(item: PpobCatalogItemDTO): MobilePpobPricing {
  const denom = parsePpobDenomination(item.displayName, item.brand, item.category, item.type);
  const price = item.sellingPriceIdr;
  const retail =
    typeof item.retailPriceIdr === "number" && item.retailPriceIdr > price
      ? item.retailPriceIdr
      : null;
  const face = denom.faceValueIdr !== null && denom.faceValueIdr > price ? denom.faceValueIdr : null;
  const strikePrice = retail ?? face;
  const savings = strikePrice ? strikePrice - price : 0;
  const isDeal = savings > 0 && savings >= Math.max(500, Math.round(price * 0.04));
  return { headline: denom.headline, strikePrice, savings, isDeal };
}
