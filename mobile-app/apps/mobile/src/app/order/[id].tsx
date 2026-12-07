import React, { useEffect, useState } from "react";
import {
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  QrCode,
  RefreshCw,
  RotateCcw,
  Wallet,
} from "lucide-react-native";
import {
  formatIDR,
  safeExternalHref,
  toSafeUiErrorMessage,
  type EntitlementDTO,
  type QrisInvoiceDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { StatusPill } from "../../components/StatusPill";
import { Button } from "../../components/Button";
import { CardSkeleton, ErrorState } from "../../components/States";

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [qrisInvoice, setQrisInvoice] = useState<QrisInvoiceDTO | null>(null);
  const [checkCooldown, setCheckCooldown] = useState(0);
  const [revealedCodes, setRevealedCodes] = useState<Record<string, string>>({});
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [refundReason, setRefundReason] = useState("");

  const orderQ = useQuery({
    queryKey: ["order-detail", id],
    queryFn: async () =>
      (await apiRequest<{ order: any; receipt: any; entitlements?: EntitlementDTO[] }>(`/v1/orders/${id}`))
        .data,
    enabled: Boolean(id),
  });

  const order = orderQ.data?.order;
  const receipt = orderQ.data?.receipt;
  const entitlements = orderQ.data?.entitlements ?? [];

  const paymentQ = useQuery({
    queryKey: ["order-payment", id],
    queryFn: async () => (await apiRequest<QrisInvoiceDTO>(`/v1/payments/order/${id}`)).data,
    enabled: Boolean(id) && order?.status === "awaiting_payment",
    retry: false,
  });

  useEffect(() => {
    if (paymentQ.data) setQrisInvoice(paymentQ.data);
  }, [paymentQ.data]);

  useEffect(() => {
    if (checkCooldown <= 0) return;
    const timer = setInterval(() => {
      setCheckCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [checkCooldown]);

  const payCreditMut = useMutation({
    mutationFn: () => apiRequest("/v1/orders/pay-credit", { method: "POST", body: { orderId: id } }),
    onSuccess: () => {
      Alert.alert("Pembayaran berhasil", "Pesanan dibayar menggunakan saldo MyPay.");
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-entitlements"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (err) => Alert.alert("Pembayaran gagal", toSafeUiErrorMessage(err)),
  });

  const startQrisMut = useMutation({
    mutationFn: (refresh?: boolean) =>
      apiRequest<QrisInvoiceDTO>(`/v1/payments/order/${id}/qris`, {
        method: "POST",
        body: { provider: "digitalpedia", refresh: Boolean(refresh) },
      }),
    onSuccess: (res) => {
      setQrisInvoice(res.data);
      void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
    },
    onError: (err) => Alert.alert("QRIS belum tersedia", toSafeUiErrorMessage(err)),
  });

  const checkQrisMut = useMutation({
    mutationFn: (paymentId: string) =>
      apiRequest<{ status: string; cooldownSecondsLeft: number }>(`/v1/payments/${paymentId}/check`, {
        method: "POST",
      }),
    onSuccess: (res) => {
      if (res.data.cooldownSecondsLeft > 0) {
        setCheckCooldown(res.data.cooldownSecondsLeft);
      }
      if (res.data.status === "paid") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Alert.alert("Pembayaran diterima", "Pesanan Anda sudah lunas dan produk siap diakses.");
        void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
        void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
        void queryClient.invalidateQueries({ queryKey: ["buyer-entitlements"] });
        void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      } else {
        Alert.alert("Belum terbayar", "Pembayaran QRIS belum terdeteksi. Coba cek lagi sebentar.");
      }
    },
    onError: (err) => Alert.alert("Cek status gagal", toSafeUiErrorMessage(err)),
  });

  const revealCodeMut = useMutation({
    mutationFn: async (entitlementId: string) => {
      const res = await apiRequest<{ code: string }>(`/v1/orders/entitlements/${entitlementId}/code`, {
        method: "POST",
      });
      return { entitlementId, code: res.data.code };
    },
    onSuccess: async ({ entitlementId, code }) => {
      setRevealedCodes((prev) => ({ ...prev, [entitlementId]: code }));
      await Clipboard.setStringAsync(code);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert("Kode disalin", "Kode lisensi/stok sudah ditampilkan dan disalin ke clipboard.");
    },
    onError: (err) => Alert.alert("Kode tidak tersedia", toSafeUiErrorMessage(err)),
  });

  const downloadMut = useMutation({
    mutationFn: async (entitlementId: string) =>
      (
        await apiRequest<{ url: string; filename: string; remaining: number }>(
          `/v1/orders/entitlements/${entitlementId}/download`,
          { method: "POST" },
        )
      ).data,
    onSuccess: async (data) => {
      const safe = safeExternalHref(data.url);
      if (!safe) {
        Alert.alert("Tautan tidak valid", "URL unduhan ditolak demi keamanan.");
        return;
      }
      await Linking.openURL(safe);
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-entitlements"] });
    },
    onError: (err) => Alert.alert("Unduhan gagal", toSafeUiErrorMessage(err)),
  });

  const confirmMut = useMutation({
    mutationFn: () => apiRequest(`/v1/orders/${id}/confirm-receipt`, { method: "POST" }),
    onSuccess: () => {
      Alert.alert("Pesanan selesai", "Konfirmasi penerimaan dicatat dan dana rekber dilepaskan ke seller.");
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
    },
    onError: (err) => Alert.alert("Konfirmasi gagal", toSafeUiErrorMessage(err)),
  });

  const refundMut = useMutation({
    mutationFn: (reason: string) =>
      apiRequest(`/v1/orders/${id}/refund`, {
        method: "POST",
        body: { reason },
      }),
    onSuccess: () => {
      setShowRefundForm(false);
      setRefundReason("");
      Alert.alert("Pengajuan refund terkirim", "Tim keuangan akan meninjau permohonan refund Anda.");
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
    },
    onError: (err) => Alert.alert("Refund gagal", toSafeUiErrorMessage(err)),
  });

  const cancelMut = useMutation({
    mutationFn: () =>
      apiRequest(`/v1/orders/${id}/cancel`, {
        method: "POST",
        body: { reason: "Dibatalkan oleh pembeli melalui aplikasi mobile" },
      }),
    onSuccess: () => {
      Alert.alert("Pesanan dibatalkan", "Pesanan berhasil dibatalkan.");
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
    },
    onError: (err) => Alert.alert("Pembatalan gagal", toSafeUiErrorMessage(err)),
  });

  const activePayUrl = safeExternalHref(qrisInvoice?.payUrl ?? null);
  const activeQrImage = safeExternalHref(qrisInvoice?.qrImageUrl ?? null);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Kembali" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Detail Pesanan</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={orderQ.isRefetching}
            onRefresh={() => {
              void orderQ.refetch();
              if (order?.status === "awaiting_payment") void paymentQ.refetch();
            }}
            tintColor={colors.primary}
          />
        }
      >
        {orderQ.isPending ? (
          <CardSkeleton rows={3} />
        ) : orderQ.isError || !order ? (
          <ErrorState onRetry={() => void orderQ.refetch()} />
        ) : (
          <>
            <SurfaceCard style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <StatusPill value={String(order.status)} kind="order" />
                <Text style={{ fontFamily: "monospace", fontSize: 12, color: colors.mutedForeground }}>
                  {order.order_number}
                </Text>
              </View>
              <Text style={[{ fontSize: 22, fontWeight: "800", color: colors.foreground }, TYPOGRAPHY.tabular]}>
                {formatIDR(order.total_amount)}
              </Text>
              {(order.order_items ?? []).map((it: any) => (
                <Text key={it.id} style={{ fontSize: 14, color: colors.foreground }}>
                  {it.quantity}x {it.title} ({formatIDR(it.unit_price)})
                </Text>
              ))}
            </SurfaceCard>

            {order.status === "awaiting_payment" ? (
              <SurfaceCard style={{ gap: 12 }}>
                <Text style={{ fontSize: 15.5, fontWeight: "700", color: colors.foreground }}>
                  Selesaikan Pembayaran
                </Text>

                {qrisInvoice && (activeQrImage || activePayUrl) ? (
                  <View style={[styles.qrisBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <Text style={{ fontSize: 13, fontWeight: "700", color: colors.foreground }}>
                      Scan QRIS ({qrisInvoice.paymentNumber || qrisInvoice.provider.toUpperCase()})
                    </Text>

                    {activeQrImage ? (
                      <View style={styles.qrFrame}>
                        <Image
                          source={{ uri: activeQrImage }}
                          style={styles.qrImage}
                          contentFit="contain"
                          cachePolicy="memory"
                        />
                      </View>
                    ) : null}

                    <View style={styles.breakdown}>
                      <RowLine label="Nominal pesanan" value={formatIDR(qrisInvoice.amount)} />
                      {qrisInvoice.fee > 0 ? (
                        <RowLine label="Biaya layanan" value={formatIDR(qrisInvoice.fee)} />
                      ) : null}
                      {qrisInvoice.uniqueCode > 0 ? (
                        <RowLine label="Kode unik" value={formatIDR(qrisInvoice.uniqueCode)} />
                      ) : null}
                      <RowLine label="Total bayar" value={formatIDR(qrisInvoice.total)} bold />
                    </View>

                    {qrisInvoice.expiredAt ? (
                      <Text style={{ fontSize: 11.5, color: colors.mutedForeground, textAlign: "center" }}>
                        Berlaku hingga {new Date(qrisInvoice.expiredAt).toLocaleString("id-ID")}
                      </Text>
                    ) : null}

                    <Button
                      label={
                        checkCooldown > 0
                          ? `Cek status lagi (${checkCooldown}d)`
                          : "Cek Status Pembayaran"
                      }
                      icon={<RefreshCw size={15} color={colors.primaryForeground} />}
                      disabled={checkCooldown > 0}
                      loading={checkQrisMut.isPending}
                      onPress={() => checkQrisMut.mutate(qrisInvoice.paymentId)}
                    />

                    {activePayUrl ? (
                      <Button
                        label="Buka halaman pembayaran"
                        variant="outline"
                        icon={<ExternalLink size={15} color={colors.foreground} />}
                        onPress={() => void Linking.openURL(activePayUrl)}
                      />
                    ) : null}
                  </View>
                ) : (
                  <Button
                    label="Bayar via QRIS Instan"
                    icon={<QrCode size={16} color={colors.primaryForeground} />}
                    loading={startQrisMut.isPending}
                    onPress={() => startQrisMut.mutate(false)}
                  />
                )}

                <Button
                  label="Bayar dengan Saldo MyPay"
                  variant={qrisInvoice && (activeQrImage || activePayUrl) ? "secondary" : "primary"}
                  icon={
                    <Wallet
                      size={16}
                      color={
                        qrisInvoice && (activeQrImage || activePayUrl)
                          ? colors.foreground
                          : colors.primaryForeground
                      }
                    />
                  }
                  loading={payCreditMut.isPending}
                  onPress={() => payCreditMut.mutate()}
                />
                <Button
                  label="Batalkan pesanan"
                  variant="outline"
                  loading={cancelMut.isPending}
                  onPress={() => cancelMut.mutate()}
                />
              </SurfaceCard>
            ) : null}

            {entitlements.length > 0 ? (
              <SurfaceCard style={{ gap: 12 }}>
                <Text style={{ fontSize: 15.5, fontWeight: "700", color: colors.foreground }}>
                  Akses Produk Digital
                </Text>
                {entitlements.map((ent) => {
                  const revealed = revealedCodes[ent.id];
                  const isRevoked = Boolean(ent.revokedAt);
                  return (
                    <View
                      key={ent.id}
                      style={[
                        styles.entCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Text style={{ fontSize: 14, fontWeight: "700", color: colors.foreground }}>
                        {ent.productName}
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                        {isRevoked
                          ? "Akses produk dicabut."
                          : ent.deliveryMode === "code"
                            ? "Pengiriman kode lisensi / akun"
                            : `Unduhan terpakai: ${ent.downloadCount}${ent.downloadLimit ? ` / ${ent.downloadLimit}` : ""}`}
                      </Text>

                      {revealed ? (
                        <Pressable
                          onPress={async () => {
                            await Clipboard.setStringAsync(revealed);
                            void Haptics.selectionAsync();
                            Alert.alert("Disalin", "Kode berhasil disalin ke clipboard.");
                          }}
                          style={[
                            styles.codeBox,
                            { backgroundColor: colors.card, borderColor: colors.primary },
                          ]}
                        >
                          <Text
                            style={{
                              flex: 1,
                              fontFamily: "monospace",
                              fontSize: 13.5,
                              color: colors.foreground,
                            }}
                            selectable
                          >
                            {revealed}
                          </Text>
                          <Copy size={16} color={colors.primary} />
                        </Pressable>
                      ) : null}

                      {!isRevoked ? (
                        ent.deliveryMode === "code" ? (
                          <Button
                            label={revealed ? "Salin ulang kode" : "Lihat & Salin Kode"}
                            variant="secondary"
                            icon={<KeyRound size={15} color={colors.foreground} />}
                            loading={revealCodeMut.isPending}
                            onPress={() => revealCodeMut.mutate(ent.id)}
                          />
                        ) : (
                          <Button
                            label="Unduh Berkas"
                            icon={<Download size={15} color={colors.primaryForeground} />}
                            loading={downloadMut.isPending}
                            onPress={() => downloadMut.mutate(ent.id)}
                          />
                        )
                      ) : null}
                    </View>
                  );
                })}
              </SurfaceCard>
            ) : null}

            {receipt &&
            order.status !== "completed" &&
            order.status !== "cancelled" &&
            order.status !== "refunded" ? (
              <SurfaceCard style={{ gap: 10 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colors.foreground }}>
                  Rekber & Penerimaan Produk Digital
                </Text>
                <Text style={{ fontSize: 13, color: colors.mutedForeground, lineHeight: 19 }}>
                  Periksa produk digital Anda di atas. Jika sudah sesuai, konfirmasi penerimaan untuk
                  menyelesaikan pesanan dan melepas dana ke seller.
                </Text>
                <Button
                  label="Konfirmasi terima"
                  icon={<CheckCircle2 size={16} color={colors.primaryForeground} />}
                  loading={confirmMut.isPending}
                  onPress={() => confirmMut.mutate()}
                />

                {!showRefundForm ? (
                  <Button
                    label="Ajukan kendala / refund"
                    variant="outline"
                    icon={<RotateCcw size={15} color={colors.foreground} />}
                    onPress={() => setShowRefundForm(true)}
                  />
                ) : (
                  <View style={{ gap: 8, marginTop: 4 }}>
                    <TextInput
                      value={refundReason}
                      onChangeText={setRefundReason}
                      multiline
                      placeholder="Jelaskan kendala pesanan minimal 10 karakter..."
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.refundInput,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          color: colors.foreground,
                        },
                      ]}
                    />
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Button
                          label="Batal"
                          variant="outline"
                          onPress={() => {
                            setShowRefundForm(false);
                            setRefundReason("");
                          }}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button
                          label="Kirim Refund"
                          variant="destructive"
                          disabled={refundReason.trim().length < 10}
                          loading={refundMut.isPending}
                          onPress={() => refundMut.mutate(refundReason.trim())}
                        />
                      </View>
                    </View>
                  </View>
                )}
              </SurfaceCard>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function RowLine({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
      <Text
        style={{
          fontSize: bold ? 13.5 : 12.5,
          fontWeight: bold ? "700" : "400",
          color: bold ? colors.foreground : colors.mutedForeground,
        }}
      >
        {label}
      </Text>
      <Text
        style={[
          {
            fontSize: bold ? 14.5 : 12.5,
            fontWeight: bold ? "800" : "600",
            color: colors.foreground,
          },
          TYPOGRAPHY.tabular,
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  backBtn: { width: SPACING.tapMin, height: SPACING.tapMin, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700" },
  content: { padding: SPACING.block, gap: 14, paddingBottom: 32 },
  qrisBox: {
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    padding: 14,
    gap: 12,
  },
  qrFrame: {
    alignSelf: "center",
    backgroundColor: "#FFFFFF",
    padding: 12,
    borderRadius: RADIUS.panel,
  },
  qrImage: {
    width: 210,
    height: 210,
  },
  breakdown: {
    gap: 6,
  },
  entCard: {
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    padding: 12,
    gap: 8,
  },
  codeBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  refundInput: {
    minHeight: 82,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 12,
    fontSize: 14,
    textAlignVertical: "top",
  },
});
