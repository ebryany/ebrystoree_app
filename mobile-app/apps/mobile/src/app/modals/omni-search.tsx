import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react-native";
import type { ProductCardDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { RADIUS, SPACING } from "../../theme/tokens";
import { ProductCard } from "../../components/ProductCard";
import { EmptyState } from "../../components/States";

export default function OmniSearchModal() {
  const { colors } = useTheme();
  const [q, setQ] = useState("");
  const clean = q.trim();

  const searchQ = useQuery({
    queryKey: ["omni-search", clean],
    queryFn: async () =>
      (
        await apiRequest<{ products: ProductCardDTO[]; services: any[]; stores: any[] }>(
          `/v1/catalog/search?q=${encodeURIComponent(clean)}`,
          { auth: false },
        )
      ).data,
    enabled: clean.length >= 2,
  });

  const products = searchQ.data?.products ?? [];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={[styles.searchBox, { backgroundColor: colors.muted, borderColor: colors.border }]}>
          <Search size={17} color={colors.mutedForeground} />
          <TextInput
            autoFocus
            value={q}
            onChangeText={setQ}
            placeholder="Cari produk digital, jasa, atau toko..."
            placeholderTextColor={colors.mutedForeground}
            style={[styles.input, { color: colors.foreground }]}
          />
        </View>
        <Pressable accessibilityLabel="Tutup pencarian" onPress={() => router.back()} style={styles.closeBtn}>
          <X size={20} color={colors.foreground} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {clean.length < 2 ? (
          <EmptyState
            title="Mulai pencarian"
            description="Ketik minimal 2 karakter untuk mencari produk, jasa, atau toko."
          />
        ) : products.length === 0 && !searchQ.isPending ? (
          <EmptyState title="Tidak ditemukan hasil yang cocok" />
        ) : (
          <View style={styles.grid}>
            {products.map((item) => (
              <View key={item.id} style={styles.col}>
                <ProductCard
                  item={item}
                  onPress={() => {
                    router.back();
                    router.push(`/product/${item.slug}`);
                  }}
                />
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  searchBox: {
    flex: 1,
    minHeight: SPACING.tapMin,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 8,
  },
  input: { flex: 1, fontSize: 16, minHeight: SPACING.tapMin },
  closeBtn: { width: SPACING.tapMin, height: SPACING.tapMin, alignItems: "center", justifyContent: "center" },
  content: { padding: SPACING.block, paddingBottom: 32 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  col: { width: "48%" },
});
