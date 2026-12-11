import React, { useMemo, useRef } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  ArrowLeft,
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
import { iosGlassStyle } from "../theme/glass";
import { hapticLight, hapticTick } from "../services/haptics";
import { unlockWebAudio } from "../services/sounds";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { useSessionStore } from "../store/sessionStore";
import { useCartStore, type CartItem } from "../store/cartStore";
import { TerasTopNavbar } from "../components/FacebookTopShell";
import { PublicBottomNav } from "../components/PublicBottomNav";
import { openQuickCheckout } from "../components/QuickCheckoutSheet";
import { openTopupSheet } from "../components/TopupBottomSheet";
import {
  closeCheckoutSplash,
  showCheckoutSuccessSplash,
  startCheckoutSplash,
  updateCheckoutSplash,
} from "../components/CheckoutTransitionOverlay";
import { Button } from "../components/Button";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  flashCheckPill,
  startActionPill,
} from "../components/FeedbackHost";

/**
 * Porting 1:1 Halaman Keranjang Belanja (`src/routes/keranjang.tsx`):
 * - `SiteHeader` + Breadcrumb `Beranda / Keranjang` + Judul editorial `Keranjang belanja`
 * - Dikelompokkan per toko (`[Store] Nama Toko` + `N produk`) dengan baris hairline
 * - Ringkasan belanja + `SiteFooter` + `PublicBottomNav active="cart"`.
 */
export default function CartScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const summaryGlass = useMemo(() => iosGlassStyle(isDark, "surface"), [isDark]);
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

  // Idempotency key stabil per item+qty agar retry jaringan tidak menciptakan order ganda
  const itemIdemKeysRef = useRef<Record<string, string>>({});

  const checkoutAllMut = useMutation({
    mutationFn: async () => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      if (items.length === 0) return null;

      const snapshotItems = [...items];
      const snapshotTotal = totalAmount;
      const firstTitle = snapshotItems[0]?.name ?? "Produk Digital";
      const firstStore = snapshotItems[0]?.storeName ?? "Ebrystore";

      let lastOrderId: string | null = null;
      let succeeded = 0;
      let settledCount = 0;
      let unpaidCreatedCount = 0;
      const failedNames: string[] = [];
      let lastError: unknown = null;
      const pillId = startActionPill(
        canPayAllWithBalance ? "Memproses pembayaran Saldo Ebrystore..." : "Membuat pesanan...",
      );
      startCheckoutSplash({
        title: canPayAllWithBalance ? "Memproses Pembayaran" : "Menyiapkan Pesanan",
        subtitle: `Memverifikasi ${snapshotItems.length} item keranjang dari server...`,
        kind: "digital_product",
      });

      for (let i = 0; i < snapshotItems.length; i += 1) {
        const item = snapshotItems[i]!;
        if (snapshotItems.length > 1) {
          updateCheckoutSplash(`Memproses item ${i + 1} dari ${snapshotItems.length}: ${item.name}`);
        }
        const sig = `${item.key}::${item.quantity}`;
        if (!itemIdemKeysRef.current[sig]) {
          itemIdemKeysRef.current[sig] = `cart-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        }
        const idempotencyKey = itemIdemKeysRef.current[sig]!;

        let createdOrderId: string | null = null;
        try {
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
          createdOrderId = created.order_id;
          lastOrderId = createdOrderId;
        } catch (err) {
          failedNames.push(item.name);
          lastError = err;
          continue;
        }

        // Order sudah tercipta di server: bersihkan dari keranjang dan kunci idempotency-nya
        // agar pengguna tidak membuat order ganda pada retry berikutnya.
        delete itemIdemKeysRef.current[sig];
        removeItem(item.key);
        succeeded += 1;

        if (canPayAllWithBalance && createdOrderId) {
          updateCheckoutSplash("Memproses pembayaran Saldo Ebrystore...");
          try {
            const payRes = (
              await apiRequest<{ settled?: boolean; amount_due?: number }>("/v1/orders/pay-credit", {
                method: "POST",
                body: { orderId: createdOrderId },
              })
            ).data;
            const isSettled = Boolean(payRes?.settled) || Number(payRes?.amount_due ?? 1) === 0;
            if (isSettled) settledCount += 1;
            else unpaidCreatedCount += 1;
          } catch {
            unpaidCreatedCount += 1;
          }
        } else {
          unpaidCreatedCount += 1;
        }
      }

      if (succeeded === 0 && lastError) {
        closeCheckoutSplash();
        failActionPill(pillId, toSafeUiErrorMessage(lastError));
        throw lastError;
      }
      return {
        count: succeeded,
        settledCount,
        unpaidCreatedCount,
        totalAttempted: snapshotItems.length,
        failedNames,
        lastOrderId,
        pillId,
        paidTotal: snapshotTotal,
        firstTitle,
        firstStore,
      };
    },
    onSuccess: (res) => {
      if (!res) return;
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      const allSettled = res.settledCount === res.count && res.unpaidCreatedCount === 0;
      completeActionPill(
        res.pillId,
        allSettled ? "Pembayaran berhasil" : `${res.count} pesanan dibuat`,
      );
      if (allSettled && res.failedNames.length === 0) {
        const dest =
          res.count === 1 && res.lastOrderId ? `/order/${res.lastOrderId}` : "/(buyer)/orders";
        router.replace(dest as never);
        showCheckoutSuccessSplash({
          kind: "digital_product",
          orderId: res.lastOrderId ?? "cart",
          itemTitle: res.count === 1 ? res.firstTitle : `${res.count} Produk Digital`,
          storeName: res.count === 1 ? res.firstStore : "Ebrystore",
          amount: res.paidTotal,
          paymentMethodLabel: "Saldo Ebrystore",
          primaryLabel: res.count === 1 ? "Buka Produk & Struk" : "Lihat Semua Pesanan",
          onSecondaryReceipt:
            res.count === 1 && res.lastOrderId
              ? () => router.replace(`/order/${res.lastOrderId}` as never)
              : undefined,
        });
        return;
      }

      closeCheckoutSplash();
      if (res.failedNames.length > 0) {
        appAlert(
          `${res.count} dari ${res.totalAttempted} item berhasil`,
          `Item berikut belum diproses dan tetap berada di keranjang: ${res.failedNames.join(", ")}.`,
        );
      } else if (canPayAllWithBalance && res.unpaidCreatedCount > 0) {
        appAlert(
          "Sebagian pesanan menunggu pembayaran",
          `${res.settledCount} pesanan lunas dengan Saldo Ebrystore dan ${res.unpaidCreatedCount} pesanan menunggu pelunasan di menu Pesanan.`,
        );
      }
      if (res.count === 1 && res.lastOrderId && res.failedNames.length === 0) {
        router.replace(`/order/${res.lastOrderId}?autostartQris=1` as never);
      } else {
        router.replace("/(buyer)/orders");
      }
    },
    onError: (err) => {
      closeCheckoutSplash();
      appAlert("Sebagian item belum diproses", toSafeUiErrorMessage(err));
    },
  });

  function handleQuickBuySingle(item: CartItem) {
    hapticLight();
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

  const dockClearance = Math.max(insets.bottom, 10) + 74;

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasTopNavbar />

      <View
        style={[
          styles.topBar,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali"
          onPress={() => {
            hapticTick();
            if (router.canGoBack()) router.back();
            else router.replace("/(buyer)/teras?tab=marketplace" as never);
          }}
          style={styles.topBtn}
        >
          <ArrowLeft size={19} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.foreground }]}>
          {items.length > 0 ? `Keranjang (${totalUnits})` : "Keranjang"}
        </Text>
        {items.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kosongkan keranjang"
            onPress={() =>
              appAlert("Kosongkan keranjang?", "Semua item di keranjang akan dihapus.", [
                { text: "Batal", style: "cancel" },
                {
                  text: "Kosongkan",
                  style: "destructive",
                  onPress: () => {
                    clearCart();
                    flashCheckPill("Keranjang dikosongkan", { loadingLabel: "Menghapus..." });
                  },
                },
              ])
            }
            style={styles.topActionBtn}
          >
            <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.destructive }}>
              Kosongkan
            </Text>
          </Pressable>
        ) : (
          <View style={styles.topBtn} />
        )}
      </View>

      <ScrollView
        style={{ flex: 1, backgroundColor: colors.terasCanvas }}
        contentContainerStyle={{ paddingBottom: items.length === 0 ? dockClearance + 24 : 24 }}
      >
        <View style={styles.container}>
          <Text style={[styles.pageLead, { color: colors.mutedForeground }]}>
            Harga dan stok produk diperiksa ulang otomatis dari server saat pesanan dibuat.
          </Text>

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
                          onPress={() => {
                            removeItem(item.key);
                            flashCheckPill("Dihapus dari keranjang", { loadingLabel: "Menghapus..." });
                          }}
                          style={styles.trashBtn}
                        >
                          <Trash2 size={16} color={colors.mutedForeground} />
                        </Pressable>
                      </View>

                      <View style={styles.lineActions}>
                        <View style={styles.stepper}>
                          <Pressable
                            onPress={() => {
                              hapticTick();
                              if (item.quantity <= 1) {
                                removeItem(item.key);
                                flashCheckPill("Dihapus dari keranjang");
                              } else {
                                setQuantity(item.key, item.quantity - 1);
                              }
                            }}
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
                            onPress={() => {
                              hapticTick();
                              const nextQty = item.quantity + 1;
                              setQuantity(item.key, nextQty);
                              if (nextQty >= item.maxQty) {
                                flashCheckPill(`Batas maks. ${item.maxQty} unit`);
                              }
                            }}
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
                            { backgroundColor: colors.primary, borderColor: colors.primary },
                          ]}
                        >
                          <Text
                            style={{
                              fontFamily: FONTS.bodySemi,
                              fontSize: 12.5,
                              color: colors.primaryForeground,
                            }}
                          >
                            Checkout item
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Sticky Bottom Checkout Summary Bar di atas Floating PublicBottomNav */}
      {items.length > 0 ? (
        <View
          style={[
            styles.stickySummary,
            summaryGlass,
            {
              borderTopColor: colors.border,
              paddingBottom: dockClearance + 10,
            },
          ]}
        >
          {userId ? (
            <Pressable
              onPress={() => {
                hapticTick();
                openTopupSheet();
              }}
              style={[
                styles.walletBar,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Wallet size={14} color={colors.foreground} />
              <Text style={{ flex: 1, fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: colors.foreground }}>
                Saldo Ebrystore
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.tabular,
                  { fontFamily: FONTS.bodyBold, fontSize: 12.5, color: colors.foreground },
                ]}
              >
                {formatIDR(balance)}
              </Text>
              <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 11.5, color: colors.mutedForeground }}>
                · Top Up
              </Text>
            </Pressable>
          ) : null}

          <View style={styles.stickyBottomRow}>
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: colors.mutedForeground }}>
                Total ({totalUnits} item){totalSavings > 0 ? ` · Hemat ${formatIDR(totalSavings)}` : ""}
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.tabular,
                  { fontFamily: FONTS.displayBold, fontSize: 19, color: colors.foreground },
                ]}
              >
                {formatIDR(totalAmount)}
              </Text>
            </View>

            <Button
              label={
                !userId
                  ? "Masuk & Beli"
                  : canPayAllWithBalance
                    ? "Bayar Saldo"
                    : `Checkout (${items.length})`
              }
              loading={checkoutAllMut.isPending}
              onPress={() => {
                unlockWebAudio();
                hapticLight();
                checkoutAllMut.mutate();
              }}
              style={{ minHeight: 46, paddingHorizontal: 18, borderRadius: RADIUS.full }}
            />
          </View>
        </View>
      ) : null}

      <PublicBottomNav active="cart" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  topActionBtn: {
    minHeight: SPACING.tapMin,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: {
    flex: 1,
    textAlign: "center",
    fontFamily: FONTS.displayBold,
    fontSize: 16.5,
  },
  container: {
    paddingHorizontal: SPACING.block,
    paddingTop: 14,
    paddingBottom: 28,
    gap: 14,
  },
  pageLead: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19,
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
  stickySummary: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.block,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 10,
  },
  stickyBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  walletBar: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
});
