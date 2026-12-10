import { Platform, type ViewStyle } from "react-native";
import { parsePpobDenomination, type PpobCatalogItemDTO } from "@ebrystore/shared";

/**
 * Palet & bayangan gelap persis bahasa visual GoPay untuk layar native TerasPPOB.
 * Terisolasi di modul TerasPPOB tanpa mengubah tema monokrom layar lain.
 */
export const GOPAY = {
  bg: "#0F1114",
  panel: "#1B1E22",
  card: "#25282D",
  cardFoot: "#141619",
  field: "#15181B",
  navBg: "#16191D",
  line: "rgba(255, 255, 255, 0.075)",
  lineStrong: "rgba(255, 255, 255, 0.16)",
  rimTop: "rgba(255, 255, 255, 0.11)",
  text: "#F6F8FA",
  muted: "#9AA2AD",
  mutedDim: "#6E7681",
  go: "#09B13D",
  goStart: "#27C44A",
  goEnd: "#069635",
  goText: "#25D366",
  select: "#19BD4D",
  greenTint: "#102819",
  ribbonGreen: "#00A82D",
  hematOrange: "#DD6B19",
  hematFold: "#95400A",
  dealGold: "#F5B841",
  dealBgStart: "#372A16",
  dealBgEnd: "#251D10",
  infoStrip: "#D9F1F8",
  infoStripText: "#121A21",
  cyanAccent: "#38BDF8",
  cyanStart: "#30C5E8",
  cyanEnd: "#0B7D9E",
  bannerStart: "#1AAAD0",
  bannerEnd: "#0B7796",
  heroTop: "#0B4C62",
  heroMid: "#117494",
  heroBot: "#083A4E",
  avatarBg: "#213E47",
  danger: "#EF4444",
} as const;

/** Preset shadow khas GoPay: elevasi dalam gelap + highlight rim + glow berwarna pada CTA & FAB. */
export const GOPAY_SHADOWS: Record<string, ViewStyle> = {
  panel: Platform.select({
    ios: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.42,
      shadowRadius: 16,
    },
    android: { elevation: 7, shadowColor: "#000000" },
    default: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.42,
      shadowRadius: 16,
    },
  }) as ViewStyle,

  tile: Platform.select({
    ios: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.36,
      shadowRadius: 8,
    },
    android: { elevation: 4, shadowColor: "#000000" },
    default: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.36,
      shadowRadius: 8,
    },
  }) as ViewStyle,

  card: Platform.select({
    ios: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 5 },
      shadowOpacity: 0.38,
      shadowRadius: 10,
    },
    android: { elevation: 5, shadowColor: "#000000" },
    default: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 5 },
      shadowOpacity: 0.38,
      shadowRadius: 10,
    },
  }) as ViewStyle,

  sheetUp: Platform.select({
    ios: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: -8 },
      shadowOpacity: 0.52,
      shadowRadius: 18,
    },
    android: { elevation: 14, shadowColor: "#000000" },
    default: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: -8 },
      shadowOpacity: 0.52,
      shadowRadius: 18,
    },
  }) as ViewStyle,

  bottomNav: Platform.select({
    ios: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: -6 },
      shadowOpacity: 0.55,
      shadowRadius: 16,
    },
    android: { elevation: 16, shadowColor: "#000000" },
    default: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: -6 },
      shadowOpacity: 0.55,
      shadowRadius: 16,
    },
  }) as ViewStyle,

  fabGlow: Platform.select({
    ios: {
      shadowColor: "#24BBE2",
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.52,
      shadowRadius: 14,
    },
    android: { elevation: 12, shadowColor: "#24BBE2" },
    default: {
      shadowColor: "#24BBE2",
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.52,
      shadowRadius: 14,
    },
  }) as ViewStyle,

  greenCta: Platform.select({
    ios: {
      shadowColor: "#14B845",
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.45,
      shadowRadius: 16,
    },
    android: { elevation: 10, shadowColor: "#14B845" },
    default: {
      shadowColor: "#14B845",
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.45,
      shadowRadius: 16,
    },
  }) as ViewStyle,

  greenAction: Platform.select({
    ios: {
      shadowColor: "#14B845",
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.38,
      shadowRadius: 8,
    },
    android: { elevation: 5, shadowColor: "#14B845" },
    default: {
      shadowColor: "#14B845",
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.38,
      shadowRadius: 8,
    },
  }) as ViewStyle,

  ribbon: Platform.select({
    ios: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.42,
      shadowRadius: 4,
    },
    android: { elevation: 5, shadowColor: "#000000" },
    default: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.42,
      shadowRadius: 4,
    },
  }) as ViewStyle,
};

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
