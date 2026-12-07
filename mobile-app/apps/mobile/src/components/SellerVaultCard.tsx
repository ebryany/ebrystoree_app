import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ArrowUpRight, Eye, EyeOff, Wallet } from "lucide-react-native";
import { formatIDR } from "@ebrystore/shared";
import { RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { useTheme } from "../theme/ThemeProvider";

/**
 * Kartu Saldo Siap Tarik Seller (.seller-vault-surface):
 * Pita penuh gelap ink-teal dengan toggle privasi saldo, pil Ditahan/Refund, dan tombol Tarik Saldo.
 */
export function SellerVaultCard({
  availableBalance,
  heldBalance,
  refundedTotal,
  masked,
  onToggleMask,
  onWithdraw,
}: {
  availableBalance: number;
  heldBalance: number;
  refundedTotal: number;
  masked: boolean;
  onToggleMask: () => void;
  onWithdraw: () => void;
}) {
  const { colors } = useTheme();
  const display = (val: number) => (masked ? "Rp ••••••" : formatIDR(val));

  return (
    <View style={[styles.vault, { backgroundColor: colors.vaultBg }]}>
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
            <EyeOff size={18} color={colors.vaultFg} />
          ) : (
            <Eye size={18} color={colors.vaultFg} />
          )}
        </Pressable>
      </View>

      <Text style={[styles.amount, TYPOGRAPHY.tabular, { color: colors.vaultFg }]}>
        {display(availableBalance)}
      </Text>

      <View style={styles.pillRow}>
        <View style={[styles.pill, { backgroundColor: colors.vaultPillBg }]}>
          <Text style={[styles.pillText, TYPOGRAPHY.tabular, { color: colors.vaultMuted }]}>
            Ditahan <Text style={{ color: colors.vaultFg, fontWeight: "700" }}>{display(heldBalance)}</Text>
          </Text>
        </View>
        <View style={[styles.pill, { backgroundColor: colors.vaultPillBg }]}>
          <Text style={[styles.pillText, TYPOGRAPHY.tabular, { color: colors.vaultMuted }]}>
            Refund <Text style={{ color: colors.vaultFg, fontWeight: "700" }}>{display(refundedTotal)}</Text>
          </Text>
        </View>
      </View>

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
        <ArrowUpRight size={16} color={colors.vaultBg} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  vault: {
    borderRadius: RADIUS.modal + 4,
    padding: 20,
    gap: 12,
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
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  eyeBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  amount: {
    fontSize: 30,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  pill: {
    borderRadius: RADIUS.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pillText: {
    fontSize: 12,
  },
  ctaBtn: {
    marginTop: 4,
    minHeight: SPACING.tapMin,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: RADIUS.full,
    paddingHorizontal: 18,
  },
  ctaText: {
    fontSize: 13.5,
    fontWeight: "700",
  },
});
