import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Defs, Pattern, Rect } from "react-native-svg";
import { ArrowUpRight, ExternalLink, Eye, EyeOff, Wallet } from "lucide-react-native";
import { formatIDR } from "@ebrystore/shared";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";

/**
 * Kartu Saldo Siap Tarik Seller (.seller-vault-surface):
 * Identik dengan desain `/seller` web: latar gelap ink-teal `#002A2D` dengan tekstur dot halus SVG,
 * toggle mata privasi saldo, pil Ditahan/Refund, serta aksi Tarik saldo + Lihat etalase.
 */
export function SellerVaultCard({
  availableBalance,
  heldBalance,
  refundedTotal,
  masked,
  onToggleMask,
  onWithdraw,
  onViewStorefront,
}: {
  availableBalance: number;
  heldBalance: number;
  refundedTotal: number;
  masked: boolean;
  onToggleMask: () => void;
  onWithdraw: () => void;
  onViewStorefront?: () => void;
}) {
  const { colors } = useTheme();
  const display = (val: number) => (masked ? "Rp ••••••" : formatIDR(val));

  return (
    <View style={[styles.vault, { backgroundColor: colors.vaultBg }]}>
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <Pattern id="vaultDots" width={16} height={16} patternUnits="userSpaceOnUse">
            <Circle cx={2} cy={2} r={1} fill="rgba(240, 238, 231, 0.08)" />
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#vaultDots)" />
      </Svg>

      <View style={styles.headerRow}>
        <View style={styles.labelRow}>
          <Wallet size={14} color={colors.vaultMuted} />
          <Text style={[styles.label, { color: colors.vaultMuted }]}>SALDO SIAP TARIK</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={masked ? "Tampilkan saldo" : "Sembunyikan saldo"}
          onPress={onToggleMask}
          style={[styles.eyeBtn, { backgroundColor: colors.vaultPillBg }]}
        >
          {masked ? (
            <EyeOff size={17} color={colors.vaultFg} />
          ) : (
            <Eye size={17} color={colors.vaultFg} />
          )}
        </Pressable>
      </View>

      <Text style={[styles.amount, TYPOGRAPHY.tabular, { color: colors.vaultFg }]}>
        {display(availableBalance)}
      </Text>

      <View style={styles.pillRow}>
        <View style={[styles.pill, { backgroundColor: colors.vaultPillBg }]}>
          <Text style={[styles.pillText, TYPOGRAPHY.tabular, { color: colors.vaultMuted }]}>
            Ditahan{" "}
            <Text style={{ color: colors.vaultFg, fontFamily: FONTS.bodyBold }}>
              {display(heldBalance)}
            </Text>
          </Text>
        </View>
        <View style={[styles.pill, { backgroundColor: colors.vaultPillBg }]}>
          <Text style={[styles.pillText, TYPOGRAPHY.tabular, { color: colors.vaultMuted }]}>
            Refund{" "}
            <Text style={{ color: colors.vaultFg, fontFamily: FONTS.bodyBold }}>
              {display(refundedTotal)}
            </Text>
          </Text>
        </View>
      </View>

      <View style={styles.ctaRow}>
        <Pressable
          accessibilityRole="button"
          onPress={onWithdraw}
          style={({ pressed }) => [
            styles.ctaBtn,
            {
              backgroundColor: colors.vaultFg,
              transform: [{ scale: pressed ? 0.97 : 1 }],
            },
          ]}
        >
          <Text style={[styles.ctaText, { color: colors.vaultBg }]}>Tarik saldo</Text>
          <ArrowUpRight size={15} color={colors.vaultBg} />
        </Pressable>

        {onViewStorefront ? (
          <Pressable
            accessibilityRole="button"
            onPress={onViewStorefront}
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                borderColor: "rgba(240, 238, 231, 0.24)",
                backgroundColor: pressed ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.06)",
              },
            ]}
          >
            <Text style={[styles.secondaryText, { color: colors.vaultFg }]}>Lihat etalase</Text>
            <ExternalLink size={14} color={colors.vaultFg} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  vault: {
    borderRadius: 20,
    padding: 20,
    gap: 12,
    overflow: "hidden",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  label: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    letterSpacing: 0.9,
  },
  eyeBtn: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    borderColor: "rgba(240, 238, 231, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  amount: {
    fontFamily: FONTS.displayBold,
    fontSize: 32,
    letterSpacing: -0.8,
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  pill: {
    borderRadius: RADIUS.full,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: "rgba(240, 238, 231, 0.12)",
  },
  pillText: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  ctaRow: {
    marginTop: 4,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  ctaBtn: {
    minHeight: SPACING.tapMin,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: RADIUS.full,
    paddingHorizontal: 18,
  },
  ctaText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  secondaryBtn: {
    minHeight: SPACING.tapMin,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 16,
  },
  secondaryText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
});
