import React, { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import {
  Briefcase,
  ExternalLink,
  KeyRound,
  Package,
  Pencil,
  Plus,
  Search,
  Send,
  Settings2,
  Trash2,
  X,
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
import { confirmDialog, showToast } from "../../components/FeedbackHost";

/**
 * Katalog Toko Seller (`src/routes/_authenticated/seller.produk.index.tsx` + `seller.jasa.tsx` di Web):
 * Mendukung CRUD penuh Produk Digital & Jasa Seller, Edit Profil Toko,
 * pengajuan moderasi, arsip, serta pengisian kode stok (`seller_ingest_stock_codes`).
 */
export default function SellerCatalogScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"products" | "services">("products");
  const [search, setSearch] = useState("");
  const [restockProduct, setRestockProduct] = useState<{ id: string; name: string } | null>(null);
  const [codesText, setCodesText] = useState("");

  const prodsQ = useQuery({
    queryKey: ["seller-products"],
    queryFn: async () => (await apiRequest<any[]>("/v1/seller/products")).data,
  });

  const servicesQ = useQuery({
    queryKey: ["seller-services"],
    queryFn: async () => (await apiRequest<any[]>("/v1/seller/services")).data,
    enabled: tab === "services",
  });

  const restockMut = useMutation({
    mutationFn: async () => {
      if (!restockProduct) return;
      const codes = codesText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (codes.length === 0) throw new Error("Masukkan minimal 1 baris kode stok.");
      return apiRequest(`/v1/seller/products/${restockProduct.id}/stock-codes`, {
        method: "POST",
        body: { codes },
      });
    },
    onSuccess: () => {
      showToast({
        title: "Stok berhasil ditambahkan",
        message: "Kode stok baru disimpan tanpa mengubah status moderasi produk.",
        kind: "success",
      });
      setRestockProduct(null);
      setCodesText("");
      void queryClient.invalidateQueries({ queryKey: ["seller-products"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
    },
    onError: (err) => {
      showToast({
        title: "Gagal menambah stok",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const submitProductMut = useMutation({
    mutationFn: (productId: string) =>
      apiRequest(`/v1/seller/products/${productId}/submit`, { method: "POST" }),
    onSuccess: () => {
      showToast({
        title: "Diajukan ke moderasi",
        message: "Produk Anda masuk antrean peninjauan untuk tayang publik.",
        kind: "success",
      });
      void queryClient.invalidateQueries({ queryKey: ["seller-products"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
    },
    onError: (err) => {
      showToast({
        title: "Pengajuan belum berhasil",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const archiveProductMut = useMutation({
    mutationFn: (productId: string) =>
      apiRequest(`/v1/seller/products/${productId}`, { method: "DELETE" }),
    onSuccess: () => {
      showToast({
        title: "Produk diarsipkan",
        message: "Produk telah dinonaktifkan dari etalase toko.",
        kind: "success",
      });
      void queryClient.invalidateQueries({ queryKey: ["seller-products"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
    },
    onError: (err) => {
      showToast({
        title: "Gagal mengarsipkan produk",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const serviceTransitionMut = useMutation({
    mutationFn: (payload: { id: string; expectedVersion: number; action: "submit" | "archive" }) =>
      apiRequest(`/v1/seller/services/${payload.id}/transition`, {
        method: "POST",
        body: {
          expectedVersion: payload.expectedVersion,
          action: payload.action,
        },
      }),
    onSuccess: (_res, vars) => {
      showToast({
        title: vars.action === "submit" ? "Jasa diajukan ke moderasi" : "Jasa diarsipkan",
        message:
          vars.action === "submit"
            ? "Tim moderasi akan meninjau kontrak layanan jasa Anda."
            : "Layanan jasa telah dinonaktifkan dari etalase.",
        kind: "success",
      });
      void queryClient.invalidateQueries({ queryKey: ["seller-services"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
    },
    onError: (err) => {
      showToast({
        title: "Aksi jasa gagal",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tab === "products" ? (prodsQ.data ?? []) : (servicesQ.data ?? []);
    if (!q) return list;
    return list.filter((it: any) => String(it.name ?? "").toLowerCase().includes(q));
  }, [tab, prodsQ.data, servicesQ.data, search]);

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.background }]}>
      <SiteHeader variant="seller" />
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.foreground }]}>Katalog Toko</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Pressable
              onPress={() => router.push("/modals/seller-store-form")}
              style={[
                styles.secondaryHeadBtn,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Settings2 size={14} color={colors.foreground} />
              <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.foreground }}>
                Edit Toko
              </Text>
            </Pressable>

            <Pressable
              onPress={() =>
                router.push(
                  tab === "products"
                    ? "/modals/seller-product-form"
                    : "/modals/seller-service-form",
                )
              }
              style={[styles.primaryHeadBtn, { backgroundColor: colors.primary }]}
            >
              <Plus size={15} color={colors.primaryForeground} strokeWidth={2.4} />
              <Text
                style={{
                  fontFamily: FONTS.bodySemi,
                  fontSize: 12.5,
                  color: colors.primaryForeground,
                }}
              >
                {tab === "products" ? "Produk Baru" : "Jasa Baru"}
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.segRow}>
          {(
            [
              { key: "products", label: "Produk Digital" },
              { key: "services", label: "Jasa Seller" },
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

        <View style={[styles.searchBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Search size={16} color={colors.mutedForeground} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={tab === "products" ? "Filter produk toko..." : "Filter jasa toko..."}
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
          />
          {search ? (
            <Pressable onPress={() => setSearch("")}>
              <X size={16} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <FlashList
        data={filteredItems}
        estimatedItemSize={164}
        keyExtractor={(item: any) => String(item.id)}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        refreshControl={
          <RefreshControl
            refreshing={prodsQ.isRefetching || servicesQ.isRefetching}
            onRefresh={() => {
              if (tab === "products") void prodsQ.refetch();
              else void servicesQ.refetch();
            }}
            tintColor={colors.primary}
          />
        }
        renderItem={({ item }: { item: any }) => {
          if (tab === "services") {
            const svcStatus = String(item.status ?? "draft");
            const svcVersion = Number(item.version ?? 1);
            return (
              <SurfaceCard style={{ gap: 10 }}>
                <View style={styles.itemRow}>
                  <View
                    style={[
                      styles.thumbBox,
                      { backgroundColor: colors.surfaceSelected, borderColor: colors.border },
                    ]}
                  >
                    {item.thumbnailUrl ? (
                      <Image
                        source={{ uri: item.thumbnailUrl }}
                        style={{ width: "100%", height: "100%" }}
                        contentFit="cover"
                      />
                    ) : (
                      <Briefcase size={20} color={colors.primary} />
                    )}
                  </View>

                  <View style={{ flex: 1, gap: 4 }}>
                    <StatusPill value={svcStatus} kind="raw" />
                    <Text
                      style={{ fontFamily: FONTS.bodySemi, fontSize: 14.5, color: colors.foreground }}
                      numberOfLines={2}
                    >
                      {String(item.name)}
                    </Text>
                    <Text
                      style={[
                        { fontFamily: FONTS.displayBold, fontSize: 15, color: colors.price },
                        TYPOGRAPHY.tabular,
                      ]}
                    >
                      {formatIDR(Number(item.price ?? 0))}
                    </Text>
                    {item.moderationNote ? (
                      <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: colors.destructive }}>
                        Catatan moderasi: {String(item.moderationNote)}
                      </Text>
                    ) : null}
                  </View>

                  {svcStatus === "approved" ? (
                    <Pressable
                      accessibilityLabel="Lihat halaman jasa"
                      onPress={() => router.push(`/service/${item.id}`)}
                      style={styles.previewBtn}
                    >
                      <ExternalLink size={16} color={colors.primary} />
                    </Pressable>
                  ) : null}
                </View>

                <View style={styles.cardActionRow}>
                  <Pressable
                    onPress={() => router.push(`/modals/seller-service-form?id=${item.id}`)}
                    style={[
                      styles.cardActionBtn,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Pencil size={14} color={colors.foreground} />
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.foreground }}>
                      Edit Jasa
                    </Text>
                  </Pressable>

                  {svcStatus === "draft" || svcStatus === "rejected" ? (
                    <Pressable
                      onPress={() =>
                        serviceTransitionMut.mutate({
                          id: String(item.id),
                          expectedVersion: svcVersion,
                          action: "submit",
                        })
                      }
                      style={[
                        styles.cardActionBtn,
                        { backgroundColor: colors.surfaceSelected, borderColor: colors.primary },
                      ]}
                    >
                      <Send size={13} color={colors.primary} />
                      <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.primary }}>
                        Ajukan
                      </Text>
                    </Pressable>
                  ) : null}

                  {svcStatus !== "archived" ? (
                    <Pressable
                      onPress={() =>
                        confirmDialog({
                          title: "Arsipkan jasa ini?",
                          message: `${item.name} akan ditarik dari katalog publik.`,
                          confirmLabel: "Arsipkan",
                          destructive: true,
                          onConfirm: () =>
                            serviceTransitionMut.mutate({
                              id: String(item.id),
                              expectedVersion: svcVersion,
                              action: "archive",
                            }),
                        })
                      }
                      style={[
                        styles.iconActionBtn,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Trash2 size={14} color={colors.destructive} />
                    </Pressable>
                  ) : null}
                </View>
              </SurfaceCard>
            );
          }

          const isReseller = item.reseller_catalog_id != null;
          const canRestockCode = item.delivery_mode === "code" && !isReseller;
          const prodStatus = String(item.status ?? "draft");
          return (
            <SurfaceCard style={{ gap: 10 }}>
              <View style={styles.itemRow}>
                <View
                  style={[
                    styles.thumbBox,
                    { backgroundColor: colors.surfaceSelected, borderColor: colors.border },
                  ]}
                >
                  {item.thumbnail_url ? (
                    <Image
                      source={{ uri: item.thumbnail_url }}
                      style={{ width: "100%", height: "100%" }}
                      contentFit="cover"
                    />
                  ) : (
                    <Package size={20} color={colors.primary} />
                  )}
                </View>

                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <StatusPill value={prodStatus} kind="raw" />
                    {isReseller ? (
                      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 10.5, color: colors.primary }}>
                        RESELLER OTOMATIS
                      </Text>
                    ) : (
                      <Text
                        style={[
                          { fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground },
                          TYPOGRAPHY.tabular,
                        ]}
                      >
                        Stok: {item.stock_count ?? "File bersama"}
                      </Text>
                    )}
                  </View>

                  <Text
                    style={{ fontFamily: FONTS.bodySemi, fontSize: 14.5, color: colors.foreground }}
                    numberOfLines={2}
                  >
                    {String(item.name)}
                  </Text>

                  <Text
                    style={[
                      { fontFamily: FONTS.displayBold, fontSize: 15, color: colors.price },
                      TYPOGRAPHY.tabular,
                    ]}
                  >
                    {formatIDR(Number(item.discount_price ?? item.price ?? 0))}
                  </Text>
                </View>

                {prodStatus === "published" && item.slug ? (
                  <Pressable
                    accessibilityLabel="Lihat halaman produk"
                    onPress={() => router.push(`/product/${item.slug}`)}
                    style={styles.previewBtn}
                  >
                    <ExternalLink size={16} color={colors.primary} />
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.cardActionRow}>
                <Pressable
                  onPress={() => router.push(`/modals/seller-product-form?id=${item.id}`)}
                  style={[
                    styles.cardActionBtn,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Pencil size={14} color={colors.foreground} />
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.foreground }}>
                    Edit
                  </Text>
                </Pressable>

                {canRestockCode ? (
                  <Pressable
                    onPress={() => setRestockProduct({ id: String(item.id), name: String(item.name) })}
                    style={[
                      styles.cardActionBtn,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <KeyRound size={14} color={colors.primary} />
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.foreground }}>
                      + Stok
                    </Text>
                  </Pressable>
                ) : null}

                {prodStatus === "draft" ? (
                  <Pressable
                    onPress={() => submitProductMut.mutate(String(item.id))}
                    style={[
                      styles.cardActionBtn,
                      { backgroundColor: colors.surfaceSelected, borderColor: colors.primary },
                    ]}
                  >
                    <Send size={13} color={colors.primary} />
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.primary }}>
                      Ajukan
                    </Text>
                  </Pressable>
                ) : null}

                <Pressable
                  onPress={() =>
                    confirmDialog({
                      title: "Arsipkan produk ini?",
                      message: `${item.name} akan ditarik dari katalog publik.`,
                      confirmLabel: "Arsipkan",
                      destructive: true,
                      onConfirm: () => archiveProductMut.mutate(String(item.id)),
                    })
                  }
                  style={[
                    styles.iconActionBtn,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Trash2 size={14} color={colors.destructive} />
                </Pressable>
              </View>
            </SurfaceCard>
          );
        }}
        ListEmptyComponent={
          (tab === "products" ? prodsQ.isPending : servicesQ.isPending) ? (
            <OrderCardSkeleton count={4} />
          ) : (tab === "products" ? prodsQ.isError : servicesQ.isError) ? (
            <ErrorState
              onRetry={() => {
                if (tab === "products") void prodsQ.refetch();
                else void servicesQ.refetch();
              }}
            />
          ) : (
            <EmptyState
              title={tab === "products" ? "Belum ada produk digital" : "Belum ada layanan jasa"}
              description="Tambahkan produk digital atau layanan jasa pertama Anda untuk mulai menerima pesanan."
              actionLabel={tab === "products" ? "+ Tambah Produk Baru" : "+ Tambah Jasa Baru"}
              onAction={() =>
                router.push(
                  tab === "products"
                    ? "/modals/seller-product-form"
                    : "/modals/seller-service-form",
                )
              }
            />
          )
        }
      />

      <Modal visible={Boolean(restockProduct)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={{ fontFamily: FONTS.displayBold, fontSize: 17, color: colors.foreground }}>
              Tambah Kode Stok
            </Text>
            <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.mutedForeground }}>
              {restockProduct?.name} (masukkan 1 kode lisensi/akun per baris)
            </Text>
            <TextInput
              multiline
              numberOfLines={5}
              value={codesText}
              onChangeText={setCodesText}
              placeholder={"KODE-LISENSI-001\nKODE-LISENSI-002"}
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.textarea,
                { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground },
              ]}
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Button
                label="Batal"
                variant="outline"
                style={{ flex: 1 }}
                onPress={() => setRestockProduct(null)}
              />
              <Button
                label="Simpan Stok"
                style={{ flex: 1 }}
                loading={restockMut.isPending}
                onPress={() => restockMut.mutate()}
              />
            </View>
          </View>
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
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: { fontFamily: FONTS.displayBold, fontSize: 20, letterSpacing: -0.3 },
  primaryHeadBtn: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
  },
  secondaryHeadBtn: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  segRow: { flexDirection: "row", gap: 8 },
  segBtn: {
    flex: 1,
    minHeight: SPACING.tapMin,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 42,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13.5,
  },
  list: { padding: SPACING.block, paddingBottom: 24 },
  itemRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  thumbBox: {
    width: 58,
    height: 58,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  previewBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  cardActionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cardActionBtn: {
    flex: 1,
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 10,
  },
  iconActionBtn: {
    width: 38,
    height: 38,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.48)",
    justifyContent: "flex-end",
    padding: SPACING.block,
  },
  modalCard: {
    borderRadius: RADIUS.modal,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  textarea: {
    minHeight: 118,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 12,
    fontSize: 13.5,
    textAlignVertical: "top",
    fontFamily: FONTS.mono,
  },
});
