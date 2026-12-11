import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { FONTS } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";

export const DEFAULT_EBRY_LOGO_URL =
  "https://app.ebrystore.my.id/api/public/catalog-image/branding/e7daf52c-1ced-4ac3-8be0-1b9dc9f599eb.jpg";

/**
 * Monogram geometris Teras (identik dengan `src/components/threads/teras-brand.tsx` di web):
 * kanopi beranda melengkung menyatu ke pilar "T".
 */
export function TerasMark({ size = 20, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  const fill = color ?? colors.foreground;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4.5 7.25C4.5 5.455 5.955 4 7.75 4h8.5c1.795 0 3.25 1.455 3.25 3.25v1.1a1.4 1.4 0 0 1-1.4 1.4h-.85A1.25 1.25 0 0 1 16 8.5v-.9a.6.6 0 0 0-.6-.6h-1.9v11.6a1.4 1.4 0 0 1-1.4 1.4h-.2a1.4 1.4 0 0 1-1.4-1.4V7H8.6a.6.6 0 0 0-.6.6v.9a1.25 1.25 0 0 1-1.25 1.25H5.9a1.4 1.4 0 0 1-1.4-1.4v-1.1Z"
        fill={fill}
      />
    </Svg>
  );
}

/** Wordmark monokrom `[TerasMark] Teras Sosial` untuk bilah atas aplikasi. */
export function TerasWordmark({ color }: { color?: string }) {
  const { colors } = useTheme();
  const fg = color ?? colors.foreground;
  return (
    <View style={styles.terasWrap}>
      <TerasMark size={20} color={fg} />
      <Text
        allowFontScaling={false}
        numberOfLines={1}
        style={[styles.terasText, { color: fg }]}
      >
        Teras Sosial
      </Text>
    </View>
  );
}

/** Emblem geometris bersih Teras Sosial untuk layar autentikasi & header ringkas. */
export function TerasSosialEmblem({ size = 56 }: { size?: number }) {
  const { colors } = useTheme();
  const radius = Math.round(size * 0.28);
  const markSize = Math.round(size * 0.54);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: colors.primary,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <TerasMark size={markSize} color={colors.primaryForeground} />
    </View>
  );
}

/** Ikon tas produk kustom bergaya Apple Store dari `teras-brand.tsx`. */
export function TerasProductIcon({
  size = 20,
  color,
  strokeWidth = 1.9,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  const { colors } = useTheme();
  const stroke = color ?? colors.foreground;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.35 8.25h11.3c1.15 0 2.05.88 2.15 2.02l.66 7.48a2.5 2.5 0 0 1-2.49 2.75H6.03a2.5 2.5 0 0 1-2.49-2.75l.66-7.48a2.16 2.16 0 0 1 2.15-2.02Z"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <Path
        d="M8.75 8.25V6.85a3.25 3.25 0 0 1 6.5 0v1.4"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

/**
 * Ikon Reels modern minimalis (superellipse play ganda ala aplikasi video pendek modern,
 * menggantikan bentuk clapperboard jadul): mendukung state `active` (terisi) dan garis halus.
 */
export function TerasReelsIcon({
  size = 21,
  color,
  active = false,
}: {
  size?: number;
  color?: string;
  active?: boolean;
}) {
  const { colors } = useTheme();
  const c = color ?? colors.foreground;
  if (active) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Rect x={2.75} y={3.25} width={18.5} height={17.5} rx={6} fill={c} />
        <Path
          d="M10.15 8.85a.95.95 0 0 1 1.44-.81l5.15 3.15a.95.95 0 0 1 0 1.62l-5.15 3.15a.95.95 0 0 1-1.44-.81v-6.3Z"
          fill={colors.background}
        />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x={3}
        y={3.5}
        width={18}
        height={17}
        rx={5.75}
        stroke={c}
        strokeWidth={1.95}
      />
      <Path
        d="M10.35 9.15a.8.8 0 0 1 1.22-.68l4.55 2.85a.8.8 0 0 1 0 1.36l-4.55 2.85a.8.8 0 0 1-1.22-.68V9.15Z"
        fill={c}
      />
    </Svg>
  );
}

/**
 * Logo resmi Ebrystore (sama persis dengan header web `site_logo_url`) + wordmark Bricolage Grotesque.
 */
export function EbryWordmark({
  logoUrl,
  brandName = "Teras Sosial",
  size = 30,
}: {
  logoUrl?: string | null;
  brandName?: string;
  size?: number;
}) {
  const { colors } = useTheme();
  const resolvedLogo = logoUrl || DEFAULT_EBRY_LOGO_URL;

  return (
    <View style={styles.brandWrap}>
      <View style={[styles.logoBox, { width: size, height: size, borderRadius: Math.round(size * 0.24) }]}>
        <Image
          source={{ uri: resolvedLogo }}
          style={{ width: size, height: size }}
          contentFit="contain"
          cachePolicy="memory-disk"
        />
      </View>
      <Text style={[styles.brandText, { color: colors.foreground }]}>{brandName}</Text>
    </View>
  );
}

/** Ikon hamburger 2-garis asimetris bergaya Threads/X dari `site-header.tsx`. */
export function SocialMenuIcon({ size = 21, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  const stroke = color ?? colors.foreground;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4 7.5h16" stroke={stroke} strokeWidth={1.9} strokeLinecap="round" />
      <Path d="M4 15.5h10.5" stroke={stroke} strokeWidth={1.9} strokeLinecap="round" />
    </Svg>
  );
}

/** Ikon Home pada `ThreadsMobileDock` (terisi saat aktif, garis saat tidak aktif). */
export function DockHomeIcon({
  active = false,
  size = 23,
  color,
}: {
  active?: boolean;
  size?: number;
  color?: string;
}) {
  const { colors } = useTheme();
  const c = color ?? colors.foreground;
  if (active) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path
          d="M11.18 3.27a1.3 1.3 0 0 1 1.64 0l7.2 5.9A1.5 1.5 0 0 1 20.57 10.33V19a2 2 0 0 1-2 2h-3.82a.75.75 0 0 1-.75-.75v-4.5a2 2 0 0 0-4 0v4.5a.75.75 0 0 1-.75.75H5.43a2 2 0 0 1-2-2v-8.67a1.5 1.5 0 0 1 .55-1.16l7.2-5.9Z"
          fill={c}
        />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M11.25 3.55a1.2 1.2 0 0 1 1.5 0l7.05 5.78c.35.28.55.71.55 1.16V18.8A1.95 1.95 0 0 1 18.4 20.75h-3.65v-4.4a2.75 2.75 0 0 0-5.5 0v4.4H5.6A1.95 1.95 0 0 1 3.65 18.8v-8.31c0-.45.2-.88.55-1.16l7.05-5.78Z"
        stroke={c}
        strokeWidth={1.9}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** Ikon Chat pada `ThreadsMobileDock` (gelembung percakapan dual-state). */
export function DockChatIcon({
  active = false,
  size = 23,
  color,
}: {
  active?: boolean;
  size?: number;
  color?: string;
}) {
  const { colors } = useTheme();
  const c = color ?? colors.foreground;
  if (active) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path
          d="M12 3.25c-5.11 0-9.25 3.74-9.25 8.35 0 2.31 1.04 4.4 2.72 5.91l-.79 2.76a.65.65 0 0 0 .85.79l3.18-1.26c1.03.32 2.14.5 3.29.5 5.11 0 9.25-3.74 9.25-8.35S17.11 3.25 12 3.25Z"
          fill={c}
        />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3.75c-4.83 0-8.75 3.51-8.75 7.85 0 2.22 1.03 4.23 2.69 5.66l-.72 2.57a.55.55 0 0 0 .73.67l2.97-1.18c.97.31 2.01.48 3.08.48 4.83 0 8.75-3.51 8.75-7.85S16.83 3.75 12 3.75Z"
        stroke={c}
        strokeWidth={1.9}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** Ikon Profil pada `ThreadsMobileDock` (siluet pengguna dual-state). */
export function DockProfileIcon({
  active = false,
  size = 23,
  color,
}: {
  active?: boolean;
  size?: number;
  color?: string;
}) {
  const { colors } = useTheme();
  const c = color ?? colors.foreground;
  if (active) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Circle cx={12} cy={8} r={4.1} fill={c} />
        <Path
          d="M4.5 19.25c0-3.35 3.36-5.75 7.5-5.75s7.5 2.4 7.5 5.75a1.25 1.25 0 0 1-1.25 1.25h-12.5A1.25 1.25 0 0 1 4.5 19.25Z"
          fill={c}
        />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={8} r={3.75} stroke={c} strokeWidth={1.9} />
      <Path
        d="M5 19.5c0-3.1 3.13-5.25 7-5.25s7 2.15 7 5.25"
        stroke={c}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** Vektor resmi logo Google 4-warna untuk tombol Masuk dengan Google. */
export function GoogleLogoSvg({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <Path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <Path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <Path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  brandWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  logoBox: {
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
  },
  brandText: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    letterSpacing: -0.4,
  },
  terasWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  terasText: {
    fontFamily: FONTS.displayBold,
    fontSize: 17.5,
    letterSpacing: -0.25,
    paddingRight: 4,
    includeFontPadding: false,
  },
});
