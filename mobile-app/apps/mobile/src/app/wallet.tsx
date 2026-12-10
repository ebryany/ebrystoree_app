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
  Plus,
  ReceiptText,
  Smartphone,
} from "lucide-react-native";
import { formatIDR, type PendingTopupDTO } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { ThreadsMobileDockStandalone } from "../components/PublicBottomNav";
import { openTopupSheet } from "../components/TopupBottomSheet";
import { EmptyState, ErrorState, WalletHeroSkeleton } from "../components/States";

/**
 * Full Redesign Halaman Saldo bergaya Meta Threads:
 * - Header 52px bersih (`Back | Saldo | + Top up`)
 * - Hero saldo unboxed dengan 2 tombol pill monokrom (`Top up saldo` | `Pesanan`)
 * - Riwayat mutasi edge-to-edge hairline tanpa kartu kotak berulang.
 */
export default function WalletScreen() {
  const { colors } = useTheme();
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

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <Pressable
          accessibilityLabel="Kembali"
          onPress={() => router.back()}
          style={styles.iconBtn}
        >
          <ArrowLeft size={21} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.foreground }]}>Saldo</Text>
        <Pressable
          accessibilityLabel="Top up saldo"
          onPress={openTopupSheet}
          style={[styles.topPill, { backgroundColor: colors.primary }]}
        >
          <Plus size={13} color={colors.primaryForeground} strokeWidth={2.5} />
          <Text style={[styles.topPillText, { color: colors.primaryForeground }]}>Top up</Text>
        </Pressable>
      </View>

      <ScrollView
        style={{ flex: 1, backgroundColor: colors.terasCanvas }}
        contentContainerStyle={{ paddingBottom: 28 }}
        refreshControl={
          <RefreshControl
            refreshing={walletQ.isRefetching || pendingQ.isRefetching}
            onRefresh={() => {
              void walletQ.refetch();
              void pendingQ.refetch();
            }}
            tintColor={colors.foreground}
          />
        }
      >
        {walletQ.isPending ? (
          <WalletHeroSkeleton />
        ) : walletQ.isError || !walletQ.data ? (
          <View style={{ padding: SPACING.block }}>
            <ErrorState onRetry={() => void walletQ.refetch()} />
          </View>
        ) : (
          <>
            {/* Hero Balance Section Unboxed */}
            <View style={[styles.heroBand, { borderBottomColor: colors.border }]}>
              <Text style={[styles.heroKicker, { color: colors.mutedForeground }]}>
                SALDO TERSEDIA
              </Text>
              <Text style={[styles.heroAmount, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                {formatIDR(walletQ.data.balance)}
              </Text>

              <View style={styles.heroActions}>
                <Pressable
                  onPress={openTopupSheet}
                  style={[styles.primaryPill, { backgroundColor: colors.primary }]}
                >
                  <Plus size={16} color={colors.primaryForeground} strokeWidth={2.3} />
                  <Text style={[styles.primaryPillText, { color: colors.primaryForeground }]}>
                    Top up saldo
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => router.push("/terasppob" as never)}
                  style={[
                    styles.outlinePill,
                    { backgroundColor: colors.brandInkSoft, borderColor: colors.brandInkBorder },
                  ]}
                >
                  <Smartphone size={15} color={colors.brandInk} />
                  <Text style={[styles.outlinePillText, { color: colors.brandInk }]}>
                    TerasPPOB
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => router.push("/(buyer)/orders")}
                  style={[
                    styles.outlinePill,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <ReceiptText size={15} color={colors.foreground} />
                  <Text style={[styles.outlinePillText, { color: colors.foreground }]}>
                    Pesanan
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Strip Top-Up Pending jika ada */}
            {pending ? (
              <Pressable
                onPress={openTopupSheet}
                style={[
                  styles.pendingBand,
                  { backgroundColor: colors.surface, borderBottomColor: colors.border },
                ]}
              >
                <View style={[styles.pendingIcon, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Clock size={17} color={colors.foreground} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.pendingTitle, { color: colors.foreground }]}>
                    Top up aktif · {formatIDR(pending.amount)}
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

            {/* Riwayat Mutasi Edge-to-Edge */}
            <View style={[styles.sectionHead, { borderBottomColor: colors.border }]}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                Riwayat mutasi
              </Text>
              <Text style={[styles.sectionCount, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                {walletQ.data.entries.length} transaksi
              </Text>
            </View>

            {walletQ.data.entries.length === 0 ? (
              <View style={{ padding: SPACING.block }}>
                <EmptyState
                  title="Belum ada transaksi saldo"
                  description="Isi saldo lewat QRIS Instan atau Transfer Manual untuk checkout lebih cepat."
                  actionLabel="Top up sekarang"
                  onAction={openTopupSheet}
                />
              </View>
            ) : (
              walletQ.data.entries.map((entry) => {
                const isCredit = entry.amount >= 0;
                return (
                  <View
                    key={entry.id}
                    style={[styles.txRow, { borderBottomColor: colors.border }]}
                  >
                    <View
                      style={[
                        styles.txIcon,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      {isCredit ? (
                        <ArrowDownLeft size={16} color={colors.success} />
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
                        { color: isCredit ? colors.success : colors.foreground },
                      ]}
                    >
                      {isCredit ? "+" : ""}
                      {formatIDR(entry.amount)}
                    </Text>
                  </View>
                );
              })
            )}
          </>
        )}
      </ScrollView>

      <ThreadsMobileDockStandalone active="none" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 16.5,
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
  heroBand: {
    paddingHorizontal: 20,
    paddingVertical: 24,
    alignItems: "center",
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heroKicker: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    letterSpacing: 0.9,
  },
  heroAmount: {
    fontFamily: FONTS.displayExtra,
    fontSize: 34,
    letterSpacing: -1,
  },
  heroActions: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
    marginTop: 12,
  },
  primaryPill: {
    flex: 1.25,
    height: 44,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  primaryPillText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  outlinePill: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  outlinePillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  pendingBand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: SPACING.block,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pendingIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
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
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.block,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  sectionCount: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  txRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: SPACING.block,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  txIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  txTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    lineHeight: 18.5,
  },
  txDate: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  txAmount: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
});
