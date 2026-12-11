import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ExternalLink, Eye, EyeOff, Wallet } from "lucide-react-native";
import { formatIDR } from "@ebrystore/shared";
import { FONTS, TYPOGRAPHY } from "../theme/tokens";
import { hapticTick } from "../services/haptics";
import { useTheme } from "../theme/ThemeProvider";

/**
 * Kartu Saldo Siap Tarik Seller bertema Clean Paper SaaS (selaras DESIGN.md & Anti-Slop):
 * - Permukaan kartu bersih (`colors.card`) + border tipis 1px (tanpa kotak gelap navy/glow/dot grid)
 * - Angka saldo kontras tinggi `tabular-nums`, toggle mata privasi, baris Dana Ditahan & Refund,
 *   serta tombol aksi Tarik saldo + Lihat etalase.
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
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Wallet size={15} color={colors.mutedForeground} strokeWidth={2} />
          <Text style={[styles.label, { color: colors.mutedForeground }]}>Saldo siap tarik</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={masked ? "Tampilkan saldo" : "Sembunyikan saldo"}
          onPress={() => {
            hapticTick();
            onToggleMask();
          }}
          style={({ pressed }) => [
            styles.eyeBtn,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              opacity: pressed ? 0.72 : 1,
            },
          ]}
        >
          {masked ? (
            <EyeOff size={15.5} color={colors.foreground} />
          ) : (
            <Eye size={15.5} color={colors.foreground} />
          )}
        </Pressable>
      </View>

      <Text style={[styles.amount, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
        {display(availableBalance)}
      </Text>

      <View
        style={[
          styles.metricsStrip,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={styles.metricTile}>
          <Text style={[styles.metricTileLabel, { color: colors.mutedForeground }]}>
            Dana ditahan (escrow)
          </Text>
          <Text
            style={[styles.metricTileVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
            numberOfLines={1}
          >
            {display(heldBalance)}
          </Text>
        </View>
        <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />
        <View style={styles.metricTile}>
          <Text style={[styles.metricTileLabel, { color: colors.mutedForeground }]}>
            Total refund
          </Text>
          <Text
            style={[styles.metricTileVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
            numberOfLines={1}
          >
            {display(refundedTotal)}
          </Text>
        </View>
      </View>

      <View style={styles.ctaRow}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            hapticTick();
            onWithdraw();
          }}
          style={({ pressed }) => [
            styles.ctaBtn,
            {
              backgroundColor: colors.primary,
              opacity: pressed ? 0.86 : 1,
            },
          ]}
        >
          <Text style={[styles.ctaText, { color: colors.primaryForeground }]}>Tarik saldo</Text>
        </Pressable>

        {onViewStorefront ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              hapticTick();
              onViewStorefront();
            }}
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                backgroundColor: colors.card,
                borderColor: colors.borderStrong,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <Text style={[styles.secondaryText, { color: colors.foreground }]}>Lihat etalase</Text>
            <ExternalLink size={13.5} color={colors.foreground} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 13,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  label: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
  },
  eyeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  amount: {
    fontFamily: FONTS.displayBold,
    fontSize: 31,
    letterSpacing: -0.85,
  },
  metricsStrip: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 13,
  },
  metricTile: {
    flex: 1,
    gap: 2,
  },
  metricDivider: {
    width: 1,
    height: 28,
    marginHorizontal: 12,
  },
  metricTileLabel: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  metricTileVal: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  ctaRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 2,
  },
  ctaBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  ctaText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  secondaryBtn: {
    minHeight: 44,
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
  },
  secondaryText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
});
