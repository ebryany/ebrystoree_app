import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  BadgeCheck,
  Briefcase,
  ChevronRight,
  ClipboardList,
  Hash,
  Package,
  Search,
  Smartphone,
  Store,
  Tag,
  X,
} from "lucide-react-native";
import type { ProductCardDTO, ServiceCardDTO, TerasPostDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING } from "../../theme/tokens";
import { ProductCard } from "../../components/ProductCard";
import { ServiceCard } from "../../components/ServiceCard";
import { EmptyState, ErrorState, InlineLoader } from "../../components/States";

interface StoreSearchHit {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
}

const DISCOVERY_LINKS = [
  {
    title: "TerasPPOB",
    sub: "Pulsa, paket data, token PLN, e-wallet & top-up game",
    icon: Smartphone,
    href: "/terasppob",
  },
  {
    title: "Produk Digital",
    sub: "Akun, kode lisensi, & file siap unduh otomatis",
    icon: Package,
    href: "/catalog?tab=products",
  },
  {
    title: "Jasa Seller Ber-Escrow",
    sub: "Desain, website, & bantuan tugas dilindungi rekber",
    icon: Briefcase,
    href: "/catalog?tab=services",
  },
  {
    title: "Sedang Diskon",
    sub: "Penawaran produk digital dengan potongan harga",
    icon: Tag,
    href: "/catalog?tab=products&discount=1",
  },
  {
    title: "Produk Official",
    sub: "Katalog resmi dikelola langsung oleh Ebrystore",
    icon: BadgeCheck,
    href: "/catalog?tab=products&official=1",
  },
  {
    title: "Ajukan PO Custom",
    sub: "Minta produk atau layanan sesuai kebutuhan khusus",
    icon: ClipboardList,
    href: "/po",
  },
] as const;

/**
 * Full Redesign Omni-Search bergaya Meta Threads:
 * - Header pill pencarian + tombol "Batal"
 * - Pintasan penjelajahan cepat edge-to-edge saat kueri kosong
 * - Hasil dikelompokkan bersih: Toko, Produk Digital, Jasa Seller, Utas Teras.
 */
export default function OmniSearchModal() {
  const { colors } = useTheme();
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");

  useEffect(() => {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setDebouncedQ("");
      return;
    }
    const timer = setTimeout(() => setDebouncedQ(trimmed), 300);
    return () => clearTimeout(timer);
  }, [q]);

  const clean = debouncedQ;

  const searchQ = useQuery({
    queryKey: ["omni-search", clean],
    queryFn: async () =>
      (
        await apiRequest<{
          products: ProductCardDTO[];
          services: ServiceCardDTO[];
          stores: StoreSearchHit[];
        }>(`/v1/catalog/search?q=${encodeURIComponent(clean)}`, { auth: false })
      ).data,
    enabled: clean.length >= 2,
    staleTime: 30_000,
  });

  const threadsQ = useQuery({
    queryKey: ["omni-search-teras", clean],
    queryFn: async () =>
      (
        await apiRequest<TerasPostDTO[]>(
          `/v1/teras/feed?q=${encodeURIComponent(clean)}&limit=8`,
          { auth: false },
        )
      ).data,
    enabled: clean.length >= 2,
    staleTime: 30_000,
  });

  const threads = threadsQ.data ?? [];
  const products = searchQ.data?.products ?? [];
  const services = searchQ.data?.services ?? [];
  const stores = searchQ.data?.stores ?? [];
  const totalHits = products.length + services.length + stores.length;
  const everythingSettled = !searchQ.isPending && !threadsQ.isPending;
  const nothingFound =
    everythingSettled &&
    !searchQ.isError &&
    !threadsQ.isError &&
    totalHits + threads.length === 0;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View style={[styles.searchBox, { backgroundColor: colors.surface }]}>
          <Search size={16} color={colors.mutedForeground} />
          <TextInput
            autoFocus
            value={q}
            onChangeText={setQ}
            placeholder="Cari produk, jasa, toko, atau utas..."
            placeholderTextColor={colors.mutedForeground}
            style={[styles.input, { color: colors.foreground }]}
          />
          {q ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Hapus kata kunci"
              hitSlop={12}
              onPress={() => setQ("")}
              style={{ padding: 4 }}
            >
              <X size={15} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          accessibilityLabel="Batal pencarian"
          onPress={() => router.back()}
          style={styles.cancelBtn}
        >
          <Text style={[styles.cancelText, { color: colors.foreground }]}>Batal</Text>
        </Pressable>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={clean.length < 2 ? styles.discoverContent : styles.resultsContent}
        keyboardShouldPersistTaps="handled"
      >
        {clean.length < 2 ? (
          <View>
            <View style={[styles.discoverHead, { borderBottomColor: colors.border }]}>
              <Text style={[styles.discoverLabel, { color: colors.mutedForeground }]}>
                Jelajahi cepat
              </Text>
            </View>
            {DISCOVERY_LINKS.map((item) => {
              const Icon = item.icon;
              return (
                <Pressable
                  key={item.title}
                  onPress={() => {
                    router.back();
                    router.push(item.href as never);
                  }}
                  style={[styles.discoverRow, { borderBottomColor: colors.border }]}
                >
                  <View
                    style={[
                      styles.discoverIcon,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Icon size={17} color={colors.foreground} strokeWidth={1.9} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.discoverTitle, { color: colors.foreground }]}>
                      {item.title}
                    </Text>
                    <Text style={[styles.discoverSub, { color: colors.mutedForeground }]}>
                      {item.sub}
                    </Text>
                  </View>
                  <ChevronRight size={17} color={colors.mutedForeground} />
                </Pressable>
              );
            })}

            <Pressable
              onPress={() => {
                router.back();
                router.push("/(buyer)/teras");
              }}
              style={[styles.discoverRow, { borderBottomColor: colors.border }]}
            >
              <View
                style={[
                  styles.discoverIcon,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Hash size={17} color={colors.foreground} strokeWidth={1.9} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.discoverTitle, { color: colors.foreground }]}>
                  Diskusi & #dicari di Teras
                </Text>
                <Text style={[styles.discoverSub, { color: colors.mutedForeground }]}>
                  Lihat utas terbaru dari kreator & seller aktif
                </Text>
              </View>
              <ChevronRight size={17} color={colors.mutedForeground} />
            </Pressable>
          </View>
        ) : nothingFound ? (
          <EmptyState
            title={`Tidak ada hasil untuk "${clean}"`}
            description="Coba kata kunci lain atau ajukan kebutuhan lewat PO Custom."
            actionLabel="Ajukan PO Custom"
            onAction={() => {
              router.back();
              router.push("/po");
            }}
          />
        ) : (
          <View style={{ gap: 20 }}>
            {searchQ.isPending ? <InlineLoader label="Mencari katalog..." /> : null}
            {searchQ.isError ? (
              <ErrorState
                title="Katalog belum bisa dimuat"
                description="Periksa koneksi Anda lalu coba lagi."
                onRetry={() => void searchQ.refetch()}
              />
            ) : null}
            {stores.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>
                  Toko ({stores.length})
                </Text>
                {stores.map((st) => (
                  <Pressable
                    key={st.id}
                    onPress={() => {
                      router.back();
                      router.push(`/store/${st.slug}`);
                    }}
                    style={[styles.storeRow, { borderBottomColor: colors.border }]}
                  >
                    <View
                      style={[
                        styles.storeLogo,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      {st.logoUrl ? (
                        <Image
                          source={{ uri: st.logoUrl }}
                          style={{ width: "100%", height: "100%" }}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                        />
                      ) : (
                        <Store size={17} color={colors.foreground} />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.storeName, { color: colors.foreground }]}>{st.name}</Text>
                      <Text style={[styles.storeSlug, { color: colors.mutedForeground }]}>
                        /toko/{st.slug}
                      </Text>
                    </View>
                    <ChevronRight size={17} color={colors.mutedForeground} />
                  </Pressable>
                ))}
              </View>
            ) : null}

            {products.length > 0 ? (
              <View style={{ gap: 10 }}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>
                  Produk Digital ({products.length})
                </Text>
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
              </View>
            ) : null}

            {services.length > 0 ? (
              <View style={{ gap: 10 }}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>
                  Jasa Seller ({services.length})
                </Text>
                <View style={{ gap: 10 }}>
                  {services.map((svc) => (
                    <ServiceCard
                      key={svc.id}
                      item={svc}
                      onPress={() => {
                        router.back();
                        router.push(`/service/${svc.id}`);
                      }}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            <View style={{ gap: 6 }}>
              <Text style={[styles.secTitle, { color: colors.foreground }]}>
                {threads.length > 0 ? `Utas Teras (${threads.length})` : "Utas Teras"}
              </Text>
              {threadsQ.isPending ? (
                <InlineLoader label="Mencari utas..." />
              ) : threadsQ.isError ? (
                <ErrorState
                  title="Utas belum bisa dimuat"
                  description="Periksa koneksi Anda lalu coba lagi."
                  onRetry={() => void threadsQ.refetch()}
                />
              ) : threads.length === 0 ? (
                <Text style={[styles.threadEmpty, { color: colors.mutedForeground }]}>
                  {`Belum ada utas yang cocok dengan "${clean}".`}
                </Text>
              ) : (
                threads.map((post) => (
                  <Pressable
                    key={post.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Buka utas ${post.authorHandle ? `@${post.authorHandle}` : post.authorName}`}
                    onPress={() => {
                      router.back();
                      router.push(`/thread/${post.id}`);
                    }}
                    style={({ pressed }) => [
                      styles.threadRow,
                      { borderBottomColor: colors.border },
                      pressed && { backgroundColor: colors.surfaceSelected },
                    ]}
                  >
                    <View
                      style={[
                        styles.threadAvatar,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      {post.authorAvatarUrl ? (
                        <Image
                          source={{ uri: post.authorAvatarUrl }}
                          style={{ width: "100%", height: "100%" }}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                        />
                      ) : (
                        <Text style={[styles.threadInitial, { color: colors.foreground }]}>
                          {(post.authorName?.[0] ?? "E").toUpperCase()}
                        </Text>
                      )}
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text
                        style={[styles.threadHandle, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        {post.authorHandle ? `@${post.authorHandle}` : post.authorName}
                      </Text>
                      <Text
                        style={[styles.threadBody, { color: colors.mutedForeground }]}
                        numberOfLines={2}
                      >
                        {post.body}
                      </Text>
                    </View>
                    <ChevronRight size={17} color={colors.mutedForeground} />
                  </Pressable>
                ))
              )}
            </View>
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
    gap: 10,
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchBox: {
    flex: 1,
    height: 40,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 13,
    gap: 8,
  },
  input: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14.5,
  },
  cancelBtn: {
    height: 44,
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  cancelText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 14.5,
  },
  discoverContent: {
    paddingBottom: 28,
  },
  discoverHead: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  discoverLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  discoverRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: SPACING.block,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  discoverIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  discoverTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  discoverSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  resultsContent: {
    padding: SPACING.block,
    paddingBottom: 32,
  },
  secTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 15,
  },
  storeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  storeLogo: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  threadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  threadAvatar: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  threadInitial: { fontFamily: FONTS.displayBold, fontSize: 15 },
  threadHandle: { fontFamily: FONTS.bodySemi, fontSize: 14 },
  threadBody: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 18 },
  threadEmpty: { fontFamily: FONTS.body, fontSize: 13, paddingVertical: 8 },
  storeName: { fontFamily: FONTS.bodySemi, fontSize: 14 },
  storeSlug: { fontFamily: FONTS.mono, fontSize: 11.5 },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  col: {
    width: "48.4%",
  },
});
