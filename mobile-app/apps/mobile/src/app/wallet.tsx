import React from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Clock, PlusCircle } from "lucide-react-native";
import { formatIDR, type PendingTopupDTO } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { SPACING, TYPOGRAPHY } from "../theme/tokens";
import { SurfaceCard } from "../components/SurfaceCard";
import { Button } from "../components/Button";
import { CardSkeleton, EmptyState, ErrorState } from "../components/States";

export default function WalletScreen() {
  const { colors } = useTheme();
  const walletQ = useQuery({
    queryKey: ["buyer-wallet"],
    queryFn: async () =>
      (
        await apiRequest<{
          balance: number;
          entries: Array<{ id: string; amount: number; entryType: string; description: string; createdAt: string }>;
        }>("/v1/me/wallet")
      ).data,
  });

  const pendingQ = useQuery({
    queryKey: ["pending-topup"],
    queryFn: async () => (await apiRequest<PendingTopupDTO | null>("/v1/payments/topup/pending")).data,
  });

  const pending = pendingQ.data;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Kembali" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]}>Saldo MyPay</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={walletQ.isRefetching || pendingQ.isRefetching}
            onRefresh={() => {
              void walletQ.refetch();
              void pendingQ.refetch();
            }}
            tintColor={colors.primary}
          />
        }
      >
        {walletQ.isPending ? (
          <CardSkeleton rows={3} />
        ) : walletQ.isError || !walletQ.data ? (
          <ErrorState onRetry={() => void walletQ.refetch()} />
        ) : (
          <>
            <SurfaceCard style={{ gap: 12 }}>
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>SALDO TERSEDIA</Text>
                <Text style={[{ fontSize: 28, fontWeight: "800", color: colors.foreground }, TYPOGRAPHY.tabular]}>
                  {formatIDR(walletQ.data.balance)}
                </Text>
              </View>
              <Button
                label="Isi Saldo MyPay"
                icon={<PlusCircle size={16} color={colors.primaryForeground} />}
                onPress={() => router.push("/modals/topup-sheet")}
              />
            </SurfaceCard>

            {pending ? (
              <SurfaceCard style={{ gap: 8, borderColor: colors.primary }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Clock size={16} color={colors.primary} />
                  <Text style={{ flex: 1, fontSize: 14, fontWeight: "700", color: colors.foreground }}>
                    Isi Saldo Aktif ({pending.topupNumber})
                  </Text>
                </View>
                <Text style={[{ fontSize: 18, fontWeight: "800", color: colors.foreground }, TYPOGRAPHY.tabular]}>
                  {formatIDR(pending.amount)}
                </Text>
                <Text style={{ fontSize: 12.5, color: colors.mutedForeground }}>
                  {pending.proofSubmitted
                    ? "Bukti transfer sudah dikirim dan sedang menunggu verifikasi."
                    : pending.provider === "manual"
                      ? `Transfer ke ${pending.method?.name ?? "rekening tujuan"} lalu unggah bukti.`
                      : "Scan QRIS untuk menyelesaikan isi saldo instan."}
                </Text>
                <Button
                  label={pending.proofSubmitted ? "Lihat detail isi saldo" : "Lanjutkan pembayaran"}
                  variant="secondary"
                  onPress={() => router.push("/modals/topup-sheet")}
                />
              </SurfaceCard>
            ) : null}

            <Text style={{ fontSize: 15.5, fontWeight: "700", color: colors.foreground }}>
              Riwayat Mutasi
            </Text>

            {walletQ.data.entries.length === 0 ? (
              <EmptyState title="Belum ada transaksi saldo" />
            ) : (
              walletQ.data.entries.map((entry) => (
                <SurfaceCard key={entry.id} style={{ gap: 4 }}>
                  <Text style={{ fontSize: 14, fontWeight: "600", color: colors.foreground }}>
                    {entry.description || entry.entryType}
                  </Text>
                  <Text
                    style={[
                      {
                        fontSize: 14,
                        fontWeight: "700",
                        color: entry.amount >= 0 ? colors.success : colors.destructive,
                      },
                      TYPOGRAPHY.tabular,
                    ]}
                  >
                    {entry.amount >= 0 ? "+" : ""}
                    {formatIDR(entry.amount)}
                  </Text>
                </SurfaceCard>
              ))
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, paddingVertical: 10, borderBottomWidth: 1 },
  backBtn: { width: SPACING.tapMin, height: SPACING.tapMin, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 17, fontWeight: "700" },
  content: { padding: SPACING.block, gap: 14, paddingBottom: 32 },
});
