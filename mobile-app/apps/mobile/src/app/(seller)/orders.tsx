import React, { useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  MessageCircle,
  Send,
  X,
  XCircle,
} from "lucide-react-native";
import { formatIDR, toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { SiteHeader } from "../../components/SiteHeader";
import { StatusPill } from "../../components/StatusPill";
import { Button } from "../../components/Button";
import { EmptyState, ErrorState, OrderCardSkeleton } from "../../components/States";
import { showToast } from "../../components/FeedbackHost";

const ORDER_FILTERS = [
  { key: "all", label: "Semua" },
  { key: "action_required", label: "Perlu Aksi" },
  { key: "waiting_review", label: "Menunggu Terima" },
  { key: "completed", label: "Selesai" },
  { key: "refund", label: "Refund" },
] as const;

export default function SellerOrdersScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"products" | "services">("products");
  const [filter, setFilter] = useState<string>("all");
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [deliverySummary, setDeliverySummary] = useState("");
  const [deliveryUrl, setDeliveryUrl] = useState("");
  const [deliveryNote, setDeliveryNote] = useState("");
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  const ordersQ = useQuery({
    queryKey: ["seller-orders", tab, filter],
    queryFn: async () =>
      (
        await apiRequest<any[]>(
          tab === "products"
            ? `/v1/seller/orders?filter=${encodeURIComponent(filter)}`
            : "/v1/seller/service-orders",
        )
      ).data,
  });

  function closeModal() {
    setSelectedOrder(null);
    setDeliverySummary("");
    setDeliveryUrl("");
    setDeliveryNote("");
    setRejectMode(false);
    setRejectReason("");
  }

  const approveReqMut = useMutation({
    mutationFn: (orderId: string) =>
      apiRequest(`/v1/seller/service-orders/${orderId}/approve-requirements`, {
        method: "POST",
      }),
    onSuccess: () => {
      showToast({
        title: "Brief pembeli disetujui",
        message: "Status pesanan jasa kini Sedang Dikerjakan.",
        kind: "success",
      });
      closeModal();
      void ordersQ.refetch();
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
    },
    onError: (err) => {
      showToast({
        title: "Gagal menyetujui brief",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const rejectReqMut = useMutation({
    mutationFn: ({ orderId, reason }: { orderId: string; reason: string }) =>
      apiRequest(`/v1/seller/service-orders/${orderId}/reject-requirements`, {
        method: "POST",
        body: { reason },
      }),
    onSuccess: () => {
      showToast({
        title: "Pesanan jasa ditolak",
        message: "Pesanan dibatalkan dan dana dikembalikan ke saldo pembeli.",
        kind: "info",
      });
      closeModal();
      void ordersQ.refetch();
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
    },
    onError: (err) => {
      showToast({
        title: "Gagal menolak pesanan",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const deliverServiceMut = useMutation({
    mutationFn: (orderId: string) => {
      if (deliverySummary.trim().length < 5) {
        throw new Error("Ringkasan hasil pekerjaan minimal 5 karakter.");
      }
      const cleanUrl = deliveryUrl.trim();
      if (cleanUrl && !cleanUrl.toLowerCase().startsWith("https://")) {
        throw new Error("Tautan hasil pekerjaan wajib diawali https://");
      }
      return apiRequest(`/v1/seller/service-orders/${orderId}/deliver`, {
        method: "POST",
        body: {
          summary: deliverySummary.trim(),
          ...(cleanUrl ? { url: cleanUrl } : {}),
          ...(deliveryNote.trim() ? { note: deliveryNote.trim() } : {}),
        },
      });
    },
    onSuccess: () => {
      showToast({
        title: "Hasil pekerjaan terkirim",
        message: "Pembeli telah diberi tahu untuk memeriksa dan melepas dana Rekber.",
        kind: "success",
      });
      closeModal();
      void ordersQ.refetch();
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
    },
    onError: (err) => {
      showToast({
        title: "Gagal mengirim hasil",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const selectedId = String(selectedOrder?.id ?? selectedOrder?.order_id ?? "");
  const selectedWorkState = String(selectedOrder?.work_state ?? selectedOrder?.status ?? "");
  const briefText =
    typeof selectedOrder?.requirements === "string"
      ? selectedOrder.requirements
      : selectedOrder?.requirements && typeof selectedOrder.requirements === "object"
        ? JSON.stringify(selectedOrder.requirements)
        : "";

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.background }]}>
      <SiteHeader variant="seller" />
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>Pesanan Masuk</Text>
        <View style={styles.segRow}>
          {(
            [
              { key: "products", label: "Produk Digital" },
              { key: "services", label: "Pesanan Jasa" },
            ] as const
          ).map((t) => {
            const active = tab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setTab(t.key)}
                style={[
                  styles.segBtn,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: active ? colors.primaryForeground : colors.foreground,
                    fontFamily: FONTS.bodySemi,
                    fontSize: 13,
                  }}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {tab === "products" ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={styles.filterRow}
        >
          {ORDER_FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.primary : colors.card,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: active ? colors.primaryForeground : colors.mutedForeground,
                    fontFamily: FONTS.bodySemi,
                    fontSize: 12.5,
                  }}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <FlashList
        data={ordersQ.data ?? []}
        estimatedItemSize={128}
        keyExtractor={(item, idx) => String(item.id ?? item.order_id ?? idx)}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        refreshControl={
          <RefreshControl
            refreshing={ordersQ.isRefetching}
            onRefresh={() => void ordersQ.refetch()}
            tintColor={colors.primary}
          />
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => setSelectedOrder(item)}>
            <SurfaceCard style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <StatusPill value={String(item.status ?? "pending")} kind="order" />
                <Text style={{ fontFamily: FONTS.mono, fontSize: 11.5, color: colors.mutedForeground }}>
                  {String(item.order_number ?? "")}
                </Text>
              </View>
              <Text
                style={{ fontFamily: FONTS.bodySemi, fontSize: 14.5, color: colors.foreground }}
                numberOfLines={2}
              >
                {String(item.product_name ?? item.service_name ?? item.title ?? "Pesanan Toko")}
              </Text>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text
                  style={[
                    { fontFamily: FONTS.displayBold, fontSize: 15, color: colors.price },
                    TYPOGRAPHY.tabular,
                  ]}
                >
                  {formatIDR(Number(item.total_amount ?? item.seller_amount ?? item.total ?? 0))}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  {item.due_at ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Clock size={12} color={colors.mutedForeground} />
                      <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: colors.mutedForeground }}>
                        Tenggat {new Date(item.due_at).toLocaleDateString("id-ID")}
                      </Text>
                    </View>
                  ) : item.created_at ? (
                    <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: colors.mutedForeground }}>
                      {new Date(item.created_at).toLocaleDateString("id-ID")}
                    </Text>
                  ) : null}
                  <ChevronRight size={15} color={colors.primary} />
                </View>
              </View>
            </SurfaceCard>
          </Pressable>
        )}
        ListEmptyComponent={
          ordersQ.isPending ? (
            <OrderCardSkeleton count={4} />
          ) : ordersQ.isError ? (
            <ErrorState onRetry={() => void ordersQ.refetch()} />
          ) : (
            <EmptyState
              title="Belum ada pesanan di filter ini"
              description="Pesanan pelanggan akan muncul otomatis begitu pembayaran terkonfirmasi."
            />
          )
        }
      />

      {/* Sheet Detail & Aksi Pesanan Seller */}
      <Modal visible={Boolean(selectedOrder)} transparent animationType="slide" onRequestClose={closeModal}>
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalBackdrop} onPress={closeModal} />
          {selectedOrder ? (
            <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.modalHead, { borderBottomColor: colors.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: FONTS.displayBold, fontSize: 17, color: colors.foreground }}>
                    {tab === "services" ? "Kelola Pesanan Jasa" : "Detail Pesanan Produk"}
                  </Text>
                  <Text style={{ fontFamily: FONTS.mono, fontSize: 12, color: colors.mutedForeground }}>
                    {String(selectedOrder.order_number ?? "")}
                  </Text>
                </View>
                <Pressable onPress={closeModal} style={styles.closeBtn}>
                  <X size={20} color={colors.foreground} />
                </Pressable>
              </View>

              <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ padding: 16, gap: 12 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <StatusPill value={selectedWorkState} kind="order" />
                  <Text
                    style={[
                      TYPOGRAPHY.tabular,
                      { fontFamily: FONTS.displayBold, fontSize: 18, color: colors.price },
                    ]}
                  >
                    {formatIDR(
                      Number(
                        selectedOrder.total_amount ??
                          selectedOrder.seller_amount ??
                          selectedOrder.total ??
                          0,
                      ),
                    )}
                  </Text>
                </View>

                <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 15, color: colors.foreground }}>
                  {String(
                    selectedOrder.product_name ??
                      selectedOrder.service_name ??
                      selectedOrder.title ??
                      "Pesanan Toko",
                  )}
                </Text>

                {tab === "services" ? (
                  <>
                    {briefText ? (
                      <View
                        style={[
                          styles.briefBox,
                          { backgroundColor: colors.surface, borderColor: colors.border },
                        ]}
                      >
                        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: colors.foreground }}>
                          Brief Kebutuhan Pembeli
                        </Text>
                        <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.mutedForeground }}>
                          {briefText}
                        </Text>
                      </View>
                    ) : null}

                    {selectedWorkState === "awaiting_requirements" ? (
                      <View style={{ gap: 10 }}>
                        <Button
                          label="Setujui Brief & Mulai Kerjakan"
                          icon={<CheckCircle2 size={16} color={colors.primaryForeground} />}
                          loading={approveReqMut.isPending}
                          onPress={() => approveReqMut.mutate(selectedId)}
                        />

                        {!rejectMode ? (
                          <Button
                            label="Tolak Pesanan Jasa"
                            variant="outline"
                            icon={<XCircle size={15} color={colors.destructive} />}
                            onPress={() => setRejectMode(true)}
                          />
                        ) : (
                          <View style={{ gap: 8 }}>
                            <TextInput
                              value={rejectReason}
                              onChangeText={setRejectReason}
                              multiline
                              placeholder="Alasan penolakan minimal 10 karakter..."
                              placeholderTextColor={colors.mutedForeground}
                              style={[
                                styles.textarea,
                                {
                                  backgroundColor: colors.surface,
                                  borderColor: colors.border,
                                  color: colors.foreground,
                                },
                              ]}
                            />
                            <Button
                              label="Konfirmasi Tolak & Refund Pembeli"
                              variant="destructive"
                              disabled={rejectReason.trim().length < 10}
                              loading={rejectReqMut.isPending}
                              onPress={() =>
                                rejectReqMut.mutate({
                                  orderId: selectedId,
                                  reason: rejectReason.trim(),
                                })
                              }
                            />
                          </View>
                        )}
                      </View>
                    ) : ["in_progress", "revision_requested"].includes(selectedWorkState) ? (
                      <View style={{ gap: 10 }}>
                        <Text style={{ fontFamily: FONTS.displayBold, fontSize: 14.5, color: colors.foreground }}>
                          Kirim Hasil Pekerjaan ke Pembeli
                        </Text>
                        <TextInput
                          value={deliverySummary}
                          onChangeText={setDeliverySummary}
                          multiline
                          placeholder="Ringkasan hasil pekerjaan yang diserahkan (wajib)..."
                          placeholderTextColor={colors.mutedForeground}
                          style={[
                            styles.textarea,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.border,
                              color: colors.foreground,
                            },
                          ]}
                        />
                        <TextInput
                          value={deliveryUrl}
                          onChangeText={setDeliveryUrl}
                          autoCapitalize="none"
                          keyboardType="url"
                          placeholder="Tautan hasil pekerjaan https://... (opsional)"
                          placeholderTextColor={colors.mutedForeground}
                          style={[
                            styles.input,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.border,
                              color: colors.foreground,
                            },
                          ]}
                        />
                        <TextInput
                          value={deliveryNote}
                          onChangeText={setDeliveryNote}
                          placeholder="Catatan tambahan untuk pembeli (opsional)"
                          placeholderTextColor={colors.mutedForeground}
                          style={[
                            styles.input,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.border,
                              color: colors.foreground,
                            },
                          ]}
                        />
                        <Button
                          label="Serahkan Hasil Pekerjaan"
                          icon={<Send size={15} color={colors.primaryForeground} />}
                          loading={deliverServiceMut.isPending}
                          disabled={deliverySummary.trim().length < 5}
                          onPress={() => deliverServiceMut.mutate(selectedId)}
                        />
                      </View>
                    ) : null}
                  </>
                ) : (
                  <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.mutedForeground }}>
                    Pengiriman produk digital (berkas / kode lisensi) diproses otomatis oleh sistem
                    Ebrystore saat pembayaran lunas, dan dana Rekber dilepas setelah konfirmasi terima.
                  </Text>
                )}

                <Button
                  label="Buka Chat Toko"
                  variant="outline"
                  icon={<MessageCircle size={15} color={colors.foreground} />}
                  onPress={() => {
                    closeModal();
                    router.push("/(seller)/chat");
                  }}
                />
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  title: { fontFamily: FONTS.displayBold, fontSize: 20, letterSpacing: -0.3 },
  segRow: { flexDirection: "row", gap: 8 },
  segBtn: {
    flex: 1,
    minHeight: SPACING.tapMin,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  filterRow: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    gap: 8,
  },
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  list: { padding: SPACING.block, paddingBottom: 24 },
  modalOverlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(5,12,14,0.52)",
  },
  modalSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    overflow: "hidden",
  },
  modalHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  briefBox: {
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    padding: 12,
    gap: 4,
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 12,
    fontFamily: FONTS.body,
    fontSize: 13.5,
  },
  textarea: {
    minHeight: 84,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 12,
    fontFamily: FONTS.body,
    fontSize: 13.5,
    textAlignVertical: "top",
  },
});
