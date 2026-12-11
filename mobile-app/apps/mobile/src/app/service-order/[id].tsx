import React, { useEffect, useState } from "react";
import {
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  RotateCcw,
  ShieldAlert,
} from "lucide-react-native";
import {
  formatIDR,
  safeExternalHref,
  toSafeUiErrorMessage,
} from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { supabase } from "../../services/supabase";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { StatusPill } from "../../components/StatusPill";
import { Button } from "../../components/Button";
import { EmptyState, ErrorState, OrderDetailSkeleton } from "../../components/States";
import { appAlert } from "../../components/FeedbackHost";

/**
 * Ruang Kerja Pesanan Jasa Pembeli (`src/routes/_authenticated/dashboard.jasa.$orderId.tsx` di Web):
 * Memuat kontrak brief, daftar kiriman hasil (`marketplace_service_deliveries`),
 * konfirmasi terima hasil (pelepasan dana Rekber), permintaan revisi, dan pengajuan komplain.
 */
export default function ServiceOrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [actionMode, setActionMode] = useState<"none" | "revision" | "complaint">("none");
  const [reasonDraft, setReasonDraft] = useState("");

  const detailQ = useQuery({
    queryKey: ["service-order-detail", id],
    queryFn: async () =>
      (
        await apiRequest<{
          order: any;
          contract: any;
          deliveries: any[];
          events: any[];
        }>(`/v1/orders/service-orders/${id}`)
      ).data,
    enabled: Boolean(id),
  });

  const order = detailQ.data?.order;
  const contract = detailQ.data?.contract;
  const deliveries = detailQ.data?.deliveries ?? [];
  const latestDelivery = deliveries[0] ?? null;

  const acceptMut = useMutation({
    mutationFn: (deliveryId: string) =>
      apiRequest(`/v1/orders/service-orders/${id}/accept`, {
        method: "POST",
        body: { deliveryId },
      }),
    onSuccess: () => {
      appAlert(
        "Pekerjaan diterima",
        "Terima kasih. Dana Rekber telah dilepaskan ke seller dan pesanan selesai.",
      );
      void detailQ.refetch();
      void queryClient.invalidateQueries({ queryKey: ["buyer-service-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
    },
    onError: (err) => appAlert("Gagal menerima hasil", toSafeUiErrorMessage(err)),
  });

  const revisionMut = useMutation({
    mutationFn: ({ deliveryId, reason }: { deliveryId: string; reason: string }) =>
      apiRequest(`/v1/orders/service-orders/${id}/revision`, {
        method: "POST",
        body: { deliveryId, reason },
      }),
    onSuccess: () => {
      setActionMode("none");
      setReasonDraft("");
      appAlert("Permintaan revisi terkirim", "Seller telah diberi tahu untuk memperbaiki hasil.");
      void detailQ.refetch();
    },
    onError: (err) => appAlert("Gagal meminta revisi", toSafeUiErrorMessage(err)),
  });

  const complaintMut = useMutation({
    mutationFn: (reason: string) =>
      apiRequest(`/v1/orders/service-orders/${id}/complaint`, {
        method: "POST",
        body: { deliveryId: latestDelivery?.id ?? null, reason },
      }),
    onSuccess: () => {
      setActionMode("none");
      setReasonDraft("");
      appAlert("Komplain dibuka", "Tim moderasi Ebrystore akan meninjau kontrak dan bukti kerja.");
      void detailQ.refetch();
    },
    onError: (err) => appAlert("Gagal membuka komplain", toSafeUiErrorMessage(err)),
  });

  const workState = String(contract?.work_state ?? order?.status ?? "");

  useEffect(() => {
    if (!id) return;
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ["service-order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-service-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
    };
    const ch = supabase
      .channel(`mobile-service-order-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "marketplace_service_orders", filter: `order_id=eq.${id}` },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "marketplace_service_deliveries", filter: `order_id=eq.${id}` },
        refresh,
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [id, queryClient]);

  const downloadDeliveryMut = useMutation({
    mutationFn: async (deliveryId: string) =>
      (
        await apiRequest<{ url: string; filename: string }>(
          `/v1/orders/service-orders/${id}/deliveries/${deliveryId}/download`,
          { method: "POST" },
        )
      ).data,
    onSuccess: async (data) => {
      const safe = safeExternalHref(data.url);
      if (!safe) {
        appAlert("Tautan tidak valid", "URL unduhan berkas ditolak demi keamanan.");
        return;
      }
      await Linking.openURL(safe);
    },
    onError: (err) => appAlert("Unduhan gagal", toSafeUiErrorMessage(err)),
  });

  const cancelOverdueMut = useMutation({
    mutationFn: () =>
      apiRequest(`/v1/orders/service-orders/${id}/cancel-overdue`, {
        method: "POST",
        body: { reason: "Tenggat pengerjaan terlewati" },
      }),
    onSuccess: () => {
      appAlert(
        "Pesanan dibatalkan",
        "Pesanan jasa yang melewati tenggat dibatalkan dan dana dikembalikan ke Saldo Ebrystore.",
      );
      void detailQ.refetch();
      void queryClient.invalidateQueries({ queryKey: ["buyer-service-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (err) => appAlert("Pembatalan belum dapat diproses", toSafeUiErrorMessage(err)),
  });

  const canCancelOverdue =
    Boolean(contract?.due_at) &&
    Date.parse(String(contract.due_at)) < Date.now() &&
    ["in_progress", "revision_requested", "awaiting_requirements_approval"].includes(workState) &&
    order?.status !== "cancelled" &&
    order?.status !== "refunded" &&
    order?.status !== "completed";

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View
        style={[
          styles.header,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable accessibilityLabel="Kembali" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={21} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Pesanan Jasa</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={detailQ.isRefetching}
            onRefresh={() => void detailQ.refetch()}
            tintColor={colors.foreground}
          />
        }
      >
        {detailQ.isPending ? (
          <OrderDetailSkeleton />
        ) : detailQ.isError || !order ? (
          <View style={{ padding: SPACING.block }}>
            <ErrorState onRetry={() => void detailQ.refetch()} />
          </View>
        ) : (
          <>
            <View style={[styles.section, { borderBottomColor: colors.border }]}>
              <View style={styles.topMetaRow}>
                <StatusPill value={workState} kind="order" />
                <Text style={[styles.orderNo, { color: colors.mutedForeground }]}>
                  {order.order_number}
                </Text>
              </View>

              <Text style={[styles.serviceName, { color: colors.foreground }]}>
                {contract?.marketplace_services?.name ?? "Pesanan Jasa Ebrystore"}
              </Text>

              <Text style={[styles.totalText, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                {formatIDR(order.total_amount)}
              </Text>

              {contract?.due_at ? (
                <View style={styles.dueRow}>
                  <Clock size={14} color={colors.mutedForeground} />
                  <Text style={[styles.dueText, { color: colors.mutedForeground }]}>
                    Tenggat pengerjaan: {new Date(contract.due_at).toLocaleDateString("id-ID")}
                  </Text>
                </View>
              ) : null}

              {order.status === "awaiting_payment" ? (
                <Button
                  label="Lanjutkan Pembayaran Pesanan"
                  onPress={() => router.push(`/order/${order.id}`)}
                />
              ) : null}

              {canCancelOverdue ? (
                <Button
                  label="Batalkan Pesanan (Lewat Tenggat)"
                  variant="destructive"
                  loading={cancelOverdueMut.isPending}
                  onPress={() =>
                    appAlert(
                      "Batalkan pesanan lewat tenggat?",
                      "Dana rekber akan dikembalikan penuh ke Saldo Ebrystore Anda.",
                      [
                        { text: "Kembali", style: "cancel" },
                        {
                          text: "Ya, batalkan",
                          style: "destructive",
                          onPress: () => cancelOverdueMut.mutate(),
                        },
                      ],
                    )
                  }
                />
              ) : null}
            </View>

            {/* Brief Pembeli */}
            {contract?.requirements ? (
              <View style={[styles.section, { borderBottomColor: colors.border }]}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>
                  Brief Kebutuhan Anda
                </Text>
                <Text style={[styles.bodyText, { color: colors.mutedForeground }]}>
                  {String(contract.requirements)}
                </Text>
              </View>
            ) : null}

            {/* Daftar Kiriman Hasil Pekerjaan Seller */}
            <View style={[styles.section, { borderBottomWidth: 0 }]}>
              <Text style={[styles.secTitle, { color: colors.foreground }]}>
                Hasil Pekerjaan Seller ({deliveries.length})
              </Text>

              {deliveries.length === 0 ? (
                <EmptyState
                  title="Belum ada hasil yang diunggah"
                  description="Seller sedang memproses brief Anda. Anda akan menerima notifikasi saat hasil dikirim."
                />
              ) : (
                deliveries.map((del) => {
                  const safeUrl = safeExternalHref(del.url);
                  return (
                    <View
                      key={del.id}
                      style={[
                        styles.delivBox,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.topMetaRow}>
                        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: colors.primary }}>
                          Versi #{del.version}
                        </Text>
                        <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: colors.mutedForeground }}>
                          {new Date(del.created_at).toLocaleString("id-ID")}
                        </Text>
                      </View>
                      {del.summary || del.note ? (
                        <Text style={[styles.bodyText, { color: colors.foreground }]}>
                          {String(del.summary || del.note)}
                        </Text>
                      ) : null}
                      {safeUrl ? (
                        <Button
                          label="Buka Tautan Hasil"
                          variant="outline"
                          icon={<ExternalLink size={15} color={colors.foreground} />}
                          onPress={() => void Linking.openURL(safeUrl)}
                        />
                      ) : null}
                      {del.kind === "file" && del.storage_path ? (
                        <Button
                          label={del.original_name ? `Unduh ${String(del.original_name)}` : "Unduh Berkas Hasil"}
                          variant="outline"
                          icon={<Download size={15} color={colors.foreground} />}
                          loading={downloadDeliveryMut.isPending}
                          onPress={() => downloadDeliveryMut.mutate(String(del.id))}
                        />
                      ) : null}
                    </View>
                  );
                })
              )}

              {latestDelivery &&
              order.status !== "completed" &&
              order.status !== "cancelled" &&
              order.status !== "refunded" ? (
                <View style={{ gap: 8, marginTop: 4 }}>
                  <Button
                    label="Terima Hasil & Lepas Dana Rekber"
                    icon={<CheckCircle2 size={16} color={colors.primaryForeground} />}
                    loading={acceptMut.isPending}
                    onPress={() => acceptMut.mutate(String(latestDelivery.id))}
                  />

                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Button
                      label="Minta Revisi"
                      variant="outline"
                      icon={<RotateCcw size={15} color={colors.foreground} />}
                      onPress={() => setActionMode((m) => (m === "revision" ? "none" : "revision"))}
                      style={{ flex: 1 }}
                    />
                    <Button
                      label="Komplain"
                      variant="outline"
                      icon={<ShieldAlert size={15} color={colors.destructive} />}
                      onPress={() => setActionMode((m) => (m === "complaint" ? "none" : "complaint"))}
                      style={{ flex: 1 }}
                    />
                  </View>

                  {actionMode !== "none" ? (
                    <View style={{ gap: 8, marginTop: 4 }}>
                      <TextInput
                        value={reasonDraft}
                        onChangeText={setReasonDraft}
                        multiline
                        placeholder={
                          actionMode === "revision"
                            ? "Tuliskan bagian yang perlu direvisi minimal 10 karakter..."
                            : "Jelaskan ketidaksesuaian dengan kesepakatan minimal 10 karakter..."
                        }
                        placeholderTextColor={colors.mutedForeground}
                        style={[
                          styles.reasonInput,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            color: colors.foreground,
                          },
                        ]}
                      />
                      <Button
                        label={actionMode === "revision" ? "Kirim Permintaan Revisi" : "Kirim Komplain"}
                        variant={actionMode === "complaint" ? "destructive" : "primary"}
                        disabled={reasonDraft.trim().length < 10}
                        loading={revisionMut.isPending || complaintMut.isPending}
                        onPress={() => {
                          if (actionMode === "revision") {
                            revisionMut.mutate({
                              deliveryId: String(latestDelivery.id),
                              reason: reasonDraft.trim(),
                            });
                          } else {
                            complaintMut.mutate(reasonDraft.trim());
                          }
                        }}
                      />
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { flex: 1, fontFamily: FONTS.displayBold, fontSize: 17, textAlign: "center" },
  content: { paddingBottom: 32 },
  section: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  topMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  orderNo: { fontFamily: FONTS.mono, fontSize: 12 },
  serviceName: { fontFamily: FONTS.displayBold, fontSize: 19, lineHeight: 25 },
  totalText: { fontFamily: FONTS.displayBold, fontSize: 22 },
  dueRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  dueText: { fontFamily: FONTS.body, fontSize: 12.5 },
  secTitle: { fontFamily: FONTS.displayBold, fontSize: 15.5 },
  bodyText: { fontFamily: FONTS.body, fontSize: 13.5, lineHeight: 20 },
  delivBox: {
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    padding: 12,
    gap: 8,
  },
  reasonInput: {
    minHeight: 86,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 12,
    fontFamily: FONTS.body,
    fontSize: 13.5,
    textAlignVertical: "top",
  },
});
