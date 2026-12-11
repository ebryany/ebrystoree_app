import type { TextStyle } from "react-native";

/**
 * Token Design System Ebrystore Mobile berbasis register monokrom Teras / Threads.
 * - Light mode: kanvas putih bersih (#FFFFFF), tinta hitam pekat (#0A0A0A), tombol & filter solid hitam (#101010).
 * - Dark mode: kanvas obsidian halus (#0A0A0A / #121214), tinta putih lembut (#F3F5F7), tombol & filter putih bersih (#F5F5F7).
 * Seluruh pasangan teks utama terverifikasi kontras WCAG AA (>= 5.5:1 hingga 19.6:1).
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
  borderStrong: string;
  destructive: string;
  destructiveForeground: string;
  destructiveSoft: string;
  destructiveText: string;
  success: string;
  successForeground: string;
  successSoft: string;
  successText: string;
  warning: string;
  warningForeground: string;
  warningSoft: string;
  warningText: string;
  info: string;
  infoForeground: string;
  infoSoft: string;
  infoText: string;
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
  // Thread rail line for inline conversation tree
  threadRail: string;
  // Single deliberate editorial brand accent (ink-teal, matching DESIGN.md & web)
  brandInk: string;
  brandInkForeground: string;
  brandInkSoft: string;
  brandInkBorder: string;
  // Aksen kategori notifikasi (kontras teruji AA terhadap kanvas)
  notifSocial: string;
  notifOrder: string;
  notifFinance: string;
  notifChat: string;
  notifStore: string;
  notifAlert: string;
}

export const LIGHT_PALETTE: EbryPalette = {
  mode: "light",
  background: "#FFFFFF",
  foreground: "#111418",
  card: "#FFFFFF",
  surface: "#F6F8FB",
  surfaceSelected: "#EDF1F6",
  primary: "#111418",
  primaryForeground: "#FFFFFF",
  secondary: "#F2F5F9",
  secondaryForeground: "#111418",
  muted: "#EEF2F6",
  mutedForeground: "#6B7280",
  accent: "#0E7C71",
  accentForeground: "#FFFFFF",
  border: "#EAEEF3",
  borderStrong: "#D6DDE6",
  destructive: "#DC2626",
  destructiveForeground: "#FFFFFF",
  destructiveSoft: "#FDECEC",
  destructiveText: "#B91C1C",
  success: "#0E7C71",
  successForeground: "#FFFFFF",
  successSoft: "#E8F6F4",
  successText: "#0B6158",
  warning: "#B45309",
  warningForeground: "#FFFFFF",
  warningSoft: "rgba(217, 119, 6, 0.13)",
  warningText: "#92400E",
  info: "#0E7C71",
  infoForeground: "#FFFFFF",
  infoSoft: "#E8F6F4",
  infoText: "#0B6158",
  aurora: "#D99A1E",
  auroraForeground: "#111418",
  price: "#111418",
  discount: "#DC2626",
  vaultBg: "#111418",
  vaultFg: "#F5F7FA",
  vaultMuted: "rgba(245, 247, 250, 0.68)",
  vaultPillBg: "rgba(255, 255, 255, 0.11)",
  chatOut: "#0E7C71",
  chatOutFg: "#FFFFFF",
  chatIn: "#F2F5F9",
  chatInFg: "#111418",
  chatTickRead: "#0E7C71",
  terasCanvas: "#FFFFFF",
  terasBackdrop: "#F6F8FB",
  terasDockBg: "rgba(255, 255, 255, 0.98)",
  terasComposeBg: "#EEF2F6",
  threadRail: "#E2E8F0",
  brandInk: "#0E7C71",
  brandInkForeground: "#FFFFFF",
  brandInkSoft: "#E8F6F4",
  brandInkBorder: "rgba(14, 124, 113, 0.24)",
  notifSocial: "#E11D48",
  notifOrder: "#0E7C71",
  notifFinance: "#059669",
  notifChat: "#0E7C71",
  notifStore: "#4F46E5",
  notifAlert: "#DC2626",
};

export const DARK_PALETTE: EbryPalette = {
  mode: "dark",
  background: "#0A0A0A",
  foreground: "#F3F5F7",
  card: "#121214",
  surface: "#18181B",
  surfaceSelected: "#26262A",
  primary: "#F5F5F7",
  primaryForeground: "#0A0A0A",
  secondary: "#1F1F23",
  secondaryForeground: "#F3F5F7",
  muted: "#202024",
  mutedForeground: "#8E8E93",
  accent: "#F5F5F7",
  accentForeground: "#0A0A0A",
  border: "rgba(255, 255, 255, 0.14)",
  borderStrong: "rgba(255, 255, 255, 0.24)",
  destructive: "#DC2626",
  destructiveForeground: "#FFFFFF",
  destructiveSoft: "#2C1518",
  destructiveText: "#FCA5A5",
  success: "#34D399",
  successForeground: "#051B11",
  successSoft: "#0E2A1E",
  successText: "#6EE7B7",
  warning: "#FBBF24",
  warningForeground: "#1C1400",
  warningSoft: "rgba(251, 191, 36, 0.16)",
  warningText: "#FBBF24",
  info: "#38BDF8",
  infoForeground: "#041621",
  infoSoft: "#0D2434",
  infoText: "#7DD3FC",
  aurora: "#FACC15",
  auroraForeground: "#0A0A0A",
  price: "#F5F5F7",
  discount: "#F87171",
  vaultBg: "#141416",
  vaultFg: "#F5F5F7",
  vaultMuted: "rgba(245, 245, 247, 0.66)",
  vaultPillBg: "rgba(255, 255, 255, 0.10)",
  chatOut: "#F5F5F7",
  chatOutFg: "#0A0A0A",
  chatIn: "#18181B",
  chatInFg: "#F3F5F7",
  chatTickRead: "#38BDF8",
  terasCanvas: "#0A0A0A",
  terasBackdrop: "#050505",
  terasDockBg: "rgba(10, 10, 10, 0.96)",
  terasComposeBg: "rgba(255, 255, 255, 0.09)",
  threadRail: "rgba(255, 255, 255, 0.18)",
  brandInk: "#5EEAD4",
  brandInkForeground: "#0A0A0A",
  brandInkSoft: "#10282A",
  brandInkBorder: "rgba(94, 234, 212, 0.28)",
  notifSocial: "#FB7185",
  notifOrder: "#5EEAD4",
  notifFinance: "#34D399",
  notifChat: "#38BDF8",
  notifStore: "#818CF8",
  notifAlert: "#F87171",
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
  control: 10,
  card: 12,
  panel: 14,
  modal: 18,
  sheet: 24,
  full: 9999,
} as const;

export const FONTS = {
  display: "BricolageGrotesque_600SemiBold",
  displayBold: "BricolageGrotesque_700Bold",
  displayExtra: "BricolageGrotesque_800ExtraBold",
  body: "PlusJakartaSans_400Regular",
  bodyMedium: "PlusJakartaSans_500Medium",
  bodySemi: "PlusJakartaSans_600SemiBold",
  bodyBold: "PlusJakartaSans_700Bold",
  mono: "JetBrainsMono_500Medium",
  monoSemi: "JetBrainsMono_600SemiBold",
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
  heroSize: 30,
  h1Size: 22,
  h2Size: 17,
  bodySize: 14,
  inputSize: 16,
  metaSize: 12,
  badgeSize: 11,
  tabular: { fontVariant: ["tabular-nums"] },
};
