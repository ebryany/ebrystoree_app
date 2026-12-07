import React, { useState } from "react";
import { Alert, Modal, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { formatIDR, toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { StatusPill } from "../../components/StatusPill";
import { Button } from "../../components/Button";
import { CardSkeleton, EmptyState, ErrorState } from "../../components/States";

export default function SellerCatalogScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [restockProduct, setRestockProduct] = useState<{ id: string; name: string } | null>(null);
  const [codesText, setCodesText] = useState("");

  const prodsQ = useQuery({
    queryKey: ["seller-products"],
    queryFn: async () => (await apiRequest<any[]>("/v1/seller/products")).data,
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
      Alert.alert("Stok ditambahkan", "Kode stok baru berhasil disimpan tanpa mengubah status moderasi produk.");
      setRestockProduct(null);
      setCodesText("");
      void queryClient.invalidateQueries({ queryKey: ["seller-products"] });
      void queryClient.invalidateQueries({ queryKey: ["seller-overview"] });
    },
    onError: (err) => {
      Alert.alert("Gagal menambah stok", toSafeUiErrorMessage(err));
    },
  });

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>Katalog Toko</Text>
      </View>

      <FlashList
        data={prodsQ.data ?? []}
        estimatedItemSize={124}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        refreshControl={
          <RefreshControl refreshing={prodsQ.isRefetching} onRefresh={() => void prodsQ.refetch()} tintColor={colors.primary} />
        }
        renderItem={({ item }) => {
          const isReseller = item.reseller_catalog_id != null;
          const canRestockCode = item.delivery_mode === "code" && !isReseller;
          return (
            <SurfaceCard style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <StatusPill value={String(item.status ?? "draft")} kind="raw" />
                {isReseller ? (
                  <Text style={{ fontSize: 11, fontWeight: "700", color: colors.primary }}>RESELLER OTOMATIS</Text>
                ) : (
                  <Text style={[{ fontSize: 12, color: colors.mutedForeground }, TYPOGRAPHY.tabular]}>
                    Stok: {item.stock_count ?? "Tak terbatas"}
                  </Text>
                )}
              </View>
              <Text style={{ fontSize: 15, fontWeight: "700", color: colors.foreground }} numberOfLines={2}>
                {String(item.name)}
              </Text>
              <Text style={[{ fontSize: 14, fontWeight: "700", color: colors.price }, TYPOGRAPHY.tabular]}>
                {formatIDR(Number(item.discount_price ?? item.price ?? 0))}
              </Text>
              {canRestockCode ? (
                <Button
                  label="Tambah kode stok"
                  variant="outline"
                  onPress={() => setRestockProduct({ id: String(item.id), name: String(item.name) })}
                />
              ) : null}
            </SurfaceCard>
          );
        }}
        ListEmptyComponent={
          prodsQ.isPending ? (
            <CardSkeleton rows={3} />
          ) : prodsQ.isError ? (
            <ErrorState onRetry={() => void prodsQ.refetch()} />
          ) : (
            <EmptyState
              title="Katalog masih kosong"
              description="Tambahkan produk digital atau jasa pertama toko Anda."
            />
          )
        }
      />

      <Modal visible={Boolean(restockProduct)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: colors.foreground }}>
              Tambah Kode Stok
            </Text>
            <Text style={{ fontSize: 13, color: colors.mutedForeground }}>
              {restockProduct?.name} (1 kode per baris)
            </Text>
            <TextInput
              multiline
              numberOfLines={5}
              value={codesText}
              onChangeText={setCodesText}
              placeholder="KODE-001&#10;KODE-002"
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
                label="Simpan stok"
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
  header: { paddingHorizontal: SPACING.block, paddingVertical: 14, borderBottomWidth: 1 },
  title: { fontSize: 20, fontWeight: "800" },
  list: { padding: SPACING.block, paddingBottom: 24 },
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
    minHeight: 110,
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 12,
    fontSize: 14,
    textAlignVertical: "top",
    fontFamily: "monospace",
  },
});
