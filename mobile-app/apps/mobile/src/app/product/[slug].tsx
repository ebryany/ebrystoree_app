import React, { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { ArrowLeft, MessageSquare, ShieldCheck, Star } from "lucide-react-native";
import { formatIDR, priceDetails, toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { Button } from "../../components/Button";
import { SurfaceCard } from "../../components/SurfaceCard";
import { CardSkeleton, ErrorState } from "../../components/States";

export default function ProductDetailScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { colors } = useTheme();
  const [qty, setQty] = useState(1);

  const detailQ = useQuery({
    queryKey: ["product-detail", slug],
    queryFn: async () =>
      (await apiRequest<any>(`/v1/catalog/products/${encodeURIComponent(slug ?? "")}`, { auth: false })).data,
    enabled: Boolean(slug),
  });

  const checkoutMut = useMutation({
    mutationFn: async () => {
      const p = detailQ.data;
      if (!p) throw new Error("Produk belum termuat.");
      const idempotencyKey = `mob-ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      return (
        await apiRequest<{ order_id: string }>("/v1/orders/checkout", {
          method: "POST",
          body: { productId: p.id, quantity: qty, idempotencyKey },
        })
      ).data;
    },
    onSuccess: (res) => {
      router.push(`/order/${res.order_id}`);
    },
    onError: (err) => {
      Alert.alert("Checkout gagal", toSafeUiErrorMessage(err));
    },
  });

  const startChatMut = useMutation({
    mutationFn: async () => {
      const p = detailQ.data;
      if (!p?.storeId) throw new Error("Toko tidak tersedia untuk chat.");
      return (
        await apiRequest<{ inquiryId: string }>("/v1/chats/start", {
          method: "POST",
          body: {
            storeId: p.storeId,
            productId: p.id,
            subject: p.name,
            initialMessage: `Halo kak, saya ingin bertanya tentang ${p.name}.`,
          },
        })
      ).data;
    },
    onSuccess: (res) => {
      router.push(`/chat/${res.inquiryId}?mode=customer`);
    },
    onError: (err) => {
      Alert.alert("Gagal membuka chat", toSafeUiErrorMessage(err));
    },
  });

  const p = detailQ.data;
  const pricing = p ? priceDetails(p.price, p.discountPrice) : null;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Kembali" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.foreground }]} numberOfLines={1}>
          Detail Produk
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {detailQ.isPending ? (
          <CardSkeleton rows={3} />
        ) : detailQ.isError || !p || !pricing ? (
          <ErrorState onRetry={() => void detailQ.refetch()} />
        ) : (
          <>
            {p.thumbnailUrl ? (
              <Image
                source={{ uri: p.thumbnailUrl }}
                style={styles.heroImg}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : null}

            <SurfaceCard style={{ gap: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: colors.primary }}>
                {p.storeName}
              </Text>
              <Text style={{ fontSize: 19, fontWeight: "800", color: colors.foreground }}>
                {p.name}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                <Text style={[{ fontSize: 22, fontWeight: "800", color: colors.price }, TYPOGRAPHY.tabular]}>
                  {formatIDR(pricing.effectivePrice)}
                </Text>
                {pricing.hasDiscount ? (
                  <Text style={[{ fontSize: 13, color: colors.mutedForeground, textDecorationLine: "line-through" }, TYPOGRAPHY.tabular]}>
                    {formatIDR(pricing.originalPrice)}
                  </Text>
                ) : null}
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Star size={14} color={colors.warning} fill={colors.warning} />
                <Text style={[{ fontSize: 12.5, color: colors.mutedForeground }, TYPOGRAPHY.tabular]}>
                  {p.ratingAvg > 0 ? p.ratingAvg.toFixed(1) : "Belum ada ulasan"} · {p.soldCount} terjual
                </Text>
              </View>
            </SurfaceCard>

            <SurfaceCard style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <ShieldCheck size={17} color={colors.success} />
                <Text style={{ fontSize: 13, fontWeight: "700", color: colors.foreground }}>
                  Dilindungi Rekber Ebrystore
                </Text>
              </View>
              <Text style={{ fontSize: 13.5, lineHeight: 20, color: colors.mutedForeground }}>
                {p.description || "Produk digital resmi siap diproses setelah pembayaran terverifikasi."}
              </Text>
            </SurfaceCard>

            {p.maxQty > 1 ? (
              <SurfaceCard style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ fontSize: 14, fontWeight: "600", color: colors.foreground }}>Jumlah</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <Button label="-" variant="outline" onPress={() => setQty((q) => Math.max(1, q - 1))} />
                  <Text style={[{ fontSize: 16, fontWeight: "700", color: colors.foreground }, TYPOGRAPHY.tabular]}>
                    {qty}
                  </Text>
                  <Button label="+" variant="outline" onPress={() => setQty((q) => Math.min(p.maxQty, q + 1))} />
                </View>
              </SurfaceCard>
            ) : null}
          </>
        )}
      </ScrollView>

      {p ? (
        <View style={[styles.footer, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          <Button
            label="Chat"
            variant="outline"
            icon={<MessageSquare size={16} color={colors.foreground} />}
            loading={startChatMut.isPending}
            onPress={() => startChatMut.mutate()}
          />
          <Button
            label="Beli cepat"
            style={{ flex: 1 }}
            loading={checkoutMut.isPending}
            onPress={() => checkoutMut.mutate()}
          />
        </View>
      ) : null}
    </SafeAreaView>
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
  headerTitle: { flex: 1, fontSize: 17, fontWeight: "700" },
  content: { padding: SPACING.block, gap: 14, paddingBottom: 32 },
  heroImg: { width: "100%", aspectRatio: 16 / 10, borderRadius: RADIUS.modal },
  footer: {
    flexDirection: "row",
    gap: 10,
    padding: SPACING.block,
    borderTopWidth: 1,
  },
});
