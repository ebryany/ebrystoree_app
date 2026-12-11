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
  ArrowRight,
  Briefcase,
  Check,
  Lock,
  MessageSquareText,
  Minus,
  Package,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingCart,
  Store,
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
        appAlert("Pesanan Sebelumnya Masih Aktif", msg, [
          { text: "Tutup", style: "cancel" },
          {
            text: "Lihat Pesanan",
            onPress: () => {
              onClose();
              router.push("/(buyer)/orders");
            },
          },
        ]);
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
  const surfaceBg = isDark ? "#181A20" : "#F6F7F9";
  const recessedBg = isDark ? "#13151A" : "#F8F9FB";
  const iconOrbBg = isDark ? "rgba(255,255,255,0.08)" : "#ECEEF2";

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
            : "Lanjut QRIS";

  return (
    <View style={styles.bodyWrap}>
      {/* Bespoke Editorial Checkout Header */}
      <View style={[styles.customHeader, { borderBottomColor: colors.border }]}>
        <View style={styles.headerLeft}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>
            {isProduct ? "Checkout" : "Pesan Jasa"}
          </Text>
          <View style={[styles.secureChip, { backgroundColor: surfaceBg }]}>
            <Lock size={10.5} color={colors.mutedForeground} strokeWidth={2.4} />
            <Text style={[styles.secureChipText, { color: colors.mutedForeground }]}>
              {isProduct ? "Instan" : "Escrow"}
            </Text>
          </View>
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
          <X size={17} color={colors.foreground} strokeWidth={2.3} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.sheetContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Unboxed Hero Produk + Inline Compact Stepper */}
        <View style={styles.heroRow}>
          <View
            style={[
              styles.thumbBox,
              { backgroundColor: surfaceBg, borderColor: colors.border },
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
            <View style={styles.storeLockup}>
              <Store size={11.5} color={colors.mutedForeground} />
              <Text style={[styles.storeText, { color: colors.mutedForeground }]} numberOfLines={1}>
                {storeName}
              </Text>
              <Text style={[styles.storeDot, { color: colors.mutedForeground }]}>·</Text>
              <Text style={[styles.storeSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                {!isProduct ? "Rekber aktif" : isSupplier ? "Otomatis" : "Akses instan"}
              </Text>
            </View>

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

              {/* Inline Pill Stepper untuk Produk */}
              {isProduct ? (
                <View
                  style={[
                    styles.stepperPill,
                    { backgroundColor: surfaceBg, borderColor: colors.border },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Kurangi jumlah"
                    disabled={quantity <= 1}
                    onPress={() => {
                      hapticTick();
                      setQuantity((q) => Math.max(1, q - 1));
                    }}
                    style={[styles.stepHit, { opacity: quantity <= 1 ? 0.35 : 1 }]}
                  >
                    <Minus size={13} color={colors.foreground} strokeWidth={2.4} />
                  </Pressable>
                  <Text style={[styles.qtyValue, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                    {quantity}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Tambah jumlah"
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
                    <Plus size={13} color={colors.foreground} strokeWidth={2.4} />
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {/* 2. Pilihan Variasi Monokrom */}
        {isProduct && variants.length > 0 ? (
          <View style={styles.sectionBlock}>
            <Text style={[styles.kicker, { color: colors.mutedForeground }]}>VARIASI</Text>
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
                        backgroundColor: active ? colors.primary : surfaceBg,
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
                          opacity: active ? 0.82 : 1,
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

        {/* 3. Pemilih Metode Pembayaran (Apple Pay / Stripe Radio Group) */}
        {userId ? (
          <View style={styles.sectionBlock}>
            <View style={styles.kickerRow}>
              <Text style={[styles.kicker, { color: colors.mutedForeground }]}>PEMBAYARAN</Text>
              {balance < estimatedTotal ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Isi saldo Ebrystore"
                  onPress={() => {
                    hapticTick();
                    onClose();
                    openTopupSheet();
                  }}
                  hitSlop={6}
                  style={({ pressed }) => [styles.topupTextBtn, pressed && styles.pressed]}
                >
                  <Text style={[styles.topupTextLbl, { color: colors.foreground }]}>+ Isi Saldo</Text>
                </Pressable>
              ) : null}
            </View>

            <View
              style={[
                styles.methodGroup,
                { backgroundColor: recessedBg, borderColor: colors.border },
              ]}
            >
              {/* Opsi 1: Saldo Ebrystore (Penuh / Parsial) */}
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
                  styles.methodRow,
                  !canUseCreditHere && { opacity: 0.56 },
                  pressed && canUseCreditHere && { opacity: 0.8 },
                ]}
              >
                <View
                  style={[
                    styles.methodIconCircle,
                    {
                      backgroundColor: creditWillApply ? colors.primary : iconOrbBg,
                    },
                  ]}
                >
                  <Wallet
                    size={16.5}
                    color={creditWillApply ? colors.primaryForeground : colors.foreground}
                    strokeWidth={2.1}
                  />
                </View>

                <View style={styles.methodCopy}>
                  <Text style={[styles.methodTitle, { color: colors.foreground }]}>
                    Saldo Ebrystore
                  </Text>
                  <Text
                    style={[styles.methodSub, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
                    numberOfLines={1}
                  >
                    Tersedia {formatIDR(balance)}
                    {canUseCreditHere
                      ? balance >= estimatedTotal
                        ? " · Lunas otomatis"
                        : ` · Potong ${formatIDR(maxUsableCredit)} + QRIS`
                      : balance <= 0
                        ? " · Isi saldo untuk bayar instan"
                        : ` · Sisa QRIS min. ${formatIDR(minQrisRemainder)}`}
                  </Text>
                </View>

                <View
                  style={[
                    styles.radioOuter,
                    { borderColor: creditWillApply ? colors.foreground : colors.borderStrong },
                  ]}
                >
                  {creditWillApply ? (
                    <View style={[styles.radioInner, { backgroundColor: colors.foreground }]} />
                  ) : null}
                </View>
              </Pressable>

              <View style={[styles.methodHairline, { backgroundColor: colors.border }]} />

              {/* Opsi 2: QRIS & Transfer */}
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: !creditWillApply }}
                onPress={() => {
                  hapticTick();
                  setUseCredit(false);
                }}
                style={({ pressed }) => [styles.methodRow, pressed && { opacity: 0.8 }]}
              >
                <View
                  style={[
                    styles.methodIconCircle,
                    {
                      backgroundColor: !creditWillApply ? colors.primary : iconOrbBg,
                    },
                  ]}
                >
                  <QrCode
                    size={16.5}
                    color={!creditWillApply ? colors.primaryForeground : colors.foreground}
                    strokeWidth={2.1}
                  />
                </View>

                <View style={styles.methodCopy}>
                  <Text style={[styles.methodTitle, { color: colors.foreground }]}>
                    QRIS &amp; Transfer
                  </Text>
                  <Text style={[styles.methodSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                    Semua e-wallet &amp; mobile banking · Verifikasi otomatis
                  </Text>
                </View>

                <View
                  style={[
                    styles.radioOuter,
                    { borderColor: !creditWillApply ? colors.foreground : colors.borderStrong },
                  ]}
                >
                  {!creditWillApply ? (
                    <View style={[styles.radioInner, { backgroundColor: colors.foreground }]} />
                  ) : null}
                </View>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* 4. Catatan Opsional (Produk) / Brief & Persetujuan (Jasa) */}
        {isProduct ? (
          noteOpen || buyerNote.length > 0 ? (
            <View style={styles.sectionBlock}>
              <Text style={[styles.kicker, { color: colors.mutedForeground }]}>
                CATATAN PENJUAL (OPSIONAL)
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
                { borderColor: colors.border },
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
                { backgroundColor: recessedBg, borderColor: colors.border },
              ]}
            >
              <ShieldCheck size={15.5} color={colors.foreground} />
              <Text style={[styles.escrowText, { color: colors.foreground }]}>
                Estimasi {serviceQ.data?.durationDays ?? target.durationDays ?? 3} hari ·{" "}
                {serviceQ.data?.revisionLimit ?? target.revisionLimit ?? 1}x revisi · Dana ditahan
                aman di Rekber hingga selesai.
              </Text>
            </View>

            <Text style={[styles.kicker, { color: colors.mutedForeground, marginTop: 4 }]}>
              BRIEF PENGERJAAN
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

        {/* 5. Ringkasan Struk Bersih */}
        <View
          style={[
            styles.receiptBox,
            { backgroundColor: recessedBg, borderColor: colors.border },
          ]}
        >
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
              <Text style={[styles.sumKey, { color: colors.successText }]}>Potongan Saldo</Text>
              <Text style={[styles.sumVal, TYPOGRAPHY.tabular, { color: colors.successText }]}>
                -{formatIDR(estimatedCreditUsed)}
              </Text>
            </View>
          ) : null}

          <View style={styles.sumRow}>
            <Text style={[styles.sumKey, { color: colors.mutedForeground }]}>Biaya layanan</Text>
            <Text style={[styles.sumKey, { color: colors.mutedForeground }]}>Dihitung server</Text>
          </View>

          <View style={[styles.dashedDivider, { borderTopColor: colors.borderStrong }]} />

          <View style={styles.sumRow}>
            <Text style={[styles.sumTotalKey, { color: colors.foreground }]}>
              {creditCoversAll ? "Total via Saldo" : "Total bayar"}
            </Text>
            <Text style={[styles.sumTotalVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
              {formatIDR(payAmountDisplay)}
            </Text>
          </View>
        </View>
      </ScrollView>

      {/* Sticky Frosted Glass Checkout Dock */}
      <View style={[styles.footer, footerGlass, { borderTopColor: colors.border }]}>
        <View style={styles.actionRow}>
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
              <ShoppingCart size={18.5} color={colors.foreground} strokeWidth={2.1} />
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
                opacity: cannotCheckout || checkoutMut.isPending ? 0.45 : pressed ? 0.9 : 1,
                transform: [{ scale: pressed && !cannotCheckout ? 0.985 : 1 }],
              },
            ]}
          >
            {checkoutMut.isPending ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <>
                <Text style={[styles.primaryBtnLabel, { color: colors.primaryForeground }]}>
                  {ctaPrimaryLabel}
                </Text>
                {!cannotCheckout ? (
                  <View style={styles.primaryBtnRight}>
                    <Text
                      style={[
                        styles.primaryBtnPrice,
                        TYPOGRAPHY.tabular,
                        { color: colors.primaryForeground },
                      ]}
                    >
                      {formatIDR(payAmountDisplay)}
                    </Text>
                    <ArrowRight size={17} color={colors.primaryForeground} strokeWidth={2.4} />
                  </View>
                ) : null}
              </>
            )}
          </Pressable>
        </View>

        <View style={styles.footerTrustRow}>
          <ShieldCheck size={12} color={colors.mutedForeground} />
          <Text style={[styles.footerTrustText, { color: colors.mutedForeground }]}>
            Harga &amp; stok diverifikasi server · Struk resmi otomatis
          </Text>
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
    paddingHorizontal: SPACING.block,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
    letterSpacing: -0.35,
  },
  secureChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: RADIUS.full,
  },
  secureChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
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
    paddingTop: 16,
    paddingBottom: 18,
    gap: 16,
  },
  heroRow: {
    flexDirection: "row",
    gap: 13,
    alignItems: "flex-start",
  },
  thumbBox: {
    width: 74,
    height: 74,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  thumbImg: { width: "100%", height: "100%" },
  heroMeta: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  storeLockup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  storeText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
    flexShrink: 1,
  },
  storeDot: { fontSize: 11.5 },
  storeSub: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  itemName: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  heroBottomRow: {
    marginTop: 4,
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
    fontSize: 18,
    letterSpacing: -0.3,
  },
  priceOrig: {
    fontFamily: FONTS.body,
    fontSize: 12,
    textDecorationLine: "line-through",
  },
  stepperPill: {
    height: 34,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 3,
    gap: 4,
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
    fontSize: 13.5,
    minWidth: 20,
    textAlign: "center",
  },
  sectionBlock: {
    gap: 8,
  },
  kickerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  kicker: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
    letterSpacing: 0.7,
  },
  topupTextBtn: {
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  topupTextLbl: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  variantGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  variantChip: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 9,
    minWidth: 102,
    minHeight: 46,
    justifyContent: "center",
    gap: 2,
  },
  variantTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  methodGroup: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  methodRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  methodHairline: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 61,
  },
  methodIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  methodCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1.5,
  },
  methodTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  methodSub: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.8,
    alignItems: "center",
    justifyContent: "center",
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  noteTrigger: {
    minHeight: 42,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: "dashed",
    paddingHorizontal: 13,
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
    borderRadius: 14,
    paddingHorizontal: 13,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  escrowStrip: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 14,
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
    borderRadius: 14,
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
  receiptBox: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 7,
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
  dashedDivider: {
    borderTopWidth: 1,
    borderStyle: "dashed",
    marginVertical: 3,
  },
  sumTotalKey: {
    fontFamily: FONTS.displayBold,
    fontSize: 14.5,
  },
  sumTotalVal: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
    letterSpacing: -0.3,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.block,
    paddingTop: 12,
    paddingBottom: 6,
    gap: 8,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  cartBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtn: {
    flex: 1,
    height: 52,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    gap: 10,
  },
  primaryBtnLabel: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
  },
  primaryBtnRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  primaryBtnPrice: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
  },
  footerTrustRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  footerTrustText: {
    fontFamily: FONTS.body,
    fontSize: 11,
  },
});
