import React, { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  ArrowLeft,
  BadgeCheck,
  Calendar,
  Download,
  FileText,
  Heart,
  KeyRound,
  MessageCircle,
  Send,
  Server,
  Share2,
  ShieldCheck,
  ShoppingCart,
  Star,
  Store,
  Ticket,
  UserCheck,
  Wallet,
} from "lucide-react-native";
import {
  formatIDR,
  priceDetails,
  toSafeUiErrorMessage,
  type ProductCardDTO,
  type ProductVariantDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { hapticLight, hapticTick } from "../../services/haptics";
import { useTheme } from "../../theme/ThemeProvider";
import { iosGlassStyle } from "../../theme/glass";
import { useSessionStore } from "../../store/sessionStore";
import { useCartStore } from "../../store/cartStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { openQuickCheckout } from "../../components/QuickCheckoutSheet";
import { ErrorState, ProductDetailSkeleton } from "../../components/States";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  flashCheckPill,
  startActionPill,
} from "../../components/FeedbackHost";

function formatFullDateId(daysFromNow: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(d);
  } catch {
    return `${daysFromNow} hari`;
  }
}

function formatMonthYearId(iso?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      month: "long",
      year: "numeric",
    }).format(d);
  } catch {
    return iso.slice(0, 7);
  }
}

/**
 * Porting 1:1 Halaman Detail Produk (`src/routes/produk.$slug.tsx`):
 * - `SiteHeader` + Breadcrumb + Galeri persegi berbingkai + Strip 3 jaminan (`QRIS & Saldo`, `Rilis otomatis`, `Tercatat di akun`)
 * - Judul + Rating/Terjual + tombol `Disukai (X)`
 * - Blok harga unboxed + `Pengiriman` & `Jaminan` + `JIKA BELI HARI INI` (`AccessPreview`)
 * - Blok penjual unboxed (`Dijual oleh` + 3 tombol `Chat | Kunjungi | Ulasan` + grid metrik 2x3)
 * - Navigasi `Spesifikasi | Deskripsi | Ulasan`, tabel `Spesifikasi produk`, `Deskripsi produk`, `Ulasan pembeli`, `Produk lain dari toko`, `SiteFooter`
 * - Sticky Bottom Bar: `[Harga coret + Harga terracotta] | [Keranjang 44px] | [Beli sekarang]`.
 */
export default function ProductDetailScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { colors, isDark } = useTheme();
  const queryClient = useQueryClient();
  const scrollRef = useRef<ScrollView>(null);

  const userId = useSessionStore((s) => s.userId);
  const addItem = useCartStore((s) => s.addItem);
  const cartItems = useCartStore((s) => s.items);
  const cartCount = useMemo(
    () => cartItems.reduce((sum, it) => sum + it.quantity, 0),
    [cartItems],
  );
  const bandBg = isDark ? "#000000" : "#F3F4F6";
  const floatingGlass = useMemo(() => iosGlassStyle(isDark, "floatingDark"), [isDark]);
  const barGlass = useMemo(() => iosGlassStyle(isDark, "surface"), [isDark]);

  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"specs" | "desc" | "reviews">("specs");
  const [sectionOffsets, setSectionOffsets] = useState<Record<string, number>>({});

  const detailQ = useQuery({
    queryKey: ["product-detail", slug, userId],
    queryFn: async () =>
      (
        await apiRequest<any>(
          `/v1/catalog/products/${encodeURIComponent(slug ?? "")}`,
        )
      ).data,
    enabled: Boolean(slug),
  });

  const p = detailQ.data;
  const variants: ProductVariantDTO[] = useMemo(
    () => (Array.isArray(p?.variants) ? p.variants : []),
    [p?.variants],
  );

  useEffect(() => {
    if (variants.length > 0 && !selectedVariantId) {
      setSelectedVariantId(variants[0]!.id);
    }
  }, [variants, selectedVariantId]);

  const activeVariant = useMemo(
    () => variants.find((v) => v.id === selectedVariantId) ?? null,
    [variants, selectedVariantId],
  );

  const likeMut = useMutation({
    mutationFn: async () => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      if (!p?.id) return null;
      const res = await apiRequest<{ liked: boolean; likes: number }>(
        `/v1/catalog/products/${p.id}/like`,
        { method: "POST" },
      );
      return res.data;
    },
    onMutate: async () => {
      if (!userId || !p?.id) return undefined;
      const key = ["product-detail", slug, userId];
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData<any>(key);
      if (prev) {
        const nextLiked = !Boolean(prev.likedByMe);
        queryClient.setQueryData(key, {
          ...prev,
          likedByMe: nextLiked,
          likesCount: Math.max(0, Number(prev.likesCount ?? 0) + (nextLiked ? 1 : -1)),
        });
      }
      return { prev, key };
    },
    onSuccess: (res, _vars, ctx) => {
      if (!res) return;
      queryClient.setQueryData(ctx?.key ?? ["product-detail", slug, userId], (prev: any) =>
        prev ? { ...prev, likedByMe: res.liked, likesCount: res.likes } : prev,
      );
      flashCheckPill(res.liked ? "Disukai" : "Batal menyukai");
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev && ctx?.key) {
        queryClient.setQueryData(ctx.key, ctx.prev);
      }
      appAlert("Gagal", toSafeUiErrorMessage(err));
    },
  });

  const startChatMut = useMutation({
    mutationFn: async () => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      if (!p?.storeId) throw new Error("Toko tidak tersedia untuk chat.");
      const pillId = startActionPill("Membuka chat toko...");
      try {
        const data = (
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
        return { ...data, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (res?.inquiryId) {
        completeActionPill(res.pillId, "Chat toko siap");
        router.push(`/chat/${res.inquiryId}?mode=customer`);
      }
    },
    onError: (err) => appAlert("Gagal membuka chat", toSafeUiErrorMessage(err)),
  });

  const pricing = p
    ? activeVariant
      ? priceDetails(activeVariant.price, activeVariant.discountPrice)
      : priceDetails(p.price, p.discountPrice)
    : null;

  function jumpToSection(tabKey: "specs" | "desc" | "reviews") {
    setActiveTab(tabKey);
    const y = sectionOffsets[tabKey];
    if (typeof y === "number") {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
    }
  }

  function handleAddToCart() {
    if (!p || !pricing) return;
    hapticLight();
    addItem({
      productId: p.id,
      slug: p.slug,
      name: p.name,
      variantId: activeVariant?.id ?? null,
      variantName: activeVariant?.name ?? null,
      unitPrice: pricing.effectivePrice,
      basePrice: pricing.originalPrice,
      quantity: 1,
      deliveryMode: p.deliveryMode,
      thumbnailUrl: p.thumbnailUrl,
      storeName: p.storeName,
      storeSlug: p.storeSlug,
    });
    flashCheckPill("Masuk keranjang", {
      loadingLabel: "Menambahkan...",
      actionLabel: "Lihat",
      onAction: () => router.push("/cart"),
    });
  }

  async function handleShareProduct() {
    if (!p || !pricing) return;
    hapticTick();
    const url = `https://app.ebrystore.my.id/produk/${p.slug}`;
    if (Platform.OS === "web") {
      try {
        await Clipboard.setStringAsync(url);
        flashCheckPill("Tautan produk disalin");
        return;
      } catch {
        // fallback ke Share API
      }
    }
    try {
      await Share.share({
        message: `${p.name} - ${formatIDR(pricing.effectivePrice)} di Ebrystore ${url}`,
      });
      flashCheckPill("Tautan siap dibagikan");
    } catch {
      try {
        await Clipboard.setStringAsync(url);
        flashCheckPill("Tautan produk disalin");
      } catch {
        // abaikan jika pengguna membatalkan
      }
    }
  }

  const downloadLimit = Number(p?.downloadLimit ?? 5);
  const validityDays = Number(p?.validityDays ?? 365);
  const expiryText = useMemo(() => formatFullDateId(validityDays), [validityDays]);
  const deliveryMode = String(p?.deliveryMode ?? "shared");
  const isUniqueStock = deliveryMode === "unique" || deliveryMode === "code";
  const isSupplier = typeof p?.supplierAvailable === "boolean";
  const supplierStock = typeof p?.supplierStock === "number" ? p.supplierStock : null;
  const isOwnProduct = Boolean(p?.isOwnProduct);
  const fileUnavailable = deliveryMode === "shared" && p?.hasActiveFile === false;
  const soldOut = isSupplier
    ? !p.supplierAvailable
    : fileUnavailable || (isUniqueStock && p?.stockCount != null && Number(p.stockCount) < 1);
  const cannotPurchase = soldOut || isOwnProduct;
  const stockLabel = fileUnavailable
    ? "Berkas belum tersedia"
    : soldOut
      ? isSupplier
        ? "Belum bisa dipesan"
        : "Stok habis"
      : isSupplier
        ? supplierStock !== null && supplierStock > 0
          ? `${supplierStock} tersedia`
          : "Tersedia untuk dipesan"
        : isUniqueStock && p?.stockCount != null
          ? `${Number(p.stockCount)} tersedia`
          : "Tersedia";

  const reviews: Array<{
    id: string;
    rating: number;
    comment: string;
    authorName: string;
    createdAt: string;
  }> = Array.isArray(p?.reviews) ? p.reviews : [];
  const relatedProducts: ProductCardDTO[] = Array.isArray(p?.relatedProducts)
    ? p.relatedProducts
    : [];
  const sellerStats = p?.sellerStats ?? null;

  const specs = p
    ? [
        { label: "Kategori", value: p.categoryName || "Produk digital" },
        {
          label: "Jenis produk",
          value:
            deliveryMode === "code"
              ? "Kode/link (satu per pembeli)"
              : isUniqueStock
                ? "Stok unik per pembeli"
                : "Berkas digital (kuota sama per pembeli)",
        },
        ...(deliveryMode !== "code"
          ? [{ label: "Kuota unduhan", value: `${downloadLimit}x per pembelian` }]
          : []),
        {
          label: "Masa akses",
          value: `${validityDays} hari sejak pembayaran terverifikasi`,
        },
        { label: "Versi", value: String(p.version || "v1") },
        ...(variants.length > 0
          ? [{ label: "Pilihan variasi", value: `${variants.length} variasi` }]
          : []),
        { label: "Ketersediaan", value: stockLabel },
        {
          label: "Pengiriman",
          value: "Langsung terkirim ke menu Produk saya setelah transaksi selesai",
        },
      ]
    : [];

  return (
    <SafeAreaView edges={["top", "bottom"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1, backgroundColor: bandBg }}
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        {detailQ.isPending ? (
          <View style={{ backgroundColor: colors.terasCanvas }}>
            <ProductDetailSkeleton />
          </View>
        ) : detailQ.isError || !p || !pricing ? (
          <View style={{ padding: SPACING.block, backgroundColor: colors.terasCanvas }}>
            <ErrorState
              title="Produk belum dapat dimuat"
              onRetry={() => void detailQ.refetch()}
            />
          </View>
        ) : (
          <>
            {/* Galeri Full-Bleed ala Shopee (`#4` / `#5`) dengan floating Back · Share · Cart */}
            <View style={[styles.shopeeHeroBox, { backgroundColor: colors.surface }]}>
              {p.thumbnailUrl ? (
                <Image
                  source={{ uri: p.thumbnailUrl }}
                  style={styles.heroImg}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : (
                <FileText size={48} color={colors.mutedForeground} />
              )}

              <View style={styles.floatingBar}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Kembali"
                  onPress={() => router.back()}
                  style={[styles.floatCircle, floatingGlass]}
                >
                  <ArrowLeft size={19} color="#FFFFFF" />
                </Pressable>

                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Bagikan produk"
                    onPress={() => void handleShareProduct()}
                    style={[styles.floatCircle, floatingGlass]}
                  >
                    <Share2 size={17} color="#FFFFFF" />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Keranjang"
                    onPress={() => router.push("/cart")}
                    style={[styles.floatCircle, floatingGlass]}
                  >
                    <ShoppingCart size={18} color="#FFFFFF" />
                    {cartCount > 0 ? (
                      <View style={[styles.floatBadge, { backgroundColor: colors.destructive }]}>
                        <Text style={[styles.floatBadgeText, TYPOGRAPHY.tabular]}>
                          {cartCount > 9 ? "9+" : cartCount}
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                </View>
              </View>
            </View>

            {/* Blok Harga + Judul + Rating ala Shopee (`#4` / `#5`) */}
            <View style={[styles.shopeeSection, { backgroundColor: colors.terasCanvas }]}>
              <View style={styles.priceInline}>
                <Text style={[styles.heroPrice, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {formatIDR(pricing.effectivePrice)}
                </Text>
                {pricing.hasDiscount ? (
                  <>
                    <Text
                      style={[
                        styles.heroStrikePrice,
                        TYPOGRAPHY.tabular,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      {formatIDR(pricing.originalPrice)}
                    </Text>
                    <View
                      style={[
                        styles.heroDiscountChip,
                        { backgroundColor: colors.destructiveSoft },
                      ]}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.tabular,
                          { fontFamily: FONTS.bodyBold, fontSize: 12, color: colors.destructiveText },
                        ]}
                      >
                        -{pricing.discountPercent}%
                      </Text>
                    </View>
                  </>
                ) : null}
              </View>

              <Text style={[styles.productTitle, { color: colors.foreground }]}>{p.name}</Text>

              <View style={styles.socialMetaRow}>
                {reviews.length > 0 ? (
                  <Pressable
                    onPress={() => jumpToSection("reviews")}
                    style={styles.ratingBtn}
                  >
                    <Star size={14} color="#F59E0B" fill="#F59E0B" />
                    <Text
                      style={[
                        TYPOGRAPHY.tabular,
                        { fontFamily: FONTS.bodySemi, fontSize: 13, color: colors.foreground },
                      ]}
                    >
                      {Number(p.ratingAvg ?? 0).toFixed(1)}
                    </Text>
                    <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: colors.mutedForeground }}>
                      ({reviews.length})
                    </Text>
                  </Pressable>
                ) : (
                  <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: colors.mutedForeground }}>
                    Produk Baru
                  </Text>
                )}

                <View style={[styles.smallVLine, { backgroundColor: colors.border }]} />

                <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: colors.mutedForeground }}>
                  <Text
                    style={[
                      TYPOGRAPHY.tabular,
                      { fontFamily: FONTS.bodySemi, color: colors.foreground },
                    ]}
                  >
                    {p.soldCount ?? 0}
                  </Text>{" "}
                  terjual
                </Text>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Sukai produk ini"
                  onPress={() => likeMut.mutate()}
                  style={styles.likeBtn}
                >
                  <Heart
                    size={16}
                    color={p.likedByMe ? colors.destructive : colors.mutedForeground}
                    fill={p.likedByMe ? colors.destructive : "none"}
                  />
                  <Text
                    style={[
                      TYPOGRAPHY.tabular,
                      {
                        fontFamily: FONTS.bodyMedium,
                        fontSize: 12.5,
                        color: p.likedByMe ? colors.destructiveText : colors.mutedForeground,
                      },
                    ]}
                  >
                    {p.likesCount ?? 0}
                  </Text>
                </Pressable>
              </View>

              {/* Strip 3 Jaminan Shopee-style */}
              <View
                style={[
                  styles.trustStrip,
                  { borderTopColor: colors.border, borderBottomColor: "transparent" },
                ]}
              >
                <View style={styles.trustCell}>
                  <Wallet size={15} color={colors.foreground} />
                  <Text style={[styles.trustCellText, { color: colors.mutedForeground }]}>
                    QRIS & Saldo
                  </Text>
                </View>
                <View style={[styles.trustVDivider, { backgroundColor: colors.border }]} />
                <View style={styles.trustCell}>
                  <BadgeCheck size={15} color={colors.foreground} />
                  <Text style={[styles.trustCellText, { color: colors.mutedForeground }]}>
                    Rilis otomatis
                  </Text>
                </View>
                <View style={[styles.trustVDivider, { backgroundColor: colors.border }]} />
                <View style={styles.trustCell}>
                  <UserCheck size={15} color={colors.foreground} />
                  <Text style={[styles.trustCellText, { color: colors.mutedForeground }]}>
                    Tercatat di akun
                  </Text>
                </View>
              </View>
            </View>

            <View style={[styles.container, { backgroundColor: colors.terasCanvas }]}>

              {/* Definition Grid: Variasi, Pengiriman, Jaminan */}
              <View style={styles.defGrid}>
                {variants.length > 0 ? (
                  <View style={styles.defRow}>
                    <Text style={[styles.defTerm, { color: colors.mutedForeground }]}>Variasi</Text>
                    <View style={styles.variantsGrid}>
                      {variants.map((v) => {
                        const active = v.id === activeVariant?.id;
                        const vp = priceDetails(v.price, v.discountPrice);
                        return (
                          <Pressable
                            key={v.id}
                            onPress={() => {
                              hapticTick();
                              setSelectedVariantId(v.id);
                            }}
                            style={[
                              styles.variantCard,
                              {
                                backgroundColor: active ? colors.surfaceSelected : "transparent",
                                borderColor: active ? colors.primary : colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={{
                                fontFamily: FONTS.bodySemi,
                                fontSize: 13,
                                color: active ? colors.primary : colors.foreground,
                              }}
                              numberOfLines={2}
                            >
                              {v.name}
                            </Text>
                            <Text
                              style={[
                                TYPOGRAPHY.tabular,
                                { fontFamily: FONTS.body, fontSize: 11.5, color: colors.mutedForeground },
                              ]}
                            >
                              {formatIDR(vp.effectivePrice)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                <View style={styles.defRow}>
                  <Text style={[styles.defTerm, { color: colors.mutedForeground }]}>Stok</Text>
                  <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <View
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 99,
                        backgroundColor: soldOut ? colors.destructive : colors.success,
                      }}
                    />
                    <Text
                      style={[
                        TYPOGRAPHY.tabular,
                        {
                          fontFamily: FONTS.bodyMedium,
                          fontSize: 13.5,
                          color: soldOut ? colors.destructive : colors.foreground,
                        },
                      ]}
                    >
                      {stockLabel}
                    </Text>
                  </View>
                </View>

                <View style={styles.defRow}>
                  <Text style={[styles.defTerm, { color: colors.mutedForeground }]}>
                    Pengiriman
                  </Text>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 13.5, color: colors.foreground }}>
                      Instan setelah pembayaran terverifikasi
                    </Text>
                    <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground }}>
                      Ke menu Produk saya · {downloadLimit}x unduh · akses {validityDays} hari
                    </Text>
                  </View>
                </View>

                <View style={styles.defRow}>
                  <Text style={[styles.defTerm, { color: colors.mutedForeground }]}>Jaminan</Text>
                  <View style={styles.guaranteesWrap}>
                    <View style={styles.guaranteeItem}>
                      <ShieldCheck size={15} color={colors.primary} />
                      <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.foreground }}>
                        QRIS resmi
                      </Text>
                    </View>
                    <View style={styles.guaranteeItem}>
                      <Server size={15} color={colors.primary} />
                      <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.foreground }}>
                        Harga dihitung server
                      </Text>
                    </View>
                  </View>
                </View>
              </View>

              {/* JIKA BELI HARI INI (`AccessPreview`) */}
              <View style={[styles.accessPreview, { borderTopColor: colors.border }]}>
                <Text style={[styles.accessKicker, { color: colors.primary }]}>
                  JIKA BELI HARI INI
                </Text>

                <View style={styles.accessTwoCol}>
                  <View style={styles.accessItem}>
                    <Calendar size={15} color={colors.primary} style={{ marginTop: 2 }} />
                    <Text style={[styles.accessBody, { color: colors.foreground }]}>
                      Akses{activeVariant ? ` ${activeVariant.name}` : ""} aktif sampai{" "}
                      <Text style={{ fontFamily: FONTS.bodySemi }}>{expiryText}</Text>
                    </Text>
                  </View>

                  <View style={styles.accessItem}>
                    {deliveryMode === "code" ? (
                      <Ticket size={15} color={colors.primary} style={{ marginTop: 2 }} />
                    ) : deliveryMode === "account" ? (
                      <KeyRound size={15} color={colors.primary} style={{ marginTop: 2 }} />
                    ) : (
                      <Download size={15} color={colors.primary} style={{ marginTop: 2 }} />
                    )}
                    <Text style={[styles.accessBody, { color: colors.foreground }]}>
                      {deliveryMode === "code" ? (
                        <>
                          <Text style={{ fontFamily: FONTS.bodySemi }}>Kode/link</Text>, tinggal
                          salin dari Produk saya
                        </>
                      ) : (
                        <>
                          <Text style={{ fontFamily: FONTS.bodySemi }}>{downloadLimit}x</Text>{" "}
                          unduhan, tersimpan di akunmu
                        </>
                      )}
                    </Text>
                  </View>
                </View>

                <View style={styles.flowStepsRow}>
                  <View style={styles.flowStep}>
                    <Wallet size={13} color={colors.primary} />
                    <Text style={[styles.flowStepLabel, { color: colors.mutedForeground }]}>
                      Bayar
                    </Text>
                  </View>
                  <View style={[styles.flowDash, { backgroundColor: colors.border }]} />
                  <View style={styles.flowStep}>
                    <BadgeCheck size={13} color={colors.primary} />
                    <Text style={[styles.flowStepLabel, { color: colors.mutedForeground }]}>
                      Transaksi selesai
                    </Text>
                  </View>
                  <View style={[styles.flowDash, { backgroundColor: colors.border }]} />
                  <View style={styles.flowStep}>
                    <Send size={13} color={colors.primary} />
                    <Text style={[styles.flowStepLabel, { color: colors.mutedForeground }]}>
                      Produk langsung terkirim
                    </Text>
                  </View>
                </View>
              </View>

              {/* Strip Penjual Unboxed (`Dijual oleh` + 3 Tombol + Grid 2x3) */}
              {p.storeName ? (
                <View
                  style={[
                    styles.sellerBlock,
                    { borderTopColor: colors.border, borderBottomColor: colors.border },
                  ]}
                >
                  <View style={styles.sellerTopRow}>
                    <View
                      style={[
                        styles.sellerBigAvatar,
                        { backgroundColor: colors.surfaceSelected, borderColor: colors.border },
                      ]}
                    >
                      {p.storeLogoUrl ? (
                        <Image
                          source={{ uri: p.storeLogoUrl }}
                          style={{ width: "100%", height: "100%" }}
                          contentFit="cover"
                        />
                      ) : (
                        <Text
                          style={{
                            fontFamily: FONTS.displayBold,
                            fontSize: 22,
                            color: colors.primary,
                          }}
                        >
                          {(String(p.storeName)[0] ?? "E").toUpperCase()}
                        </Text>
                      )}
                    </View>

                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 11.5, color: colors.mutedForeground }}>
                        Dijual oleh
                      </Text>
                      <Text
                        style={{ fontFamily: FONTS.displayBold, fontSize: 17, color: colors.foreground }}
                        numberOfLines={1}
                      >
                        {p.storeName}
                      </Text>

                      <View style={styles.sellerActionsGrid}>
                        <Pressable
                          onPress={() => startChatMut.mutate()}
                          style={[
                            styles.sellerActionBtn,
                            {
                              borderColor: colors.primary,
                              backgroundColor: colors.surfaceSelected,
                            },
                          ]}
                        >
                          <MessageCircle size={15} color={colors.primary} />
                          <Text style={[styles.sellerActionLabel, { color: colors.primary }]}>
                            Chat
                          </Text>
                        </Pressable>

                        <Pressable
                          disabled={!p.storeSlug}
                          onPress={() => p.storeSlug && router.push(`/store/${p.storeSlug}`)}
                          style={[
                            styles.sellerActionBtn,
                            { borderColor: colors.border, backgroundColor: colors.card },
                          ]}
                        >
                          <Store size={15} color={colors.foreground} />
                          <Text style={[styles.sellerActionLabel, { color: colors.foreground }]}>
                            Kunjungi
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => jumpToSection("reviews")}
                          style={[
                            styles.sellerActionBtn,
                            { borderColor: colors.border, backgroundColor: colors.card },
                          ]}
                        >
                          <Star size={15} color={colors.foreground} />
                          <Text style={[styles.sellerActionLabel, { color: colors.foreground }]}>
                            Ulasan
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>

                  {/* Grid Metrik Penjual 2x3 */}
                  <View style={styles.sellerStatsGrid}>
                    <SellerStatCell
                      label="Penilaian"
                      value={
                        sellerStats && sellerStats.ratingCount > 0
                          ? `${sellerStats.ratingAverage.toFixed(1)} (${sellerStats.ratingCount})`
                          : "Belum ada"
                      }
                    />
                    <SellerStatCell
                      label="Produk"
                      value={sellerStats ? String(sellerStats.productsCount) : "-"}
                    />
                    <SellerStatCell
                      label="Terjual"
                      value={sellerStats ? String(sellerStats.soldCount) : String(p.soldCount ?? 0)}
                    />
                    <SellerStatCell
                      label="Bergabung"
                      value={formatMonthYearId(sellerStats?.joinedAt ?? p.storeJoinedAt)}
                    />
                    <SellerStatCell label="Pengiriman" value="Otomatis" />
                    <SellerStatCell label="Pembayaran" value="QRIS" />
                  </View>
                </View>
              ) : null}

              {/* Tab Navigasi Seksi (`Spesifikasi` | `Deskripsi` | `Ulasan`) */}
              <View style={[styles.anchorTabs, { borderBottomColor: colors.border }]}>
                {(
                  [
                    { key: "specs", label: "Spesifikasi" },
                    { key: "desc", label: "Deskripsi" },
                    {
                      key: "reviews",
                      label: reviews.length > 0 ? `Ulasan (${reviews.length})` : "Ulasan",
                    },
                  ] as const
                ).map((t) => {
                  const active = activeTab === t.key;
                  return (
                    <Pressable
                      key={t.key}
                      onPress={() => jumpToSection(t.key)}
                      style={[
                        styles.anchorTabBtn,
                        { borderBottomColor: active ? colors.primary : "transparent" },
                      ]}
                    >
                      <Text
                        style={{
                          fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
                          fontSize: 13.5,
                          color: active ? colors.foreground : colors.mutedForeground,
                        }}
                      >
                        {t.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Seksi 1: Spesifikasi Produk */}
              <View
                onLayout={(e) => {
                  const y = e.nativeEvent.layout.y;
                  setSectionOffsets((prev) => ({ ...prev, specs: y }));
                }}
                style={styles.editorialSection}
              >
                <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
                  Spesifikasi produk
                </Text>
                <View style={[styles.specsTable, { borderTopColor: colors.border }]}>
                  {specs.map((row) => (
                    <View
                      key={row.label}
                      style={[styles.specRow, { borderBottomColor: colors.border }]}
                    >
                      <Text style={[styles.specKey, { color: colors.mutedForeground }]}>
                        {row.label}
                      </Text>
                      <Text style={[styles.specVal, { color: colors.foreground }]}>
                        {row.value}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>

              {/* Seksi 2: Deskripsi Produk */}
              <View
                onLayout={(e) => {
                  const y = e.nativeEvent.layout.y;
                  setSectionOffsets((prev) => ({ ...prev, desc: y }));
                }}
                style={[
                  styles.editorialSection,
                  { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                ]}
              >
                <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
                  Deskripsi produk
                </Text>
                <Text style={[styles.descriptionBody, { color: colors.mutedForeground }]}>
                  {p.description ||
                    p.shortDescription ||
                    "Produk digital siap digunakan setelah pembayaran terverifikasi."}
                </Text>

                {p.usageNotes ? (
                  <View
                    style={[
                      styles.usageCallout,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground }}>
                      Cara pakai
                    </Text>
                    <Text style={[styles.descriptionBody, { color: colors.mutedForeground }]}>
                      {p.usageNotes}
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Seksi 3: Ulasan Pembeli */}
              <View
                onLayout={(e) => {
                  const y = e.nativeEvent.layout.y;
                  setSectionOffsets((prev) => ({ ...prev, reviews: y }));
                }}
                style={[
                  styles.editorialSection,
                  { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                ]}
              >
                <View
                  style={[
                    styles.reviewPanelCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
                    Ulasan pembeli
                  </Text>
                  <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.mutedForeground }}>
                    Pernah membeli produk ini? Bagikan pengalamanmu dari halaman pesanan selesai.
                  </Text>

                  <Pressable
                    onPress={() => router.push(userId ? "/(buyer)/orders" : "/(auth)/login")}
                    style={[
                      styles.writeReviewBtn,
                      { borderColor: colors.border, backgroundColor: colors.surface },
                    ]}
                  >
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.foreground }}>
                      Tulis ulasan
                    </Text>
                  </Pressable>

                  {reviews.length > 0 ? (
                    <View style={{ marginTop: 8, gap: 10 }}>
                      {reviews.map((rev) => (
                        <View
                          key={rev.id}
                          style={[styles.reviewRow, { borderTopColor: colors.border }]}
                        >
                          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                            <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13, color: colors.foreground }}>
                              {rev.authorName}
                            </Text>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                              <Star size={12} color={colors.aurora} fill={colors.aurora} />
                              <Text style={[TYPOGRAPHY.tabular, { fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.foreground }]}>
                                {rev.rating}
                              </Text>
                            </View>
                          </View>
                          <Text style={{ fontFamily: FONTS.body, fontSize: 13, lineHeight: 19, color: colors.mutedForeground }}>
                            {rev.comment}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              </View>

              {/* Produk Lain dari Toko */}
              {relatedProducts.length > 0 && p.storeSlug ? (
                <View
                  style={[
                    styles.editorialSection,
                    { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                  ]}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 14.5, color: colors.foreground }}>
                      Produk lain dari toko
                    </Text>
                    <Pressable onPress={() => router.push(`/store/${p.storeSlug}`)}>
                      <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: colors.primary }}>
                        Lihat semua
                      </Text>
                    </Pressable>
                  </View>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, paddingTop: 4 }}
                  >
                    {relatedProducts.map((rp) => {
                      const rpPrice = priceDetails(rp.price, rp.discountPrice);
                      return (
                        <Pressable
                          key={rp.id}
                          onPress={() => router.push(`/product/${rp.slug}`)}
                          style={[
                            styles.relatedMiniCard,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <View
                            style={[
                              styles.relatedMiniThumb,
                              { backgroundColor: colors.surface },
                            ]}
                          >
                            {rp.thumbnailUrl ? (
                              <Image
                                source={{ uri: rp.thumbnailUrl }}
                                style={{ width: "100%", height: "100%" }}
                                contentFit="cover"
                              />
                            ) : (
                              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 16, color: colors.foreground }}>
                                {(rp.name[0] ?? "P").toUpperCase()}
                              </Text>
                            )}
                          </View>
                          <View style={{ padding: 8, gap: 3 }}>
                            <Text
                              style={{ fontFamily: FONTS.bodyMedium, fontSize: 12, color: colors.foreground }}
                              numberOfLines={2}
                            >
                              {rp.name}
                            </Text>
                            <Text
                              style={[
                                TYPOGRAPHY.tabular,
                                { fontFamily: FONTS.bodyBold, fontSize: 13, color: colors.foreground },
                              ]}
                            >
                              {formatIDR(rpPrice.effectivePrice)}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}
            </View>
          </>
        )}
      </ScrollView>

      {/* Sticky 3-Part Shopee Bottom Buy Bar Monokrom + Frosted Glass */}
      {p && pricing ? (
        <View
          style={[
            styles.shopeeBuyBar,
            barGlass,
            { borderTopColor: colors.border },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Chat penjual"
            disabled={!p.storeId || startChatMut.isPending}
            onPress={() => startChatMut.mutate()}
            style={({ pressed }) => [
              styles.shopeeIconAction,
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <MessageCircle size={19} color={colors.foreground} strokeWidth={2} />
            <Text style={[styles.shopeeIconLbl, { color: colors.foreground }]}>Chat</Text>
          </Pressable>

          <View style={[styles.shopeeBarDivider, { backgroundColor: colors.border }]} />

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Tambah ${p.name} ke keranjang`}
            disabled={cannotPurchase}
            onPress={handleAddToCart}
            style={({ pressed }) => [
              styles.shopeeIconAction,
              { opacity: cannotPurchase ? 0.35 : pressed ? 0.7 : 1 },
            ]}
          >
            <ShoppingCart size={19} color={colors.foreground} strokeWidth={2} />
            <Text style={[styles.shopeeIconLbl, { color: colors.foreground }]}>+Troli</Text>
          </Pressable>

          <Pressable
            disabled={cannotPurchase}
            onPress={() => {
              hapticLight();
              openQuickCheckout({
                kind: "product",
                id: p.id,
                slug: p.slug,
                name: p.name,
                price: activeVariant ? activeVariant.price : p.price,
                discountPrice: activeVariant ? activeVariant.discountPrice : p.discountPrice,
                thumbnailUrl: p.thumbnailUrl,
                storeId: p.storeId,
                storeName: p.storeName,
                storeSlug: p.storeSlug,
                initialVariantId: activeVariant?.id ?? null,
              });
            }}
            style={({ pressed }) => [
              styles.shopeeBuyCta,
              {
                backgroundColor: cannotPurchase ? colors.muted : colors.primary,
                opacity: pressed ? 0.86 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.shopeeBuyCtaTitle,
                { color: cannotPurchase ? colors.mutedForeground : colors.primaryForeground },
              ]}
              numberOfLines={1}
            >
              {isOwnProduct
                ? "Produk Sendiri"
                : fileUnavailable
                  ? "Belum Tersedia"
                  : soldOut
                    ? isSupplier
                      ? "Belum Tersedia"
                      : "Stok Habis"
                    : "Beli Sekarang"}
            </Text>
            {!cannotPurchase ? (
              <Text
                style={[
                  styles.shopeeBuyCtaPrice,
                  TYPOGRAPHY.tabular,
                  { color: colors.primaryForeground },
                ]}
                numberOfLines={1}
              >
                {formatIDR(pricing.effectivePrice)}
              </Text>
            ) : null}
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function SellerStatCell({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.sellerStatCell}>
      <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: colors.mutedForeground }}>
        {label}
      </Text>
      <Text
        style={[
          TYPOGRAPHY.tabular,
          { fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground },
        ]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: {
    marginTop: 6,
    paddingHorizontal: SPACING.block,
    paddingTop: 4,
    backgroundColor: "transparent",
  },
  shopeeHeroBox: {
    width: "100%",
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    overflow: "hidden",
  },
  floatingBar: {
    position: "absolute",
    top: 12,
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  floatCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(17, 20, 24, 0.56)",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  floatBadge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 3.5,
    alignItems: "center",
    justifyContent: "center",
  },
  floatBadgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 9.5,
    color: "#FFFFFF",
  },
  shopeeSection: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
    gap: 8,
  },
  relatedMiniCard: {
    width: 132,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  relatedMiniThumb: {
    width: "100%",
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  shopeeBuyBar: {
    flexDirection: "row",
    alignItems: "stretch",
    height: 58,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  shopeeIconAction: {
    width: 72,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  shopeeIconLbl: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 10.5,
  },
  shopeeBarDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 10,
  },
  shopeeBuyCta: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  shopeeBuyCtaTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  shopeeBuyCtaPrice: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
    opacity: 0.92,
  },
  breadcrumb: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 12,
  },
  crumbLink: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  crumbCurrent: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  heroFrame: {
    borderRadius: RADIUS.modal,
    borderWidth: 1,
    padding: 12,
  },
  heroInner: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: RADIUS.panel,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  heroImg: {
    width: "100%",
    height: "100%",
  },
  trustStrip: {
    marginTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
  },
  trustCell: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 4,
  },
  trustCellText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
    textAlign: "center",
  },
  trustVDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
  },
  titleSection: {
    paddingTop: 18,
    paddingBottom: 16,
    gap: 10,
  },
  productTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 23,
    lineHeight: 29,
    letterSpacing: -0.5,
  },
  socialMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  },
  ratingBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  smallVLine: {
    width: 1,
    height: 14,
  },
  likeBtn: {
    marginLeft: "auto",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 4,
  },
  priceSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 16,
    gap: 4,
  },
  priceInline: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: 9,
  },
  heroPrice: {
    fontFamily: FONTS.displayBold,
    fontSize: 29,
    letterSpacing: -0.8,
  },
  heroStrikePrice: {
    fontFamily: FONTS.body,
    fontSize: 14,
    textDecorationLine: "line-through",
  },
  heroDiscountChip: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  defGrid: {
    paddingVertical: 18,
    gap: 16,
  },
  defRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
  },
  defTerm: {
    width: 82,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    paddingTop: 2,
  },
  variantsGrid: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  variantCard: {
    minWidth: "47%",
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 2,
  },
  guaranteesWrap: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
  },
  guaranteeItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  accessPreview: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 18,
    paddingBottom: 18,
    gap: 12,
  },
  accessKicker: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
    letterSpacing: 1.1,
  },
  accessTwoCol: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 10,
    columnGap: 12,
  },
  accessItem: {
    width: "48%",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
  },
  accessBody: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 18.5,
  },
  flowStepsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 7,
    marginTop: 2,
  },
  flowStep: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  flowStepLabel: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  flowDash: {
    width: 12,
    height: 1,
  },
  sellerBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 20,
    gap: 18,
  },
  sellerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  sellerBigAvatar: {
    width: 60,
    height: 60,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  sellerActionsGrid: {
    flexDirection: "row",
    gap: 7,
    marginTop: 9,
  },
  sellerActionBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 5,
    gap: 2,
  },
  sellerActionLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  sellerStatsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 12,
  },
  sellerStatCell: {
    width: "50%",
    gap: 2,
    paddingRight: 10,
  },
  anchorTabs: {
    marginTop: 12,
    flexDirection: "row",
    gap: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  anchorTabBtn: {
    minHeight: 44,
    justifyContent: "center",
    borderBottomWidth: 2,
  },
  editorialSection: {
    paddingVertical: 22,
    gap: 12,
  },
  sectionHeading: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    letterSpacing: -0.3,
  },
  specsTable: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  specRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  specKey: {
    width: 112,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  specVal: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    lineHeight: 18.5,
  },
  descriptionBody: {
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 22,
  },
  usageCallout: {
    marginTop: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  reviewPanelCard: {
    borderRadius: RADIUS.modal,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  writeReviewBtn: {
    alignSelf: "flex-start",
    height: 36,
    paddingHorizontal: 14,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  reviewRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 4,
  },
  relatedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 6,
  },
  relatedThumb: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  stickyBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  stickyStrike: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    textDecorationLine: "line-through",
  },
  stickyPrice: {
    fontFamily: FONTS.bodyBold,
    fontSize: 16.5,
  },
  cartSquareBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  buyNowBtn: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: RADIUS.panel,
    alignItems: "center",
    justifyContent: "center",
  },
});
