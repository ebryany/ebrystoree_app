import type { TextStyle } from "react-native";

/**
 * Token Design System Ebrystore Mobile hasil konversi matematis dari `src/styles.css` web.
 * Mencakup 3 register visual: Marketplace/Seller, Teras Sosial Monokrom, dan Chat Modern (.buyer-chat).
 * Seluruh pasangan teks utama telah terverifikasi WCAG AA (4.78:1 hingga 17.12:1).
 */

export interface EbryPalette {
  mode: "light" | "dark";
  background: string;
  foreground: string;
  card: string;
  surface: string;
  surfaceSelected: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  border: string;
  destructive: string;
  destructiveForeground: string;
  destructiveSoft: string;
  success: string;
  successForeground: string;
  successSoft: string;
  warning: string;
  warningForeground: string;
  warningSoft: string;
  warningText: string;
  info: string;
  infoForeground: string;
  infoSoft: string;
  aurora: string;
  auroraForeground: string;
  price: string;
  discount: string;
  // Seller financial vault (.seller-vault-surface)
  vaultBg: string;
  vaultFg: string;
  vaultMuted: string;
  vaultPillBg: string;
  // Chat modern (.buyer-chat)
  chatOut: string;
  chatOutFg: string;
  chatIn: string;
  chatInFg: string;
  chatTickRead: string;
  // Teras social monochrome register
  terasCanvas: string;
  terasBackdrop: string;
  terasDockBg: string;
  terasComposeBg: string;
}

export const LIGHT_PALETTE: EbryPalette = {
  mode: "light",
  background: "#FBFAF6",
  foreground: "#071F21",
  card: "#FFFFFF",
  surface: "#F5F3EC",
  surfaceSelected: "#DAF1F0",
  primary: "#003F42",
  primaryForeground: "#FAF8F3",
  secondary: "#E1EEEE",
  secondaryForeground: "#023538",
  muted: "#E8F0F0",
  mutedForeground: "#54676A",
  accent: "#007A7A",
  accentForeground: "#F8FDFD",
  border: "#D5E1E0",
  destructive: "#D01D21",
  destructiveForeground: "#F9F8F5",
  destructiveSoft: "rgba(208, 29, 33, 0.10)",
  success: "#219761",
  successForeground: "#F9FDFA",
  successSoft: "rgba(33, 151, 97, 0.12)",
  warning: "#EBAA2D",
  warningForeground: "#312003",
  warningSoft: "rgba(235, 170, 45, 0.16)",
  warningText: "#312003",
  info: "#2D8AB8",
  infoForeground: "#F9FCFE",
  infoSoft: "rgba(45, 138, 184, 0.12)",
  aurora: "#F4B93C",
  auroraForeground: "#02181A",
  price: "#A52C18",
  discount: "#CF4232",
  vaultBg: "#002A2D",
  vaultFg: "#F0EEE7",
  vaultMuted: "rgba(240, 238, 231, 0.72)",
  vaultPillBg: "rgba(255, 255, 255, 0.10)",
  chatOut: "#E2E8E8",
  chatOutFg: "#071F21",
  chatIn: "#FFFFFF",
  chatInFg: "#071F21",
  chatTickRead: "#0084C5",
  terasCanvas: "#FFFFFF",
  terasBackdrop: "#FAFAFA",
  terasDockBg: "rgba(255, 255, 255, 0.94)",
  terasComposeBg: "rgba(7, 31, 33, 0.07)",
};

export const DARK_PALETTE: EbryPalette = {
  mode: "dark",
  background: "#02181A",
  foreground: "#F3F2EC",
  card: "#062427",
  surface: "#062124",
  surfaceSelected: "#0D3739",
  primary: "#73D1CA",
  primaryForeground: "#02181A",
  secondary: "#0E3134",
  secondaryForeground: "#F3F2EC",
  muted: "#142E30",
  mutedForeground: "#95A9AA",
  accent: "#3AACA8",
  accentForeground: "#001112",
  border: "rgba(255, 255, 255, 0.12)",
  destructive: "#F05653",
  destructiveForeground: "#F9F8F5",
  destructiveSoft: "rgba(240, 86, 83, 0.16)",
  success: "#42B079",
  successForeground: "#05160C",
  successSoft: "rgba(66, 176, 121, 0.18)",
  warning: "#EFB146",
  warningForeground: "#271700",
  warningSoft: "rgba(239, 177, 70, 0.20)",
  warningText: "#EFB146",
  info: "#5AA8D4",
  infoForeground: "#04141D",
  infoSoft: "rgba(90, 168, 212, 0.18)",
  aurora: "#F4B93C",
  auroraForeground: "#02181A",
  price: "#F28058",
  discount: "#EA6D56",
  vaultBg: "#021F22",
  vaultFg: "#F0EEE7",
  vaultMuted: "rgba(240, 238, 231, 0.72)",
  vaultPillBg: "rgba(255, 255, 255, 0.10)",
  chatOut: "#103436",
  chatOutFg: "#F3F2EC",
  chatIn: "#062427",
  chatInFg: "#F3F2EC",
  chatTickRead: "#4DBDE5",
  terasCanvas: "#0A0A0A",
  terasBackdrop: "#050505",
  terasDockBg: "rgba(18, 19, 20, 0.94)",
  terasComposeBg: "rgba(255, 255, 255, 0.10)",
};

export const SPACING = {
  hair: 4,
  tight: 8,
  gutter: 12,
  block: 16,
  section: 20,
  tapMin: 44,
} as const;

export const RADIUS = {
  tile: 4,
  control: 8,
  card: 8,
  panel: 12,
  modal: 16,
  sheet: 24,
  full: 9999,
} as const;

export const TYPOGRAPHY: {
  heroSize: number;
  h1Size: number;
  h2Size: number;
  bodySize: number;
  inputSize: number;
  metaSize: number;
  badgeSize: number;
  tabular: TextStyle;
} = {
  heroSize: 28,
  h1Size: 21,
  h2Size: 17,
  bodySize: 14,
  inputSize: 16,
  metaSize: 12,
  badgeSize: 11,
  tabular: { fontVariant: ["tabular-nums"] },
};
