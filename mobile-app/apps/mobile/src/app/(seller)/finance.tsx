import React, { useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Edit3 } from "lucide-react-native";
import { formatIDR, toSafeUiErrorMessage, type WithdrawalPolicyDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { SiteHeader } from "../../components/SiteHeader";
import { StatusPill } from "../../components/StatusPill";
import { Button } from "../../components/Button";
import { EmptyState, ErrorState, OrderCardSkeleton, WalletHeroSkeleton } from "../../components/States";
import { appAlert } from "../../components/FeedbackHost";

/**
 * Keuangan & Pencairan Dana Seller (`src/routes/_authenticated/seller.keuangan.tsx` di Web):
 * - Menampilkan Saldo Siap Tarik & kebijakan biaya (`feePercent` + `feeFlatAmount`)
 * - Pengaturan / pembaruan rekening bank pencairan (`save_seller_bank_account`)
 * - Pengajuan Tarik Saldo (`request_withdrawal`) + tombol preset 50% / 100%
 * - Riwayat penarikan lengkap dengan tombol Batalkan untuk pengajuan `pending` (`cancel_own_withdrawal`)
 */
export default function SellerFinanceScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [amountText, setAmountText] = useState("");
  const [editingBank, setEditingBank] = useState(false);
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");

  const policyQ = useQuery({
    queryKey: ["seller-withdrawal-policy"],
    queryFn: async () =>
      (await apiRequest<WithdrawalPolicyDTO>("/v1/seller/withdrawals/policy")).data,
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

  const saveBankMut = useMutation({
    mutationFn: () =>
      apiRequest("/v1/seller/withdrawals/bank", {
        method: "POST",
        body: {
          bankName: bankName.trim(),
          accountNumber: accountNumber.replace(/[^0-9]/g, ""),
          accountHolderName: accountHolderName.trim(),
        },
      }),
    onSuccess: () => {
      appAlert("Rekening disimpan", "Rekening pencairan toko berhasil diperbarui.");
      setEditingBank(false);
      setAccountNumber("");
      void queryClient.invalidateQueries({ queryKey: ["seller-withdrawal-policy"] });
    },
    onError: (err) => appAlert("Gagal menyimpan rekening", toSafeUiErrorMessage(err)),
  });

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
      appAlert("Pengajuan terkirim", "Permintaan tarik saldo Anda telah dicatat.");
      setAmountText("");
      void queryClient.invalidateQueries({ queryKey: ["seller-withdrawal-policy"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-withdrawals"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
    },
    onError: (err) => {
      appAlert("Penarikan ditolak", toSafeUiErrorMessage(err));
    },
  });

  const cancelWdMut = useMutation({
    mutationFn: (withdrawalId: string) =>
      apiRequest(`/v1/seller/withdrawals/${withdrawalId}/cancel`, { method: "POST" }),
    onSuccess: () => {
      appAlert("Penarikan dibatalkan", "Saldo telah dikembalikan ke saldo siap tarik toko.");
      void queryClient.invalidateQueries({ queryKey: ["seller-withdrawal-policy"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-withdrawals"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
    },
    onError: (err) => appAlert("Gagal membatalkan", toSafeUiErrorMessage(err)),
  });

  const showBankForm = editingBank || Boolean(policy && !policy.bankAccount);

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.background }]}>
      <SiteHeader variant="seller" />
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>Keuangan & Tarik Saldo</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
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
          <WalletHeroSkeleton />
        ) : policyQ.isError || !policy ? (
          <ErrorState onRetry={() => void policyQ.refetch()} />
        ) : (
          <>
            {/* Kartu Rekening Pencairan */}
            <SurfaceCard style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Building2 size={17} color={colors.primary} />
                  <Text style={[styles.secTitle, { color: colors.foreground }]}>
                    Rekening Pencairan
                  </Text>
                </View>

                {policy.bankAccount ? (
                  <Pressable
                    onPress={() => {
                      if (!editingBank) {
                        setBankName(policy.bankAccount?.bankName ?? "");
                        setAccountHolderName(policy.bankAccount?.accountHolderName ?? "");
                      }
                      setEditingBank((v) => !v);
                    }}
                    style={styles.editBankBtn}
                  >
                    <Edit3 size={14} color={colors.primary} />
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.primary }}>
                      {editingBank ? "Tutup" : "Ubah"}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {policy.bankAccount && !editingBank ? (
                <View style={[styles.bankSummary, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={{ fontFamily: FONTS.displayBold, fontSize: 15, color: colors.foreground }}>
                    {policy.bankAccount.bankName} · {policy.bankAccount.accountMasked}
                  </Text>
                  <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: colors.mutedForeground }}>
                    a.n. {policy.bankAccount.accountHolderName}
                  </Text>
                </View>
              ) : null}

              {showBankForm ? (
                <View style={{ gap: 10 }}>
                  <TextInput
                    value={bankName}
                    onChangeText={setBankName}
                    placeholder="Nama Bank / E-Wallet (contoh: BCA, Mandiri, SeaBank)"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                  <TextInput
                    value={accountNumber}
                    onChangeText={(t) => setAccountNumber(t.replace(/[^0-9]/g, ""))}
                    keyboardType="number-pad"
                    placeholder="Nomor Rekening (6-25 digit)"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      TYPOGRAPHY.tabular,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                  <TextInput
                    value={accountHolderName}
                    onChangeText={setAccountHolderName}
                    placeholder="Nama Pemilik Rekening"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
                    ]}
                  />
                  <Button
                    label="Simpan Rekening Pencairan"
                    disabled={
                      bankName.trim().length < 2 ||
                      accountNumber.trim().length < 6 ||
                      accountHolderName.trim().length < 2
                    }
                    loading={saveBankMut.isPending}
                    onPress={() => saveBankMut.mutate()}
                  />
                </View>
              ) : null}
            </SurfaceCard>

            {/* Kartu Pengajuan Tarik Saldo */}
            <SurfaceCard style={{ gap: 12 }}>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 11.5, color: colors.mutedForeground }}>
                SALDO SIAP TARIK
              </Text>
              <Text
                style={[
                  { fontFamily: FONTS.displayExtra, fontSize: 28, color: colors.foreground },
                  TYPOGRAPHY.tabular,
                ]}
              >
                {formatIDR(policy.availableBalance)}
              </Text>

              <View style={styles.presetRow}>
                <Pressable
                  onPress={() => setAmountText(String(policy.minAmount))}
                  style={[styles.presetChip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.foreground }}>
                    Minimal ({formatIDR(policy.minAmount)})
                  </Text>
                </Pressable>
                {policy.availableBalance >= policy.minAmount ? (
                  <Pressable
                    onPress={() => setAmountText(String(policy.availableBalance))}
                    style={[
                      styles.presetChip,
                      { backgroundColor: colors.surfaceSelected, borderColor: colors.primary },
                    ]}
                  >
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.primary }}>
                      Tarik Semua
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <TextInput
                value={amountText}
                onChangeText={(t) => setAmountText(t.replace(/[^0-9]/g, ""))}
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
                  <Text
                    style={[
                      { fontFamily: FONTS.body, fontSize: 12.5, color: colors.mutedForeground },
                      TYPOGRAPHY.tabular,
                    ]}
                  >
                    Biaya pencairan ({policy.feePercent}% + {formatIDR(policy.feeFlatAmount)}):{" "}
                    <Text style={{ color: colors.foreground, fontFamily: FONTS.bodyBold }}>
                      {formatIDR(totalFee)}
                    </Text>
                  </Text>
                  <Text
                    style={[
                      { fontFamily: FONTS.displayBold, fontSize: 14.5, color: colors.primary },
                      TYPOGRAPHY.tabular,
                    ]}
                  >
                    Estimasi bersih diterima: {formatIDR(netEstimate)}
                  </Text>
                </View>
              ) : null}

              <Button
                label="Ajukan Tarik Saldo"
                disabled={!policy.bankAccount || gross <= 0}
                loading={withdrawMut.isPending}
                onPress={() => withdrawMut.mutate()}
              />
            </SurfaceCard>
          </>
        )}

        <Text style={[styles.secTitle, { color: colors.foreground, marginTop: 4 }]}>
          Riwayat Penarikan
        </Text>

        {historyQ.isPending ? (
          <OrderCardSkeleton count={2} />
        ) : (historyQ.data ?? []).length === 0 ? (
          <EmptyState title="Belum ada riwayat penarikan" />
        ) : (
          (historyQ.data ?? []).map((w) => (
            <SurfaceCard key={w.id} style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <StatusPill value={String(w.status)} kind="raw" />
                <Text style={{ fontFamily: FONTS.mono, fontSize: 11.5, color: colors.mutedForeground }}>
                  {w.withdrawalNumber}
                </Text>
              </View>
              <Text
                style={[
                  { fontFamily: FONTS.displayBold, fontSize: 18, color: colors.foreground },
                  TYPOGRAPHY.tabular,
                ]}
              >
                {formatIDR(w.netAmount)}
              </Text>
              <Text
                style={[
                  { fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground },
                  TYPOGRAPHY.tabular,
                ]}
              >
                Bruto {formatIDR(w.grossAmount)} · Biaya {formatIDR(w.feeAmount)} · {w.bankName}{" "}
                {w.bankAccountMasked}
              </Text>
              {w.decisionNote ? (
                <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 12, color: colors.destructive }}>
                  Catatan: {String(w.decisionNote)}
                </Text>
              ) : null}
              {w.status === "pending" ? (
                <Button
                  label="Batalkan Pengajuan"
                  variant="outline"
                  loading={cancelWdMut.isPending}
                  onPress={() =>
                    appAlert(
                      "Batalkan penarikan?",
                      "Dana akan dikembalikan ke saldo siap tarik toko Anda.",
                      [
                        { text: "Kembali", style: "cancel" },
                        {
                          text: "Batalkan",
                          style: "destructive",
                          onPress: () => cancelWdMut.mutate(String(w.id)),
                        },
                      ],
                    )
                  }
                />
              ) : null}
            </SurfaceCard>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontFamily: FONTS.displayBold, fontSize: 20, letterSpacing: -0.3 },
  content: { padding: SPACING.block, gap: 14, paddingBottom: 32 },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  secTitle: { fontFamily: FONTS.displayBold, fontSize: 15.5 },
  editBankBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  bankSummary: {
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    padding: 12,
    gap: 2,
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  presetChip: {
    borderWidth: 1,
    borderRadius: RADIUS.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  input: {
    minHeight: SPACING.tapMin,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    fontFamily: FONTS.body,
    fontSize: 14.5,
  },
  feeBox: {
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 12,
    gap: 4,
  },
});
