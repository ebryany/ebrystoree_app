import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Home, LayoutGrid, Plus, ReceiptText, Store } from "lucide-react-native";
import { FONTS } from "../../theme/tokens";
import { PpobLinearFill } from "./PpobIcons";
import { GOPAY, GOPAY_SHADOWS } from "./ppobTheme";

interface PpobBottomNavProps {
  active: "hub" | "all";
  onGoHub: () => void;
  onGoAll: () => void;
  onOpenTopup: () => void;
  onGoHistory: () => void;
  onGoStore: () => void;
}

/**
 * Navigasi bawah 5-slot gelap khas GoPay dengan tombol tengah bulat menonjol
 * (+ Top up ber-ring tebal #16191D & bayangan glow cyan) pada layar Beranda & Semua Fitur.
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
  const bottomPad = Math.max(insets.bottom, 8);

  return (
    <View style={[styles.wrap, GOPAY_SHADOWS.bottomNav, { paddingBottom: bottomPad }]}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: active === "hub" }}
          onPress={onGoHub}
          style={({ pressed }) => [styles.slot, pressed && styles.pressed]}
        >
          <Home
            size={21}
            color={active === "hub" ? GOPAY.cyanAccent : GOPAY.muted}
            strokeWidth={active === "hub" ? 2.3 : 1.8}
            fill={active === "hub" ? GOPAY.cyanAccent : "none"}
          />
          <Text
            numberOfLines={1}
            style={[styles.label, active === "hub" && styles.labelActive]}
          >
            Beranda
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: active === "all" }}
          onPress={onGoAll}
          style={({ pressed }) => [styles.slot, pressed && styles.pressed]}
        >
          <LayoutGrid
            size={21}
            color={active === "all" ? GOPAY.cyanAccent : GOPAY.muted}
            strokeWidth={active === "all" ? 2.3 : 1.8}
          />
          <Text
            numberOfLines={1}
            style={[styles.label, active === "all" && styles.labelActive]}
          >
            Fitur
          </Text>
        </Pressable>

        {/* Tombol Tengah Bulat Menonjol Khas GoPay */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Isi Saldo Ebrystore"
          onPress={onOpenTopup}
          style={({ pressed }) => [styles.fabSlot, pressed && styles.fabPressed]}
        >
          <View style={[styles.fabRing, GOPAY_SHADOWS.fabGlow]}>
            <View style={styles.fabCircle}>
              <PpobLinearFill
                id="ppobFabGrad"
                from={GOPAY.cyanStart}
                to={GOPAY.cyanEnd}
                horizontal={false}
                specularTop
              />
              <Plus size={26} color="#FFFFFF" strokeWidth={2.7} />
            </View>
          </View>
          <Text numberOfLines={1} style={styles.fabLabel}>
            Top up
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={onGoHistory}
          style={({ pressed }) => [styles.slot, pressed && styles.pressed]}
        >
          <ReceiptText size={21} color={GOPAY.muted} strokeWidth={1.8} />
          <Text numberOfLines={1} style={styles.label}>
            Riwayat
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={onGoStore}
          style={({ pressed }) => [styles.slot, pressed && styles.pressed]}
        >
          <Store size={21} color={GOPAY.muted} strokeWidth={1.8} />
          <Text numberOfLines={1} style={styles.label}>
            Toko
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 40,
    backgroundColor: GOPAY.navBg,
    borderTopWidth: 1,
    borderTopColor: GOPAY.line,
    paddingTop: 6,
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-end",
  },
  slot: {
    flex: 1,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 2,
  },
  pressed: {
    opacity: 0.72,
  },
  label: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
    lineHeight: 13,
    color: GOPAY.muted,
    includeFontPadding: false,
  },
  labelActive: {
    fontFamily: FONTS.bodySemi,
    color: GOPAY.cyanAccent,
  },
  fabSlot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 4,
  },
  fabPressed: {
    transform: [{ scale: 0.94 }],
  },
  fabRing: {
    marginTop: -28,
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: GOPAY.navBg,
    padding: 4.5,
    alignItems: "center",
    justifyContent: "center",
  },
  fabCircle: {
    width: "100%",
    height: "100%",
    borderRadius: 27,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
  },
  fabLabel: {
    marginTop: 3,
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    lineHeight: 13,
    color: GOPAY.text,
    includeFontPadding: false,
  },
});
