import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { create } from "zustand";
import {
  Briefcase,
  Check,
  MessageSquareText,
  Minus,
  Package,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingCart,
  Wallet,
  X,
} from "lucide-react-native";
import {
  formatIDR,
  priceDetails,
  toSafeUiErrorMessage,
  type ProductVariantDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { iosGlassStyle } from "../theme/glass";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { useSessionStore } from "../store/sessionStore";
import { useCartStore } from "../store/cartStore";
import { openTopupSheet } from "./TopupBottomSheet";
import { SocialBottomSheet } from "./SocialBottomSheet";
import { hapticError, hapticLight, hapticSuccess, hapticTick } from "../services/haptics";
import { unlockWebAudio } from "../services/sounds";
import {
  closeCheckoutSplash,
  showCheckoutSuccessSplash,
  startCheckoutSplash,
  updateCheckoutSplash,
} from "./CheckoutTransitionOverlay";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  flashCheckPill,
  showToast,
  startActionPill,
} from "./FeedbackHost";

export type QuickCheckoutTarget =
  | {
      kind: "product";
      id: string;
      slug: string;
      name: string;
      price: number;
      discountPrice?: number | null;
      thumbnailUrl?: string | null;
      storeId?: string | null;
      storeName?: string | null;
      storeSlug?: string | null;
      initialVariantId?: string | null;
      initialQuantity?: number;
    }
  | {
      kind: "service";
      id: string;
      name: string;
      price: number;
      durationDays?: number | null;
      revisionLimit?: number | null;
      thumbnailUrl?: string | null;
      storeId?: string | null;
      storeName?: string | null;
      storeSlug?: string | null;
    };

interface QuickCheckoutStore {
  target: QuickCheckoutTarget | null;
  open: (target: QuickCheckoutTarget) => void;
  close: () => void;
}

export const useQuickCheckoutStore = create<QuickCheckoutStore>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));

export function openQuickCheckout(target: QuickCheckoutTarget): void {
  useQuickCheckoutStore.getState().open(target);
}

/**
 * Host Bottom-Sheet Checkout Modern (monokrom Obsidian/Putih + iOS frosted glass footer):
 * Mempertahankan seluruh alur checkout terverifikasi server (variasi, qty, catatan/brief,
 * Saldo Ebrystore penuh/parsial + QRIS/Transfer, idempotency key, dan penerbitan struk otomatis).
 */
export function QuickCheckoutSheetHost() {
  const target = useQuickCheckoutStore((s) => s.target);
  const close = useQuickCheckoutStore((s) => s.close);
  const lastTargetRef = useRef<QuickCheckoutTarget | null>(null);
  if (target) lastTargetRef.current = target;
  const shown = target ?? lastTargetRef.current;

  return (
    <SocialBottomSheet
      visible={Boolean(target)}
      onClose={close}
      keyboardAware
      maxHeightRatio={0.9}
      scrollable={false}
    >
      {shown ? (
        <QuickCheckoutBody key={`${shown.kind}:${shown.id}`} target={shown} onClose={close} />
      ) : null}
    </SocialBottomSheet>
  );
}

function QuickCheckoutBody({
  target,
  onClose,
}: {
  target: QuickCheckoutTarget;
  onClose: () => void;
}) {
  const { colors, isDark } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const addItem = useCartStore((s) => s.addItem);
  const removeItem = useCartStore((s) => s.removeItem);

  const footerGlass = useMemo(() => iosGlassStyle(isDark, "surface"), [isDark]);

  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    target.kind === "product" ? (target.initialVariantId ?? null) : null,
  );
  const [quantity, setQuantity] = useState(
    target.kind === "product" && target.initialQuantity ? Math.max(1, target.initialQuantity) : 1,
  );
  const [buyerNote, setBuyerNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [requirements, setRequirements] = useState("");
  const [agreementAccepted, setAgreementAccepted] = useState(false);

  const isProduct = target.kind === "product";
  const balance = bootstrap?.wallet.creditBalance ?? 0;
  const [useCredit, setUseCredit] = useState(() => Boolean(userId) && balance > 0);

  const paymentMethodsQ = useQuery({
    queryKey: ["payment-methods"],
    queryFn: async () =>
      (
        await apiRequest<{
          qris: boolean;
          digitalpedia?: boolean;
          sennpayy?: boolean;
          manual: boolean;
        }>("/v1/payments/methods")
      ).data,
    enabled: Boolean(userId),
  });
  const qrisAvailable = paymentMethodsQ.data?.qris ?? true;
  const minQrisRemainder = paymentMethodsQ.data?.manual
    ? 0
    : paymentMethodsQ.data?.digitalpedia !== false
      ? 500
      : paymentMethodsQ.data?.sennpayy
        ? 1000
        : 0;

  const productQ = useQuery({
    queryKey: ["quick-checkout-product", isProduct ? target.slug : "", userId],
    queryFn: async () =>
      (
        await apiRequest<any>(
          `/v1/catalog/products/${encodeURIComponent(isProduct ? target.slug : "")}`,
          { auth: Boolean(userId) },
        )
      ).data,
    enabled: isProduct && Boolean(target.slug),
  });

  const serviceQ = useQuery({
    queryKey: ["quick-checkout-service", !isProduct ? target.id : ""],
    queryFn: async () =>
      (await apiRequest<any>(`/v1/catalog/services/${target.id}`, { auth: false })).data,
    enabled: !isProduct,
  });

  const serviceQuoteQ = useQuery({
    queryKey: ["quick-checkout-service-quote", !isProduct ? target.id : "", userId],
    queryFn: async () =>
      (await apiRequest<any>(`/v1/orders/service-quote/${target.id}`)).data,
    enabled: !isProduct && Boolean(userId),
  });

  const variants: ProductVariantDTO[] = useMemo(
    () => (Array.isArray(productQ.data?.variants) ? productQ.data.variants : []),
    [productQ.data?.variants],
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

  const deliveryMode = String(productQ.data?.deliveryMode ?? "shared");
  const isUniqueStock = deliveryMode === "code" || deliveryMode === "unique";
  const isSupplier = typeof productQ.data?.supplierAvailable === "boolean";
  const isOwnProduct = Boolean(isProduct && productQ.data?.isOwnProduct);
  const fileUnavailable = Boolean(
    isProduct && deliveryMode === "shared" && productQ.data?.hasActiveFile === false,
  );
  const productSoldOut =
    isProduct &&
    Boolean(productQ.data) &&
    (fileUnavailable ||
      (isSupplier
        ? !productQ.data.supplierAvailable
        : isUniqueStock && productQ.data.stockCount != null && Number(productQ.data.stockCount) < 1));
  const cannotCheckout = productSoldOut || isOwnProduct;
  const maxQty = isUniqueStock ? 1 : 10;

  useEffect(() => {
    setQuantity((q) => Math.max(1, Math.min(maxQty, q)));
  }, [maxQty]);

  const unitPricing = useMemo(() => {
    if (!isProduct) return priceDetails(target.price, null);
    if (activeVariant) return priceDetails(activeVariant.price, activeVariant.discountPrice);
    if (productQ.data) return priceDetails(productQ.data.price, productQ.data.discountPrice);
    return priceDetails(target.price, target.discountPrice ?? null);
  }, [isProduct, target, activeVariant, productQ.data]);

  const estimatedTotal = isProduct
    ? unitPricing.effectivePrice * quantity
    : Number(serviceQuoteQ.data?.total ?? serviceQ.data?.price ?? target.price);

  const maxUsableCredit = useMemo(() => {
    if (balance <= 0 || estimatedTotal <= 0) return 0;
    if (balance >= estimatedTotal) return estimatedTotal;
    if (minQrisRemainder > 0) {
      const rawRem = estimatedTotal - balance;
      if (rawRem > 0 && rawRem < minQrisRemainder) {
        return Math.max(0, estimatedTotal - minQrisRemainder);
      }
    }
    return Math.min(balance, estimatedTotal);
  }, [balance, estimatedTotal, minQrisRemainder]);

  const canUseCreditHere = Boolean(userId) && maxUsableCredit > 0;
  const creditWillApply = canUseCreditHere && useCredit;
  const estimatedCreditUsed = creditWillApply ? maxUsableCredit : 0;
  const estimatedRemaining = Math.max(0, estimatedTotal - estimatedCreditUsed);
  const creditCoversAll = creditWillApply && estimatedRemaining === 0 && estimatedTotal > 0;

  const idempotencyKeyRef = useRef<string | null>(null);
  useEffect(() => {
    idempotencyKeyRef.current = null;
  }, [target.kind, target.id, activeVariant?.id, quantity, buyerNote, requirements]);

  const checkoutMut = useMutation({
    mutationFn: async () => {
      if (!userId) {
        onClose();
        showToast({
          title: "Masuk diperlukan",
          message: "Masuk ke akun Teras untuk melanjutkan checkout.",
          kind: "info",
        });
        router.push("/(auth)/login");
        return null;
      }

      if (!isProduct) {
        const cleanReqCheck = requirements.trim();
        if (cleanReqCheck.length < 10) {
          throw new Error("Tuliskan kebutuhan pengerjaan minimal 10 karakter.");
        }
        if (!agreementAccepted) {
          throw new Error("Centang persetujuan ruang lingkup & ketentuan jasa terlebih dahulu.");
        }
      }

      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = `qco-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
      }
      const idempotencyKey = idempotencyKeyRef.current;
      const pillId = startActionPill(
        creditCoversAll ? "Memproses pembayaran Saldo..." : "Menyiapkan pesanan...",
      );
      startCheckoutSplash({
        title: creditCoversAll ? "Memproses Pembayaran" : "Menyiapkan Pesanan",
        subtitle: "Memverifikasi stok & harga dari server...",
        kind: isProduct ? "digital_product" : "service",
      });

      try {
        if (isProduct) {
          const created = (
            await apiRequest<{ order_id: string }>("/v1/orders/checkout", {
              method: "POST",
              body: {
                productId: target.id,
                variantId: activeVariant?.id ?? null,
                quantity,
                idempotencyKey,
                note: buyerNote.trim() ? buyerNote.trim() : undefined,
              },
            })
          ).data;

          removeItem(`${target.id}::${activeVariant?.id ?? "base"}`);

          let settled = false;
          if (creditWillApply) {
            updateCheckoutSplash("Memproses pembayaran Saldo Ebrystore...");
            const payBody =
              !creditCoversAll && estimatedCreditUsed < balance
                ? { orderId: created.order_id, maxCredit: estimatedCreditUsed }
                : { orderId: created.order_id };
            const payRes = (
              await apiRequest<{ settled?: boolean; amount_due?: number }>("/v1/orders/pay-credit", {
                method: "POST",
                body: payBody,
              })
            ).data;
            settled = Boolean(payRes?.settled) || Number(payRes?.amount_due ?? 1) === 0;
          }

          idempotencyKeyRef.current = null;
          return {
            kind: "product" as const,
            orderId: created.order_id,
            settled,
            pillId,
            paidAmount: estimatedTotal,
            itemTitle: activeVariant ? `${target.name} (${activeVariant.name})` : target.name,
            storeLabel: storeName,
          };
        }

        const cleanReq = requirements.trim();
        const quote = serviceQuoteQ.data;
        const expectedVersion = Number(quote?.version ?? serviceQ.data?.version ?? 1);
        const expectedTotal = Number(quote?.total ?? serviceQ.data?.price ?? target.price);

        const createdSvc = (
          await apiRequest<{ order_id: string }>("/v1/orders/service-checkout", {
            method: "POST",
            body: {
              serviceId: target.id,
              idempotencyKey,
              expectedVersion,
              expectedTotal,
              requirements: cleanReq,
              agreementAccepted: true,
            },
          })
        ).data;

        let settled = false;
        if (creditWillApply) {
          updateCheckoutSplash("Memproses pembayaran Saldo Ebrystore...");
          const payBody =
            !creditCoversAll && estimatedCreditUsed < balance
              ? { orderId: createdSvc.order_id, maxCredit: estimatedCreditUsed }
              : { orderId: createdSvc.order_id };
          const payRes = (
            await apiRequest<{ settled?: boolean; amount_due?: number }>("/v1/orders/pay-credit", {
              method: "POST",
              body: payBody,
            })
          ).data;
          settled = Boolean(payRes?.settled) || Number(payRes?.amount_due ?? 1) === 0;
        }
        idempotencyKeyRef.current = null;
        return {
          kind: "service" as const,
          orderId: createdSvc.order_id,
          settled,
          pillId,
          paidAmount: expectedTotal,
          itemTitle: target.name,
          storeLabel: storeName,
        };
      } catch (err) {
        closeCheckoutSplash();
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-service-orders"] });
      hapticSuccess();
      completeActionPill(
        res.pillId,
        res.settled ? "Pembayaran lunas · struk siap" : "Pesanan dibuat · lanjut bayar",
      );
      onClose();
      if (res.settled) {
        router.push(`/order/${res.orderId}` as never);
        showCheckoutSuccessSplash({
          kind: res.kind === "product" ? "digital_product" : "service",
          orderId: res.orderId,
          itemTitle: res.itemTitle,
          storeName: res.storeLabel,
          amount: res.paidAmount,
          paymentMethodLabel: "Saldo Ebrystore",
          primaryLabel: res.kind === "product" ? "Buka Produk & Struk" : "Buka Ruang Jasa",
          onPrimary: () => {
            if (res.kind === "service") {
              router.replace(`/service-order/${res.orderId}` as never);
            }
          },
          onSecondaryReceipt: () => {
            router.replace(`/order/${res.orderId}` as never);
          },
        });
      } else {
        closeCheckoutSplash();
        router.push(`/order/${res.orderId}${qrisAvailable ? "?autostartQris=1" : ""}` as never);
      }
    },
    onError: (err) => {
      closeCheckoutSplash();
      hapticError();
      const code = (err as { code?: string } | null)?.code;
      const msg = toSafeUiErrorMessage(err);
      if (code === "USER_ORDER_PENDING" || msg.includes("pesanan belum dibayar")) {
        onClose();
        setTimeout(() => {
          appAlert("Pesanan Sebelumnya Masih Aktif", msg, [
            { text: "Tutup", style: "cancel" },
            {
              text: "Lihat Pesanan",
              onPress: () => {
                router.push("/(buyer)/orders");
              },
            },
          ]);
        }, 220);
      }
    },
  });

  function handleAddToCart() {
    if (!isProduct) return;
    addItem({
      productId: target.id,
      slug: target.slug,
      name: target.name,
      variantId: activeVariant?.id ?? null,
      variantName: activeVariant?.name ?? null,
      unitPrice: unitPricing.effectivePrice,
      basePrice: unitPricing.originalPrice,
      quantity,
      deliveryMode,
      thumbnailUrl: productQ.data?.thumbnailUrl ?? target.thumbnailUrl ?? null,
      storeName: productQ.data?.storeName ?? target.storeName ?? "Ebrystore",
      storeSlug: productQ.data?.storeSlug ?? target.storeSlug ?? null,
    });
    hapticLight();
    onClose();
    flashCheckPill("Masuk keranjang", {
      loadingLabel: "Menambahkan...",
      actionLabel: "Lihat",
      onAction: () => router.push("/cart"),
    });
  }

  const thumbUrl = isProduct
    ? (productQ.data?.thumbnailUrl ?? target.thumbnailUrl ?? null)
    : (serviceQ.data?.thumbnailUrl ?? target.thumbnailUrl ?? null);
  const storeName =
    (isProduct ? productQ.data?.storeName : serviceQ.data?.storeName) ??
    target.storeName ??
    "Ebrystore";
  const surfaceBg = isDark ? "#171A21" : "#F5F7FA";
  const recessedBg = isDark ? "#13161C" : "#F8F9FB";
  const accentTeal = isDark ? "#2DD4BF" : "#0E7C71";
  const accentTealSoft = isDark ? "rgba(45, 212, 191, 0.14)" : "rgba(14, 124, 113, 0.09)";

  const payAmountDisplay = creditCoversAll ? estimatedTotal : estimatedRemaining;
  const ctaPrimaryLabel = isOwnProduct
    ? "Produk Toko Sendiri"
    : fileUnavailable
      ? "Berkas belum tersedia"
      : productSoldOut
        ? isSupplier
          ? "Belum bisa dipesan"
          : "Stok habis"
        : !userId
          ? "Masuk & Bayar"
          : creditCoversAll
            ? "Bayar Sekarang"
            : "Lanjut ke QRIS";

  return (
    <View style={styles.bodyWrap}>
      {/* Header Bersih Editorial (tanpa kapsul gembok dekoratif) */}
      <View style={[styles.customHeader, { borderBottomColor: colors.border }]}>
        <View style={styles.headerLeft}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>
            {isProduct ? "Checkout" : "Pesan Jasa"}
          </Text>
          <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
            {storeName} · {!isProduct ? "Dilindungi Rekber" : isSupplier ? "Proses otomatis" : "Akses instan"}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tutup checkout"
          onPress={() => {
            hapticTick();
            onClose();
          }}
          hitSlop={8}
          style={({ pressed }) => [
            styles.closeCircle,
            { backgroundColor: surfaceBg },
            pressed && styles.pressed,
          ]}
        >
          <X size={17} color={colors.foreground} strokeWidth={2.2} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.sheetContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Kartu Ringkas Produk / Jasa */}
        <View
          style={[
            styles.heroCard,
            { backgroundColor: recessedBg, borderColor: colors.border },
          ]}
        >
          <View
            style={[
              styles.thumbBox,
              { backgroundColor: colors.terasCanvas, borderColor: colors.border },
            ]}
          >
            {thumbUrl ? (
              <Image
                source={{ uri: thumbUrl }}
                style={styles.thumbImg}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : isProduct ? (
              <Package size={24} color={colors.mutedForeground} />
            ) : (
              <Briefcase size={24} color={colors.mutedForeground} />
            )}
          </View>

          <View style={styles.heroMeta}>
            <Text style={[styles.itemName, { color: colors.foreground }]} numberOfLines={2}>
              {target.name}
            </Text>

            <View style={styles.heroBottomRow}>
              <View style={styles.priceGroup}>
                <Text style={[styles.priceMain, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {formatIDR(unitPricing.effectivePrice)}
                </Text>
                {unitPricing.hasDiscount ? (
                  <Text
                    style={[
                      styles.priceOrig,
                      TYPOGRAPHY.tabular,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    {formatIDR(unitPricing.originalPrice)}
                  </Text>
                ) : null}
              </View>

              {isProduct ? (
                <View
                  style={[
                    styles.stepperPill,
                    { backgroundColor: colors.terasCanvas, borderColor: colors.border },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Kurangi jumlah"
                    hitSlop={8}
                    disabled={quantity <= 1}
                    onPress={() => {
                      hapticTick();
                      setQuantity((q) => Math.max(1, q - 1));
                    }}
                    style={[styles.stepHit, { opacity: quantity <= 1 ? 0.35 : 1 }]}
                  >
                    <Minus size={13.5} color={colors.foreground} strokeWidth={2.4} />
                  </Pressable>
                  <Text style={[styles.qtyValue, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                    {quantity}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Tambah jumlah"
                    hitSlop={8}
                    disabled={quantity >= maxQty}
                    onPress={() => {
                      hapticTick();
                      const next = Math.min(maxQty, quantity + 1);
                      setQuantity(next);
                      if (next >= maxQty) {
                        flashCheckPill(
                          maxQty === 1 ? "Produk unik maks. 1 unit" : `Maksimal ${maxQty} unit`,
                        );
                      }
                    }}
                    style={[styles.stepHit, { opacity: quantity >= maxQty ? 0.35 : 1 }]}
                  >
                    <Plus size={13.5} color={colors.foreground} strokeWidth={2.4} />
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {/* 2. Pilihan Variasi */}
        {isProduct && variants.length > 0 ? (
          <View style={styles.sectionBlock}>
            <Text style={[styles.sectionHeading, { color: colors.foreground }]}>Pilih variasi</Text>
            <View style={styles.variantGrid}>
              {variants.map((v) => {
                const active = v.id === activeVariant?.id;
                const vp = priceDetails(v.price, v.discountPrice);
                return (
                  <Pressable
                    key={v.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Variasi ${v.name}, ${formatIDR(vp.effectivePrice)}`}
                    onPress={() => {
                      if (!active) hapticTick();
                      setSelectedVariantId(v.id);
                    }}
                    style={({ pressed }) => [
                      styles.variantChip,
                      {
                        backgroundColor: active ? colors.primary : recessedBg,
                        borderColor: active ? colors.primary : colors.border,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.variantTopRow}>
                      <Text
                        style={{
                          fontFamily: active ? FONTS.bodyBold : FONTS.bodySemi,
                          fontSize: 13,
                          color: active ? colors.primaryForeground : colors.foreground,
                        }}
                      >
                        {v.name}
                      </Text>
                      {active ? (
                        <Check size={13} color={colors.primaryForeground} strokeWidth={2.8} />
                      ) : null}
                    </View>
                    <Text
                      style={[
                        TYPOGRAPHY.tabular,
                        {
                          fontFamily: FONTS.bodyMedium,
                          fontSize: 11.5,
                          color: active ? colors.primaryForeground : colors.mutedForeground,
                          opacity: active ? 0.84 : 1,
                        },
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

        {/* 3. Pemilih Metode Pembayaran 2-Kolom Modern (Kartu Pilihan Sejajar) */}
        {userId ? (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeadRow}>
              <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
                Metode bayar
              </Text>
              {balance < estimatedTotal ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Isi saldo Ebrystore"
                  onPress={() => {
                    hapticTick();
                    onClose();
                    setTimeout(() => openTopupSheet(), 200);
                  }}
                  hitSlop={8}
                  style={({ pressed }) => [
                    styles.topupPillBtn,
                    { backgroundColor: accentTealSoft },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.topupPillText, { color: accentTeal }]}>+ Isi Saldo</Text>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.methodGrid}>
              {/* Kartu 1: Saldo Ebrystore */}
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: creditWillApply, disabled: !canUseCreditHere }}
                onPress={() => {
                  hapticTick();
                  if (!canUseCreditHere) {
                    flashCheckPill(
                      balance <= 0
                        ? "Saldo masih Rp0 · ketuk + Isi Saldo"
                        : `Sisa QRIS min. ${formatIDR(minQrisRemainder)}`,
                    );
                    return;
                  }
                  setUseCredit(true);
                }}
                style={({ pressed }) => [
                  styles.methodCard,
                  {
                    backgroundColor: creditWillApply
                      ? isDark
                        ? "rgba(45, 212, 191, 0.10)"
                        : "rgba(14, 124, 113, 0.06)"
                      : recessedBg,
                    borderColor: creditWillApply ? accentTeal : colors.border,
                    borderWidth: creditWillApply ? 1.5 : StyleSheet.hairlineWidth,
                    opacity: !canUseCreditHere ? 0.56 : pressed ? 0.84 : 1,
                  },
                ]}
              >
                <View style={styles.methodCardTop}>
                  <View
                    style={[
                      styles.methodIconBox,
                      {
                        backgroundColor: creditWillApply ? accentTeal : colors.terasCanvas,
                        borderColor: creditWillApply ? accentTeal : colors.border,
                      },
                    ]}
                  >
                    <Wallet
                      size={15.5}
                      color={creditWillApply ? "#FFFFFF" : colors.foreground}
                      strokeWidth={2.1}
                    />
                  </View>
                  {creditWillApply ? (
                    <View style={[styles.selectedCheck, { backgroundColor: accentTeal }]}>
                      <Check size={11} color="#FFFFFF" strokeWidth={3} />
                    </View>
                  ) : null}
                </View>

                <Text style={[styles.methodCardTitle, { color: colors.foreground }]} numberOfLines={1}>
                  Saldo Ebrystore
                </Text>
                <Text
                  style={[styles.methodCardBal, TYPOGRAPHY.tabular, { color: accentTeal }]}
                  numberOfLines={1}
                >
                  {formatIDR(balance)}
                </Text>
                <Text
                  style={[styles.methodCardSub, { color: colors.mutedForeground }]}
                  numberOfLines={1}
                >
                  {canUseCreditHere
                    ? balance >= estimatedTotal
                      ? "Lunas otomatis"
                      : `Potong + QRIS`
                    : "Saldo belum cukup"}
                </Text>
              </Pressable>

              {/* Kartu 2: QRIS & Transfer */}
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: !creditWillApply }}
                onPress={() => {
                  hapticTick();
                  setUseCredit(false);
                }}
                style={({ pressed }) => [
                  styles.methodCard,
                  {
                    backgroundColor: !creditWillApply
                      ? isDark
                        ? "rgba(255,255,255,0.06)"
                        : "#FFFFFF"
                      : recessedBg,
                    borderColor: !creditWillApply ? colors.foreground : colors.border,
                    borderWidth: !creditWillApply ? 1.5 : StyleSheet.hairlineWidth,
                    opacity: pressed ? 0.84 : 1,
                  },
                ]}
              >
                <View style={styles.methodCardTop}>
                  <View
                    style={[
                      styles.methodIconBox,
                      {
                        backgroundColor: !creditWillApply ? colors.primary : colors.terasCanvas,
                        borderColor: !creditWillApply ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <QrCode
                      size={15.5}
                      color={!creditWillApply ? colors.primaryForeground : colors.foreground}
                      strokeWidth={2.1}
                    />
                  </View>
                  {!creditWillApply ? (
                    <View style={[styles.selectedCheck, { backgroundColor: colors.primary }]}>
                      <Check size={11} color={colors.primaryForeground} strokeWidth={3} />
                    </View>
                  ) : null}
                </View>

                <Text style={[styles.methodCardTitle, { color: colors.foreground }]} numberOfLines={1}>
                  QRIS &amp; Transfer
                </Text>
                <Text
                  style={[styles.methodCardBal, { color: colors.foreground }]}
                  numberOfLines={1}
                >
                  Verifikasi otomatis
                </Text>
                <Text
                  style={[styles.methodCardSub, { color: colors.mutedForeground }]}
                  numberOfLines={1}
                >
                  Semua e-wallet &amp; bank
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* 4. Catatan Opsional (Produk) / Brief & Persetujuan (Jasa) */}
        {isProduct ? (
          noteOpen || buyerNote.length > 0 ? (
            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
                Catatan untuk penjual
              </Text>
              <TextInput
                value={buyerNote}
                onChangeText={setBuyerNote}
                maxLength={500}
                autoFocus={noteOpen && buyerNote.length === 0}
                placeholder="Contoh: email akun atau catatan pengiriman..."
                placeholderTextColor={colors.mutedForeground}
                style={[
                  styles.input,
                  {
                    color: colors.foreground,
                    backgroundColor: recessedBg,
                    borderColor: colors.border,
                  },
                ]}
              />
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                hapticTick();
                setNoteOpen(true);
              }}
              style={({ pressed }) => [
                styles.noteTrigger,
                { backgroundColor: recessedBg, borderColor: colors.border },
                pressed && styles.pressed,
              ]}
            >
              <MessageSquareText size={15} color={colors.mutedForeground} />
              <Text style={[styles.noteTriggerText, { color: colors.mutedForeground }]}>
                Tambah catatan untuk penjual (opsional)
              </Text>
            </Pressable>
          )
        ) : (
          <View style={styles.sectionBlock}>
            <View
              style={[
                styles.escrowStrip,
                { backgroundColor: accentTealSoft, borderColor: isDark ? "rgba(45,212,191,0.22)" : "rgba(14,124,113,0.18)" },
              ]}
            >
              <ShieldCheck size={16} color={accentTeal} />
              <Text style={[styles.escrowText, { color: colors.foreground }]}>
                Estimasi {serviceQ.data?.durationDays ?? target.durationDays ?? 3} hari ·{" "}
                {serviceQ.data?.revisionLimit ?? target.revisionLimit ?? 1}x revisi · Dana ditahan
                aman di Rekber hingga selesai.
              </Text>
            </View>

            <Text style={[styles.sectionHeading, { color: colors.foreground, marginTop: 4 }]}>
              Brief pengerjaan
            </Text>
            <TextInput
              value={requirements}
              onChangeText={setRequirements}
              multiline
              placeholder="Jelaskan detail pekerjaan, referensi, atau target hasil (min. 10 karakter)..."
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.textArea,
                {
                  color: colors.foreground,
                  backgroundColor: recessedBg,
                  borderColor: colors.border,
                },
              ]}
            />

            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: agreementAccepted }}
              onPress={() => {
                hapticTick();
                setAgreementAccepted((v) => !v);
              }}
              style={styles.agreeRow}
            >
              <View
                style={[
                  styles.checkbox,
                  {
                    backgroundColor: agreementAccepted ? colors.primary : "transparent",
                    borderColor: agreementAccepted ? colors.primary : colors.borderStrong,
                  },
                ]}
              >
                {agreementAccepted ? (
                  <Check size={13} color={colors.primaryForeground} strokeWidth={2.8} />
                ) : null}
              </View>
              <Text style={[styles.agreeText, { color: colors.foreground }]}>
                Saya menyetujui ruang lingkup, durasi pengerjaan, dan ketentuan revisi jasa ini.
              </Text>
            </Pressable>
          </View>
        )}

        {/* 5. Rincian Harga Minimalis (terbuka & bersih tanpa kotak bertumpuk) */}
        <View style={[styles.summaryList, { borderTopColor: colors.border }]}>
          <View style={styles.sumRow}>
            <Text style={[styles.sumKey, { color: colors.mutedForeground }]}>
              {isProduct ? `Subtotal (${quantity} unit)` : "Harga jasa"}
            </Text>
            <Text style={[styles.sumVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
              {formatIDR(estimatedTotal)}
            </Text>
          </View>

          {creditWillApply && estimatedCreditUsed > 0 ? (
            <View style={styles.sumRow}>
              <Text style={[styles.sumKey, { color: accentTeal }]}>Potongan Saldo Ebrystore</Text>
              <Text style={[styles.sumVal, TYPOGRAPHY.tabular, { color: accentTeal }]}>
                -{formatIDR(estimatedCreditUsed)}
              </Text>
            </View>
          ) : null}

          <View style={styles.sumRow}>
            <Text style={[styles.sumKey, { color: colors.mutedForeground }]}>Biaya layanan</Text>
            <Text style={[styles.sumKey, { color: colors.mutedForeground }]}>Dihitung server</Text>
          </View>
        </View>
      </ScrollView>

      {/* Sticky Frosted Checkout Bar: Total Bayar selalu terlihat sejajar tombol utama */}
      <View style={[styles.footer, footerGlass, { borderTopColor: colors.border }]}>
        <View style={styles.footerBarRow}>
          <View style={styles.footerTotalCol}>
            <Text style={[styles.footerTotalLabel, { color: colors.mutedForeground }]}>
              {creditCoversAll ? "Total via Saldo" : "Total bayar"}
            </Text>
            <Text
              style={[styles.footerTotalVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
              numberOfLines={1}
            >
              {formatIDR(payAmountDisplay)}
            </Text>
          </View>

          <View style={styles.footerCtaGroup}>
            {isProduct ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tambah ke keranjang"
                disabled={cannotCheckout}
                onPress={handleAddToCart}
                style={({ pressed }) => [
                  styles.cartBtn,
                  {
                    backgroundColor: surfaceBg,
                    borderColor: colors.border,
                    opacity: cannotCheckout ? 0.42 : pressed ? 0.78 : 1,
                  },
                ]}
              >
                <ShoppingCart size={18} color={colors.foreground} strokeWidth={2.1} />
              </Pressable>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityState={{
                disabled: cannotCheckout || checkoutMut.isPending,
                busy: checkoutMut.isPending,
              }}
              disabled={cannotCheckout || checkoutMut.isPending}
              onPress={() => {
                unlockWebAudio();
                hapticLight();
                checkoutMut.mutate();
              }}
              style={({ pressed }) => [
                styles.primaryBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: cannotCheckout || checkoutMut.isPending ? 0.45 : pressed ? 0.88 : 1,
                  transform: [{ scale: pressed && !cannotCheckout ? 0.985 : 1 }],
                },
              ]}
            >
              {checkoutMut.isPending ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : (
                <Text
                  style={[styles.primaryBtnLabel, { color: colors.primaryForeground }]}
                  numberOfLines={1}
                >
                  {ctaPrimaryLabel}
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bodyWrap: { flexShrink: 1 },
  scroll: { flexShrink: 1 },
  pressed: { opacity: 0.76, transform: [{ scale: 0.98 }] },
  customHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: SPACING.block,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 18.5,
    letterSpacing: -0.35,
  },
  headerSubtitle: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  closeCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetContent: {
    paddingHorizontal: SPACING.block,
    paddingTop: 14,
    paddingBottom: 16,
    gap: 16,
  },
  heroCard: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    padding: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  thumbBox: {
    width: 68,
    height: 68,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    flexShrink: 0,
  },
  thumbImg: { width: "100%", height: "100%" },
  heroMeta: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  itemName: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
    lineHeight: 19,
  },
  heroBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  priceGroup: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
    flexShrink: 1,
  },
  priceMain: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    letterSpacing: -0.3,
  },
  priceOrig: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    textDecorationLine: "line-through",
  },
  stepperPill: {
    height: 32,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 3,
    gap: 2,
  },
  stepHit: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  qtyValue: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
    minWidth: 20,
    textAlign: "center",
  },
  sectionBlock: {
    gap: 9,
  },
  sectionHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionHeading: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  topupPillBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  topupPillText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11.5,
  },
  variantGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  variantChip: {
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 102,
    minHeight: 44,
    justifyContent: "center",
    gap: 2,
  },
  variantTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  methodGrid: {
    flexDirection: "row",
    gap: 10,
  },
  methodCard: {
    flex: 1,
    borderRadius: 15,
    padding: 12,
    gap: 3,
  },
  methodCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  methodIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  selectedCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  methodCardTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
  methodCardBal: {
    fontFamily: FONTS.displayBold,
    fontSize: 13.5,
    letterSpacing: -0.2,
  },
  methodCardSub: {
    fontFamily: FONTS.body,
    fontSize: 11,
  },
  noteTrigger: {
    minHeight: 42,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  noteTriggerText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  input: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 13,
    paddingHorizontal: 13,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  escrowStrip: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    padding: 12,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
  },
  escrowText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
    lineHeight: 18,
  },
  textArea: {
    minHeight: 88,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 13,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontFamily: FONTS.body,
    fontSize: 14,
    textAlignVertical: "top",
  },
  agreeRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    minHeight: 42,
    marginTop: 2,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.6,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  agreeText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  summaryList: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    gap: 6,
  },
  sumRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sumKey: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  sumVal: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.block,
    paddingTop: 12,
    paddingBottom: 10,
  },
  footerBarRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  footerTotalCol: {
    flexShrink: 1,
    minWidth: 100,
    gap: 1,
  },
  footerTotalLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
  },
  footerTotalVal: {
    fontFamily: FONTS.displayBold,
    fontSize: 18.5,
    letterSpacing: -0.35,
  },
  footerCtaGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cartBtn: {
    width: 46,
    height: 46,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtn: {
    minWidth: 148,
    height: 46,
    borderRadius: 13,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnLabel: {
    fontFamily: FONTS.displayBold,
    fontSize: 14.5,
  },
});
