import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ArrowRight, Clock, Package, Plus, Wallet } from "lucide-react-native";
import { formatIDR } from "@ebrystore/shared";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { openTopupSheet } from "./TopupBottomSheet";

/**
 * Porting 1:1 dari `src/components/threads/teras-utility-strip.tsx`:
 * - Kiri: Satu pil menyatu `[Wallet Rp ... | + Top up]` (`h-9 rounded-full border bg-surface/80`)
 * - Kanan: Satu pil kontekstual (`X tagihan ->` / `X diproses ->` / `X produk ->` / `Produk saya ->`)
 */
export function TerasUtilityStrip({
  compact = false,
  onNavigate,
}: {
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const { colors, isDark } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);

  if (!userId) return null;

  const balance = bootstrap?.wallet.creditBalance ?? 0;
  const awaiting = bootstrap?.summary?.awaitingPayment ?? 0;
  const activeOrders =
    bootstrap?.summary?.activeOrders ?? bootstrap?.badges.pendingBuyerOrders ?? 0;
  const entitlements = bootstrap?.summary?.entitlements ?? 0;

  const monoFg = colors.foreground;
  const monoMuted = colors.mutedForeground;
  const pillBorder = colors.border;
  const pillBg = colors.surface;

  function go(href: string) {
    onNavigate?.();
    router.push(href as never);
  }

  return (
    <View style={[styles.row, compact && { paddingHorizontal: 0, paddingVertical: 0 }]}>
      {/* Pil dompet terpadu: [Wallet Rp ... | + Top up] */}
      <View
        style={[
          styles.unifiedWalletPill,
          {
            backgroundColor: pillBg,
            borderColor: pillBorder,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buka dompet Saldo Ebrystore"
          onPress={() => go("/wallet")}
          style={styles.walletLeft}
        >
          <Wallet size={14} color={colors.primary} strokeWidth={2} />
          <Text
            style={[styles.balanceText, TYPOGRAPHY.tabular, { color: monoFg }]}
            numberOfLines={1}
          >
            {formatIDR(balance)}
          </Text>
        </Pressable>

        <View style={[styles.vDivider, { backgroundColor: pillBorder }]} />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Top up Saldo Ebrystore"
          onPress={() => {
            onNavigate?.();
            openTopupSheet();
          }}
          style={styles.topupRight}
        >
          <Plus size={12} color={colors.primary} strokeWidth={2.5} />
          <Text style={[styles.topupLabel, { color: colors.primary }]}>Top up</Text>
        </Pressable>
      </View>

      {/* Pil status kontekstual di kanan */}
      {awaiting > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => go("/(buyer)/orders")}
          style={[
            styles.contextPill,
            {
              backgroundColor: colors.warningSoft,
              borderColor: colors.warning,
            },
          ]}
        >
          <Clock size={13} color={colors.warningText} />
          <Text
            style={[styles.contextText, TYPOGRAPHY.tabular, { color: colors.warningText }]}
            numberOfLines={1}
          >
            {awaiting} tagihan
          </Text>
          <ArrowRight size={12} color={colors.warningText} />
        </Pressable>
      ) : activeOrders > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => go("/(buyer)/orders")}
          style={[
            styles.contextPill,
            {
              backgroundColor: colors.surfaceSelected,
              borderColor: colors.primary,
            },
          ]}
        >
          <Package size={13} color={colors.primary} />
          <Text
            style={[styles.contextText, TYPOGRAPHY.tabular, { color: colors.primary }]}
            numberOfLines={1}
          >
            {activeOrders} diproses
          </Text>
          <ArrowRight size={12} color={colors.primary} />
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => go("/(buyer)/orders?tab=entitlements")}
          style={[
            styles.contextPill,
            {
              backgroundColor: pillBg,
              borderColor: pillBorder,
            },
          ]}
        >
          <Package size={13} color={monoMuted} />
          <Text
            style={[styles.contextText, TYPOGRAPHY.tabular, { color: monoFg }]}
            numberOfLines={1}
          >
            {entitlements > 0 ? `${entitlements} produk` : "Produk saya"}
          </Text>
          <ArrowRight size={12} color={monoMuted} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  unifiedWalletPill: {
    height: 36,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
  },
  walletLeft: {
    height: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 11,
    paddingRight: 9,
  },
  balanceText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  vDivider: {
    width: 1,
    height: 14,
  },
  topupRight: {
    height: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingLeft: 8,
    paddingRight: 11,
  },
  topupLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  contextPill: {
    height: 36,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
  },
  contextText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
});
