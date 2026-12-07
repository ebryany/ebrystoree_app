import React, { useState } from "react";
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatIDR, toSafeUiErrorMessage, type WithdrawalPolicyDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { StatusPill } from "../../components/StatusPill";
import { Button } from "../../components/Button";
import { CardSkeleton, EmptyState, ErrorState } from "../../components/States";

export default function SellerFinanceScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [amountText, setAmountText] = useState("");

  const policyQ = useQuery({
    queryKey: ["seller-withdrawal-policy"],
    queryFn: async () => (await apiRequest<WithdrawalPolicyDTO>("/v1/seller/withdrawals/policy")).data,
  });

  const historyQ = useQuery({
    queryKey: ["seller-withdrawals"],
    queryFn: async () => (await apiRequest<any[]>("/v1/seller/withdrawals")).data,
  });

  const gross = Number(amountText.replace(/[^0-9]/g, "")) || 0;
  const policy = policyQ.data;
  const feePercentVal = policy ? Math.round((gross * policy.feePercent) / 100) : 0;
  const totalFee = feePercentVal + (policy?.feeFlatAmount ?? 0);
  const netEstimate = Math.max(0, gross - totalFee);

  const withdrawMut = useMutation({
    mutationFn: async () => {
      if (!policy) throw new Error("Kebijakan pencairan belum termuat.");
      if (gross < policy.minAmount) {
        throw new Error(`Minimal penarikan adalah ${formatIDR(policy.minAmount)}.`);
      }
      if (gross > policy.availableBalance) {
        throw new Error("Nominal penarikan melebihi saldo siap tarik.");
      }
      if (netEstimate <= 0) {
        throw new Error("Nominal bersih setelah biaya harus lebih dari Rp 0.");
      }
      const key = `wd-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      return apiRequest("/v1/seller/withdrawals", {
        method: "POST",
        body: { grossAmount: gross, idempotencyKey: key },
      });
    },
    onSuccess: () => {
      Alert.alert("Pengajuan terkirim", "Permintaan tarik saldo Anda telah dicatat.");
      setAmountText("");
      void queryClient.invalidateQueries({ queryKey: ["seller-withdrawal-policy"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-withdrawals"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
    },
    onError: (err) => {
      Alert.alert("Penarikan ditolak", toSafeUiErrorMessage(err));
    },
  });

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>Keuangan & Tarik Saldo</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={policyQ.isRefetching || historyQ.isRefetching}
            onRefresh={() => {
              void policyQ.refetch();
              void historyQ.refetch();
            }}
            tintColor={colors.primary}
          />
        }
      >
        {policyQ.isPending ? (
          <CardSkeleton rows={2} />
        ) : policyQ.isError || !policy ? (
          <ErrorState onRetry={() => void policyQ.refetch()} />
        ) : (
          <SurfaceCard style={{ gap: 12 }}>
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>SALDO SIAP TARIK</Text>
            <Text style={[{ fontSize: 28, fontWeight: "800", color: colors.foreground }, TYPOGRAPHY.tabular]}>
              {formatIDR(policy.availableBalance)}
            </Text>

            {policy.bankAccount ? (
              <Text style={{ fontSize: 12.5, color: colors.mutedForeground }}>
                Rekening tujuan: {policy.bankAccount.bankName} {policy.bankAccount.accountMasked} ({policy.bankAccount.accountHolderName})
              </Text>
            ) : (
              <Text style={{ fontSize: 12.5, color: colors.destructive }}>
                Rekening pencairan belum terdaftar. Tambahkan rekening terlebih dahulu.
              </Text>
            )}

            <TextInput
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="number-pad"
              placeholder={`Minimal ${formatIDR(policy.minAmount)}`}
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                TYPOGRAPHY.tabular,
                { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
              ]}
            />

            {gross > 0 ? (
              <View style={[styles.feeBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[{ fontSize: 12.5, color: colors.mutedForeground }, TYPOGRAPHY.tabular]}>
                  Biaya layanan ({policy.feePercent}% + {formatIDR(policy.feeFlatAmount)}):{" "}
                  <Text style={{ color: colors.foreground, fontWeight: "700" }}>{formatIDR(totalFee)}</Text>
                </Text>
                <Text style={[{ fontSize: 13.5, fontWeight: "700", color: colors.primary }, TYPOGRAPHY.tabular]}>
                  Estimasi diterima: {formatIDR(netEstimate)}
                </Text>
              </View>
            ) : null}

            <Button
              label="Ajukan tarik saldo"
              disabled={!policy.bankAccount || gross <= 0}
              loading={withdrawMut.isPending}
              onPress={() => withdrawMut.mutate()}
            />
          </SurfaceCard>
        )}

        <Text style={{ fontSize: 16, fontWeight: "700", color: colors.foreground, marginTop: 6 }}>
          Riwayat Penarikan
        </Text>

        {historyQ.isPending ? (
          <CardSkeleton rows={2} />
        ) : (historyQ.data ?? []).length === 0 ? (
          <EmptyState title="Belum ada riwayat penarikan" />
        ) : (
          (historyQ.data ?? []).map((w) => (
            <SurfaceCard key={w.id} style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <StatusPill value={String(w.status)} kind="raw" />
                <Text style={{ fontFamily: "monospace", fontSize: 11, color: colors.mutedForeground }}>
                  {w.withdrawalNumber}
                </Text>
              </View>
              <Text style={[{ fontSize: 16, fontWeight: "800", color: colors.foreground }, TYPOGRAPHY.tabular]}>
                {formatIDR(w.netAmount)}
              </Text>
              <Text style={[{ fontSize: 12, color: colors.mutedForeground }, TYPOGRAPHY.tabular]}>
                Bruto {formatIDR(w.grossAmount)} · Biaya {formatIDR(w.feeAmount)} · {w.bankName} {w.bankAccountMasked}
              </Text>
            </SurfaceCard>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { paddingHorizontal: SPACING.block, paddingVertical: 14, borderBottomWidth: 1 },
  title: { fontSize: 20, fontWeight: "800" },
  content: { padding: SPACING.block, gap: 14, paddingBottom: 32 },
  input: {
    minHeight: SPACING.tapMin,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  feeBox: {
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 12,
    gap: 4,
  },
});
