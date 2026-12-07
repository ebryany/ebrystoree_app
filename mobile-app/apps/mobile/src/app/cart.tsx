import React, { useMemo } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  ArrowRight,
  Minus,
  Plus,
  ShoppingCart,
  Store,
  Trash2,
  Wallet,
} from "lucide-react-native";
import { formatIDR, toSafeUiErrorMessage } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { useSessionStore } from "../store/sessionStore";
import { useCartStore, type CartItem } from "../store/cartStore";
import { SiteHeader } from "../components/SiteHeader";
import { SiteFooter } from "../components/SiteFooter";
import { PublicBottomNav } from "../components/PublicBottomNav";
import { openQuickCheckout } from "../components/QuickCheckoutSheet";
import { openTopupSheet } from "../components/TopupBottomSheet";
import { Button } from "../components/Button";
import { appAlert } from "../components/FeedbackHost";

/**
 * Porting 1:1 Halaman Keranjang Belanja (`src/routes/keranjang.tsx`):
 * - `SiteHeader` + Breadcrumb `Beranda / Keranjang` + Judul editorial `Keranjang belanja`
 * - Dikelompokkan per toko (`[Store] Nama Toko` + `N produk`) dengan baris hairline
 * - Ringkasan belanja + `SiteFooter` + `PublicBottomNav active="cart"`.
 */
export default function CartScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);

  const items = useCartStore((s) => s.items);
  const setQuantity = useCartStore((s) => s.setQuantity);
  const removeItem = useCartStore((s) => s.removeItem);
  const clearCart = useCartStore((s) => s.clearCart);

  const groups = useMemo(() => {
    const map = new Map<
      string,
      { storeName: string; storeSlug: string | null; items: CartItem[] }
    >();
    for (const it of items) {
      const k = it.storeSlug ?? it.storeName ?? "ebrystore";
      if (!map.has(k)) {
        map.set(k, {
          storeName: it.storeName || "Ebrystore",
          storeSlug: it.storeSlug ?? null,
          items: [],
        });
      }
      map.get(k)!.items.push(it);
    }
    return Array.from(map.entries());
  }, [items]);

  const balance = bootstrap?.wallet.creditBalance ?? 0;
  const totalAmount = items.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0);
  const totalSavings = items.reduce((sum, it) => {
    const diff = (it.basePrice - it.unitPrice) * it.quantity;
    return sum + (diff > 0 ? diff : 0);
  }, 0);
  const totalUnits = items.reduce((sum, it) => sum + it.quantity, 0);
  const canPayAllWithBalance = Boolean(userId) && totalAmount > 0 && balance >= totalAmount;

  const checkoutAllMut = useMutation({
    mutationFn: async () => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      if (items.length === 0) return null;

      let lastOrderId: string | null = null;
      let succeeded = 0;
      const failedNames: string[] = [];
      let lastError: unknown = null;

      for (const item of items) {
        try {
          const idempotencyKey = `cart-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
          const created = (
            await apiRequest<{ order_id: string }>("/v1/orders/checkout", {
              method: "POST",
              body: {
                productId: item.productId,
                variantId: item.variantId,
                quantity: item.quantity,
                idempotencyKey,
              },
            })
          ).data;

          lastOrderId = created.order_id;
          if (canPayAllWithBalance) {
            await apiRequest("/v1/orders/pay-credit", {
              method: "POST",
              body: { orderId: created.order_id },
            });
          }
          removeItem(item.key);
          succeeded += 1;
        } catch (err) {
          failedNames.push(item.name);
          lastError = err;
        }
      }

      if (succeeded === 0 && lastError) {
        throw lastError;
      }
      return { count: succeeded, totalAttempted: items.length, failedNames, lastOrderId };
    },
    onSuccess: (res) => {
      if (!res) return;
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      if (res.failedNames.length > 0) {
        appAlert(
          `${res.count} dari ${res.totalAttempted} item berhasil`,
          `Item berikut belum diproses dan tetap berada di keranjang: ${res.failedNames.join(", ")}.`,
        );
      }
      if (res.count === 1 && res.lastOrderId && res.failedNames.length === 0) {
        router.replace(
          canPayAllWithBalance
            ? `/order/${res.lastOrderId}`
            : `/order/${res.lastOrderId}?autostartQris=1`,
        );
      } else {
        router.replace("/(buyer)/orders");
      }
    },
    onError: (err) => {
      appAlert("Sebagian item belum diproses", toSafeUiErrorMessage(err));
    },
  });

  function handleQuickBuySingle(item: CartItem) {
    openQuickCheckout({
      kind: "product",
      id: item.productId,
      slug: item.slug,
      name: item.name,
      price: item.basePrice,
      discountPrice: item.unitPrice < item.basePrice ? item.unitPrice : null,
      thumbnailUrl: item.thumbnailUrl,
      storeName: item.storeName,
      storeSlug: item.storeSlug,
      initialVariantId: item.variantId,
      initialQuantity: item.quantity,
    });
  }

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.card }]}>
      <SiteHeader />

      <ScrollView style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={styles.container}>
          {/* Breadcrumb */}
          <View style={styles.breadcrumb}>
            <Pressable onPress={() => router.push("/home" as never)}>
              <Text style={[styles.crumbLink, { color: colors.mutedForeground }]}>Beranda</Text>
            </Pressable>
            <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>/</Text>
            <Text style={[styles.crumbCurrent, { color: colors.foreground }]}>Keranjang</Text>
          </View>

          {/* Header Editorial */}
          <View style={styles.headerBlock}>
            <View style={styles.titleRow}>
              <Text style={[styles.pageTitle, { color: colors.foreground }]}>
                Keranjang belanja
              </Text>
              {items.length > 0 ? (
                <Pressable
                  onPress={() =>
                    appAlert("Kosongkan keranjang?", "Semua item di keranjang akan dihapus.", [
                      { text: "Batal", style: "cancel" },
                      { text: "Kosongkan", style: "destructive", onPress: clearCart },
                    ])
                  }
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.destructive }}>
                    Kosongkan
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <Text style={[styles.pageLead, { color: colors.mutedForeground }]}>
              Produk digital yang Anda simpan. Harga dan ketersediaan diperiksa ulang dari server
              saat pesanan dibuat.
            </Text>

            {items.length > 0 ? (
              <Text style={[styles.savedCount, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                {totalUnits} item tersimpan
              </Text>
            ) : null}
          </View>

          <View style={[styles.hairline, { backgroundColor: colors.border }]} />

          {items.length === 0 ? (
            <View style={[styles.emptyBlock, { borderBottomColor: colors.border }]}>
              <ShoppingCart size={30} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                Keranjang masih kosong
              </Text>
              <Text style={[styles.emptyDesc, { color: colors.mutedForeground }]}>
                Simpan produk digital yang ingin Anda bandingkan di sini, atau langsung cari jasa
                seller sesuai kebutuhan Anda.
              </Text>

              <View style={styles.emptyCtas}>
                <Pressable
                  onPress={() => router.push("/catalog?tab=products" as never)}
                  style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.primaryForeground }}>
                    Jelajahi produk
                  </Text>
                  <ArrowRight size={15} color={colors.primaryForeground} />
                </Pressable>

                <Pressable
                  onPress={() => router.push("/catalog?tab=services" as never)}
                  style={[
                    styles.outlineBtn,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground }}>
                    Lihat jasa seller
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={{ gap: 20 }}>
              {/* Daftar Item Dikelompokkan per Toko */}
              {groups.map(([groupKey, group]) => (
                <View
                  key={groupKey}
                  style={[styles.groupBlock, { borderBottomColor: colors.border }]}
                >
                  <View style={[styles.groupHead, { borderBottomColor: colors.border }]}>
                    <Pressable
                      disabled={!group.storeSlug}
                      onPress={() => group.storeSlug && router.push(`/store/${group.storeSlug}`)}
                      style={styles.groupStoreRow}
                    >
                      <Store size={15} color={colors.primary} />
                      <Text style={[styles.groupStoreName, { color: colors.foreground }]}>
                        {group.storeName}
                      </Text>
                    </Pressable>
                    <Text
                      style={[
                        TYPOGRAPHY.tabular,
                        { fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground },
                      ]}
                    >
                      {group.items.length} produk
                    </Text>
                  </View>

                  {group.items.map((item, idx) => (
                    <View
                      key={item.key}
                      style={[
                        styles.lineRow,
                        {
                          borderBottomColor: colors.border,
                          borderBottomWidth:
                            idx === group.items.length - 1 ? 0 : StyleSheet.hairlineWidth,
                        },
                      ]}
                    >
                      <View style={styles.lineTop}>
                        <Pressable
                          onPress={() => router.push(`/product/${item.slug}`)}
                          style={[
                            styles.thumbBox,
                            { backgroundColor: colors.surface, borderColor: colors.border },
                          ]}
                        >
                          {item.thumbnailUrl ? (
                            <Image
                              source={{ uri: item.thumbnailUrl }}
                              style={{ width: "100%", height: "100%" }}
                              contentFit="cover"
                            />
                          ) : (
                            <ShoppingCart size={18} color={colors.mutedForeground} />
                          )}
                        </Pressable>

                        <View style={{ flex: 1, gap: 3 }}>
                          <Pressable onPress={() => router.push(`/product/${item.slug}`)}>
                            <Text
                              style={[styles.itemName, { color: colors.foreground }]}
                              numberOfLines={2}
                            >
                              {item.name}
                            </Text>
                          </Pressable>

                          {item.variantName ? (
                            <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: colors.mutedForeground }}>
                              Variasi: {item.variantName}
                            </Text>
                          ) : null}

                          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                            <Text
                              style={[
                                TYPOGRAPHY.tabular,
                                { fontFamily: FONTS.bodyBold, fontSize: 14.5, color: colors.foreground },
                              ]}
                            >
                              {formatIDR(item.unitPrice)}
                            </Text>
                            {item.unitPrice < item.basePrice ? (
                              <Text
                                style={[
                                  TYPOGRAPHY.tabular,
                                  {
                                    fontFamily: FONTS.body,
                                    fontSize: 12,
                                    color: colors.mutedForeground,
                                    textDecorationLine: "line-through",
                                  },
                                ]}
                              >
                                {formatIDR(item.basePrice)}
                              </Text>
                            ) : null}
                          </View>
                        </View>

                        <Pressable
                          accessibilityLabel={`Hapus ${item.name}`}
                          onPress={() => removeItem(item.key)}
                          style={styles.trashBtn}
                        >
                          <Trash2 size={16} color={colors.mutedForeground} />
                        </Pressable>
                      </View>

                      <View style={styles.lineActions}>
                        <View style={styles.stepper}>
                          <Pressable
                            onPress={() => setQuantity(item.key, item.quantity - 1)}
                            style={[
                              styles.stepBtn,
                              { backgroundColor: colors.card, borderColor: colors.border },
                            ]}
                          >
                            <Minus size={13} color={colors.foreground} />
                          </Pressable>
                          <Text
                            style={[
                              styles.qtyText,
                              TYPOGRAPHY.tabular,
                              { color: colors.foreground },
                            ]}
                          >
                            {item.quantity}
                          </Text>
                          <Pressable
                            disabled={item.quantity >= item.maxQty}
                            onPress={() => setQuantity(item.key, item.quantity + 1)}
                            style={[
                              styles.stepBtn,
                              {
                                backgroundColor: colors.card,
                                borderColor: colors.border,
                                opacity: item.quantity >= item.maxQty ? 0.4 : 1,
                              },
                            ]}
                          >
                            <Plus size={13} color={colors.foreground} />
                          </Pressable>
                        </View>

                        <Pressable
                          onPress={() => handleQuickBuySingle(item)}
                          style={[
                            styles.checkoutSingleBtn,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.foreground }}>
                            Checkout item
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              ))}

              {/* Ringkasan Belanja */}
              <View
                style={[
                  styles.summaryCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Text style={{ fontFamily: FONTS.displayBold, fontSize: 16.5, color: colors.foreground }}>
                  Ringkasan belanja
                </Text>

                <View style={styles.sumRow}>
                  <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.mutedForeground }}>
                    Subtotal ({totalUnits} item)
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.tabular,
                      { fontFamily: FONTS.bodyBold, fontSize: 15, color: colors.price },
                    ]}
                  >
                    {formatIDR(totalAmount)}
                  </Text>
                </View>

                {totalSavings > 0 ? (
                  <View style={styles.sumRow}>
                    <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: colors.success }}>
                      Potongan diskon
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.tabular,
                        { fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.success },
                      ]}
                    >
                      -{formatIDR(totalSavings)}
                    </Text>
                  </View>
                ) : null}

                {userId ? (
                  <Pressable
                    onPress={openTopupSheet}
                    style={[
                      styles.walletBar,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Wallet size={14} color={colors.primary} />
                    <Text style={{ flex: 1, fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: colors.foreground }}>
                      Saldo Ebrystore
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.tabular,
                        { fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.primary },
                      ]}
                    >
                      {formatIDR(balance)}
                    </Text>
                  </Pressable>
                ) : null}

                <Button
                  label={
                    !userId
                      ? "Masuk untuk Checkout"
                      : canPayAllWithBalance
                        ? `Bayar semua pakai Saldo (${formatIDR(totalAmount)})`
                        : `Buat pesanan (${items.length} produk)`
                  }
                  loading={checkoutAllMut.isPending}
                  onPress={() => checkoutAllMut.mutate()}
                  style={{ borderRadius: RADIUS.control }}
                />
              </View>
            </View>
          )}
        </View>

        <SiteFooter />
      </ScrollView>

      <PublicBottomNav active="cart" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: {
    paddingHorizontal: SPACING.block,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 14,
  },
  breadcrumb: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  crumbLink: { fontFamily: FONTS.bodyMedium, fontSize: 12.5 },
  crumbCurrent: { fontFamily: FONTS.bodyMedium, fontSize: 12.5 },
  headerBlock: {
    gap: 6,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pageTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 28,
    letterSpacing: -0.7,
  },
  pageLead: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  savedCount: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
    marginTop: 2,
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
  },
  emptyBlock: {
    paddingVertical: 40,
    alignItems: "center",
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  emptyTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
    marginTop: 4,
  },
  emptyDesc: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
  },
  emptyCtas: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 10,
    marginTop: 12,
  },
  primaryBtn: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: RADIUS.control,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  outlineBtn: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  groupBlock: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: 10,
  },
  groupHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  groupStoreRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  groupStoreName: {
    fontFamily: FONTS.displayBold,
    fontSize: 14.5,
  },
  lineRow: {
    paddingVertical: 14,
    gap: 10,
  },
  lineTop: {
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
  itemName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
    lineHeight: 19.5,
  },
  trashBtn: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  lineActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  qtyText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
    minWidth: 18,
    textAlign: "center",
  },
  checkoutSingleBtn: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  summaryCard: {
    borderRadius: RADIUS.modal,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  sumRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  walletBar: {
    borderRadius: RADIUS.control,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
});
