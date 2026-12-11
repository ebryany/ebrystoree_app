import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Home, LayoutGrid, Plus, ReceiptText, Store } from "lucide-react-native";
import { FONTS } from "../../theme/tokens";
import { iosGlassStyle } from "../../theme/glass";
import { usePpobTheme } from "./ppobTheme";

interface PpobBottomNavProps {
  active: "hub" | "all";
  onGoHub: () => void;
  onGoAll: () => void;
  onOpenTopup: () => void;
  onGoHistory: () => void;
  onGoStore: () => void;
}

/**
 * Floating iOS Glassmorphism Bottom Navbar 5-slot untuk TerasPPOB
 * (Beranda | Fitur | [+ Top up] | Riwayat | Toko) selaras dengan Teras Sosial
 * dan PublicBottomNav pada mode Terang & Gelap.
 */
export function PpobBottomNav({
  active,
  onGoHub,
  onGoAll,
  onOpenTopup,
  onGoHistory,
  onGoStore,
}: PpobBottomNavProps) {
  const insets = useSafeAreaInsets();
  const { palette } = usePpobTheme();
  const dockGlass = useMemo(() => iosGlassStyle(palette.isDark, "dock"), [palette.isDark]);
  const bottomOffset = Math.max(insets.bottom, 10);

  return (
    <View pointerEvents="box-none" style={[styles.dockOuter, { bottom: bottomOffset }]}>
      <View style={[styles.dockBar, dockGlass]}>
        <Pressable
          accessibilityRole="tab"
          accessibilityLabel="Beranda TerasPPOB"
          accessibilityState={{ selected: active === "hub" }}
          onPress={onGoHub}
          style={({ pressed }) => [styles.slot, pressed && styles.pressed]}
        >
          <View style={styles.iconWrap}>
            <Home
              size={20}
              color={active === "hub" ? palette.text : palette.muted}
              strokeWidth={active === "hub" ? 2.35 : 1.85}
            />
          </View>
          <Text
            numberOfLines={1}
            style={[
              styles.label,
              {
                color: active === "hub" ? palette.text : palette.muted,
                fontFamily: active === "hub" ? FONTS.bodyBold : FONTS.bodyMedium,
              },
            ]}
          >
            Beranda
          </Text>
          {active === "hub" ? (
            <View style={[styles.activeDot, { backgroundColor: palette.text }]} />
          ) : null}
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          accessibilityLabel="Semua fitur TerasPPOB"
          accessibilityState={{ selected: active === "all" }}
          onPress={onGoAll}
          style={({ pressed }) => [styles.slot, pressed && styles.pressed]}
        >
          <View style={styles.iconWrap}>
            <LayoutGrid
              size={20}
              color={active === "all" ? palette.text : palette.muted}
              strokeWidth={active === "all" ? 2.35 : 1.85}
            />
          </View>
          <Text
            numberOfLines={1}
            style={[
              styles.label,
              {
                color: active === "all" ? palette.text : palette.muted,
                fontFamily: active === "all" ? FONTS.bodyBold : FONTS.bodyMedium,
              },
            ]}
          >
            Fitur
          </Text>
          {active === "all" ? (
            <View style={[styles.activeDot, { backgroundColor: palette.text }]} />
          ) : null}
        </Pressable>

        {/* Tombol Tengah Bulat Menonjol Monokrom Obsidian/Putih (+ Top up) */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Isi Saldo Ebrystore"
          onPress={onOpenTopup}
          style={({ pressed }) => [styles.centerSlot, pressed && styles.centerPressed]}
        >
          <View
            style={[
              styles.centerOrb,
              {
                backgroundColor: palette.primary,
                borderColor: palette.isDark ? "rgba(255,255,255,0.22)" : "#FFFFFF",
              },
            ]}
          >
            <Plus size={23} color={palette.primaryFg} strokeWidth={2.7} />
          </View>
          <Text numberOfLines={1} style={[styles.centerLabel, { color: palette.text }]}>
            Top up
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          accessibilityLabel="Riwayat transaksi"
          onPress={onGoHistory}
          style={({ pressed }) => [styles.slot, pressed && styles.pressed]}
        >
          <View style={styles.iconWrap}>
            <ReceiptText size={20} color={palette.muted} strokeWidth={1.85} />
          </View>
          <Text numberOfLines={1} style={[styles.label, { color: palette.muted }]}>
            Riwayat
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          accessibilityLabel="Kembali ke Toko"
          onPress={onGoStore}
          style={({ pressed }) => [styles.slot, pressed && styles.pressed]}
        >
          <View style={styles.iconWrap}>
            <Store size={20} color={palette.muted} strokeWidth={1.85} />
          </View>
          <Text numberOfLines={1} style={[styles.label, { color: palette.muted }]}>
            Toko
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dockOuter: {
    position: "absolute",
    left: 12,
    right: 12,
    zIndex: 40,
  },
  dockBar: {
    height: 62,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
  },
  slot: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    position: "relative",
  },
  iconWrap: {
    width: 28,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: {
    transform: [{ scale: 0.94 }],
    opacity: 0.78,
  },
  label: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 10.5,
    lineHeight: 13,
    paddingHorizontal: 2,
    textAlign: "center",
    includeFontPadding: false,
  },
  activeDot: {
    position: "absolute",
    bottom: 4,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  centerSlot: {
    width: 68,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 6,
    gap: 2,
  },
  centerPressed: {
    transform: [{ scale: 0.94 }],
  },
  centerOrb: {
    width: 48,
    height: 48,
    borderRadius: 24,
    marginTop: -22,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
    elevation: 8,
  },
  centerLabel: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
    lineHeight: 12,
    includeFontPadding: false,
  },
});
