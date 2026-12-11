import React from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Clock,
  Download,
  Plus,
  ReceiptText,
  Smartphone,
  Wallet,
} from "lucide-react-native";
import { formatIDR, type PendingTopupDTO } from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { hapticTick } from "../services/haptics";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { openTopupSheet } from "../components/TopupBottomSheet";
import { EmptyState, ErrorState, WalletHeroSkeleton } from "../components/States";

/**
 * Dompet & Saldo Hub ala Shopee (`#18` / `#19`) berpalet Ink-Teal Ebrystore:
 * - Kartu Saldo Ink-Teal bersih dengan nominal tabular dan tombol Isi Saldo.
 * - Baris 4 pintasan cepat (Isi Saldo · TerasPPOB · Pesanan · Pustaka) pada kartu putih.
 * - Daftar Riwayat Mutasi terkelompok di atas kanvas `#F0F2F5`.
 */
export default function WalletScreen() {
  const { colors, isDark } = useTheme();
  const walletQ = useQuery({
    queryKey: ["buyer-wallet"],
    queryFn: async () =>
      (
        await apiRequest<{
          balance: number;
          entries: Array<{
            id: string;
            amount: number;
            entryType: string;
            description: string;
            createdAt: string;
          }>;
        }>("/v1/me/wallet")
      ).data,
  });

  const pendingQ = useQuery({
    queryKey: ["pending-topup"],
    queryFn: async () =>
      (await apiRequest<PendingTopupDTO | null>("/v1/payments/topup/pending")).data,
  });

  const pending = pendingQ.data;
  const canvasBg = isDark ? "#0A0A0A" : "#F0F2F5";

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View
        style={[
          styles.topBar,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityLabel="Kembali"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/(buyer)/teras"))}
          style={styles.iconBtn}
        >
          <ArrowLeft size={21} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.foreground }]}>Dompet Ebrystore</Text>
        <Pressable
          accessibilityLabel="Isi saldo"
          onPress={() => {
            hapticTick();
            openTopupSheet();
          }}
          style={[styles.topPill, { backgroundColor: colors.primary }]}
        >
          <Plus size={13} color={colors.primaryForeground} strokeWidth={2.5} />
          <Text style={[styles.topPillText, { color: colors.primaryForeground }]}>Isi Saldo</Text>
        </Pressable>
      </View>

      <ScrollView
        style={{ flex: 1, backgroundColor: canvasBg }}
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={walletQ.isRefetching || pendingQ.isRefetching}
            onRefresh={() => {
              void walletQ.refetch();
              void pendingQ.refetch();
            }}
            tintColor={colors.brandInk}
            colors={[colors.brandInk]}
          />
        }
      >
        {walletQ.isPending ? (
          <View style={{ backgroundColor: colors.terasCanvas }}>
            <WalletHeroSkeleton />
          </View>
        ) : walletQ.isError || !walletQ.data ? (
          <View style={{ padding: SPACING.block }}>
            <ErrorState onRetry={() => void walletQ.refetch()} />
          </View>
        ) : (
          <View style={styles.bodyStack}>
            {/* Kartu Saldo Obsidian Vault Monokrom */}
            <View style={[styles.walletCard, { backgroundColor: colors.vaultBg }]}>
              <View style={styles.walletCardTop}>
                <View style={styles.walletBrandRow}>
                  <Wallet size={16} color="#FFFFFF" />
                  <Text style={styles.walletKicker}>Saldo Ebrystore</Text>
                </View>
                <Pressable
                  onPress={() => {
                    hapticTick();
                    openTopupSheet();
                  }}
                  style={styles.cardTopupPill}
                >
                  <Plus size={14} color="#111418" strokeWidth={2.6} />
                  <Text style={[styles.cardTopupText, { color: "#111418" }]}>Isi Saldo</Text>
                </Pressable>
              </View>

              <Text style={[styles.heroAmount, TYPOGRAPHY.tabular]}>
                {formatIDR(walletQ.data.balance)}
              </Text>
              <Text style={styles.walletHint}>
                Bisa dipakai untuk checkout instan Marketplace & TerasPPOB
              </Text>
            </View>

            {/* 4 Pintasan Cepat ala Shopee Wallet (`#18`) */}
            <View
              style={[
                styles.quickStrip,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <WalletQuickTile
                icon={<Plus size={19} color={colors.foreground} strokeWidth={2.2} />}
                label="Isi Saldo"
                onPress={openTopupSheet}
              />
              <WalletQuickTile
                icon={<Smartphone size={19} color={colors.foreground} strokeWidth={2} />}
                label="TerasPPOB"
                onPress={() => router.push("/terasppob" as never)}
              />
              <WalletQuickTile
                icon={<ReceiptText size={19} color={colors.foreground} strokeWidth={1.9} />}
                label="Pesanan"
                onPress={() => router.push("/(buyer)/orders" as never)}
              />
              <WalletQuickTile
                icon={<Download size={19} color={colors.foreground} strokeWidth={1.9} />}
                label="Pustaka"
                onPress={() => router.push("/(buyer)/orders?tab=entitlements" as never)}
              />
            </View>

            {/* Kartu Top-Up Pending jika ada */}
            {pending ? (
              <Pressable
                onPress={openTopupSheet}
                style={[
                  styles.pendingCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={[styles.pendingIcon, { backgroundColor: colors.surface }]}>
                  <Clock size={18} color={colors.foreground} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.pendingTitle, { color: colors.foreground }]}>
                    Isi saldo aktif · {formatIDR(pending.amount)}
                  </Text>
                  <Text style={[styles.pendingSub, { color: colors.mutedForeground }]}>
                    {pending.proofSubmitted
                      ? "Bukti terkirim, menunggu verifikasi"
                      : pending.provider === "manual"
                        ? `Transfer ke ${pending.method?.name ?? "rekening tujuan"}`
                        : "Scan QRIS untuk menyelesaikan isi saldo"}
                  </Text>
                </View>
                <View style={[styles.resumePill, { backgroundColor: colors.primary }]}>
                  <Text style={[styles.resumePillText, { color: colors.primaryForeground }]}>
                    Lanjut
                  </Text>
                </View>
              </Pressable>
            ) : null}

            {/* Riwayat Mutasi dalam Kartu Putih */}
            <View
              style={[
                styles.ledgerCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View style={[styles.sectionHead, { borderBottomColor: colors.border }]}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                  Riwayat Mutasi
                </Text>
                <Text
                  style={[styles.sectionCount, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
                >
                  {walletQ.data.entries.length} transaksi
                </Text>
              </View>

              {walletQ.data.entries.length === 0 ? (
                <View style={{ padding: SPACING.block }}>
                  <EmptyState
                    title="Belum ada transaksi saldo"
                    description="Isi saldo lewat QRIS Instan atau Transfer Manual untuk checkout lebih cepat."
                    actionLabel="Isi saldo sekarang"
                    onAction={openTopupSheet}
                  />
                </View>
              ) : (
                walletQ.data.entries.map((entry, idx) => {
                  const isCredit = entry.amount >= 0;
                  const last = idx === walletQ.data.entries.length - 1;
                  return (
                    <View
                      key={entry.id}
                      style={[
                        styles.txRow,
                        {
                          borderBottomColor: colors.border,
                          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.txIcon,
                          {
                            backgroundColor: isCredit ? colors.brandInkSoft : colors.surface,
                          },
                        ]}
                      >
                        {isCredit ? (
                          <ArrowDownLeft size={16} color={colors.brandInk} />
                        ) : (
                          <ArrowUpRight size={16} color={colors.foreground} />
                        )}
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text
                          style={[styles.txTitle, { color: colors.foreground }]}
                          numberOfLines={2}
                        >
                          {entry.description || entry.entryType}
                        </Text>
                        <Text style={[styles.txDate, { color: colors.mutedForeground }]}>
                          {new Date(entry.createdAt).toLocaleDateString("id-ID", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.txAmount,
                          TYPOGRAPHY.tabular,
                          { color: isCredit ? colors.brandInk : colors.foreground },
                        ]}
                      >
                        {isCredit ? "+" : ""}
                        {formatIDR(entry.amount)}
                      </Text>
                    </View>
                  );
                })
              )}
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function WalletQuickTile({
  icon,
  label,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        hapticTick();
        onPress();
      }}
      style={({ pressed }) => [styles.quickTile, pressed && { opacity: 0.72 }]}
    >
      <View style={[styles.quickTileIcon, { backgroundColor: colors.surface }]}>{icon}</View>
      <Text style={[styles.quickTileLabel, { color: colors.foreground }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    letterSpacing: -0.25,
  },
  topPill: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginRight: 4,
  },
  topPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  bodyStack: {
    padding: 12,
    gap: 10,
  },
  walletCard: {
    borderRadius: 16,
    padding: 18,
    gap: 8,
  },
  walletCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  walletBrandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  walletKicker: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    color: "rgba(255,255,255,0.92)",
  },
  cardTopupPill: {
    height: 30,
    paddingHorizontal: 11,
    borderRadius: RADIUS.full,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  cardTopupText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
    color: "#0E7C71",
  },
  heroAmount: {
    fontFamily: FONTS.displayExtra,
    fontSize: 32,
    letterSpacing: -0.9,
    color: "#FFFFFF",
    marginTop: 2,
  },
  walletHint: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: "rgba(255,255,255,0.82)",
  },
  quickStrip: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    paddingHorizontal: 6,
    flexDirection: "row",
  },
  quickTile: {
    flex: 1,
    alignItems: "center",
    gap: 6,
  },
  quickTileIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  quickTileLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  pendingCard: {
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 13,
  },
  pendingIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  pendingTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  pendingSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  resumePill: {
    height: 32,
    paddingHorizontal: 13,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  resumePillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  ledgerCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  sectionCount: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  txRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  txIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  txTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    lineHeight: 18,
  },
  txDate: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  txAmount: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
});
