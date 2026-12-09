import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { create } from "zustand";
import {
  BadgeCheck,
  Briefcase,
  Check,
  Minus,
  Package,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingCart,
  Store,
  Wallet,
  X,
  Zap,
} from "lucide-react-native";
import {
  formatIDR,
  priceDetails,
  toSafeUiErrorMessage,
  type ProductVariantDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { useSessionStore } from "../store/sessionStore";
import { useCartStore } from "../store/cartStore";
import { openTopupSheet } from "./TopupBottomSheet";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  flashCheckPill,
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
 * Host Bottom-Sheet Checkout native (selaras 1:1 dengan alur checkout Website):
 * 1. Konfirmasi item, variasi, jumlah, catatan/brief, & toggle Pakai Saldo MyPay (penuh atau parsial)
 * 2. Pembayaran (langsung lunas via MyPay -> Struk + Checklist, atau QRIS/Transfer di detail pesanan)
 * 3. Struk Digital Resmi & Akses Produk.
 */
export function QuickCheckoutSheetHost() {
  const target = useQuickCheckoutStore((s) => s.target);
  const close = useQuickCheckoutStore((s) => s.close);

  return (
    <Modal
      visible={Boolean(target)}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.overlay}
      >
        <Pressable
          accessibilityLabel="Tutup panel checkout"
          onPress={close}
          style={styles.backdrop}
        />
        {target ? (
          <QuickCheckoutBody
            key={`${target.kind}:${target.id}`}
            target={target}
            onClose={close}
          />
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function QuickCheckoutBody({
  target,
  onClose,
}: {
  target: QuickCheckoutTarget;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const addItem = useCartStore((s) => s.addItem);
  const removeItem = useCartStore((s) => s.removeItem);

  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    target.kind === "product" ? (target.initialVariantId ?? null) : null,
  );
  const [quantity, setQuantity] = useState(
    target.kind === "product" && target.initialQuantity ? Math.max(1, target.initialQuantity) : 1,
  );
  const [buyerNote, setBuyerNote] = useState("");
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
      setSelectedVariantId(variants[0].id);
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

  // Idempotency key stabil per konfigurasi checkout agar retry jaringan tidak menciptakan order ganda
  const idempotencyKeyRef = useRef<string | null>(null);
  useEffect(() => {
    idempotencyKeyRef.current = null;
  }, [target.kind, target.id, activeVariant?.id, quantity, buyerNote, requirements]);

  const checkoutMut = useMutation({
    mutationFn: async () => {
      if (!userId) {
        onClose();
        router.push("/(auth)/login");
        return null;
      }

      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = `qco-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
      }
      const idempotencyKey = idempotencyKeyRef.current;
      const pillId = startActionPill(
        creditCoversAll ? "Memproses pembayaran Saldo MyPay..." : "Membuat pesanan...",
      );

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

          // Bersihkan item yang sama dari keranjang persis seperti Website (`removeFromCart`)
          removeItem(`${target.id}::${activeVariant?.id ?? "base"}`);

          let settled = false;
          if (creditWillApply) {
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
          return { kind: "product" as const, orderId: created.order_id, settled, pillId };
        }

        const cleanReq = requirements.trim();
        if (cleanReq.length < 10) {
          throw new Error("Tuliskan kebutuhan pengerjaan minimal 10 karakter.");
        }
        if (!agreementAccepted) {
          throw new Error("Centang persetujuan ruang lingkup & ketentuan jasa terlebih dahulu.");
        }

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
        return { kind: "service" as const, orderId: createdSvc.order_id, settled, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-service-orders"] });
      completeActionPill(
        res.pillId,
        res.settled ? "Pembayaran berhasil" : "Pesanan dibuat · lanjut bayar",
      );
      onClose();
      if (res.settled) {
        router.push(`/order/${res.orderId}?justPaid=1` as never);
      } else {
        router.push(`/order/${res.orderId}${qrisAvailable ? "?autostartQris=1" : ""}` as never);
      }
    },
    onError: (err) => {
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
    onClose();
    flashCheckPill("Masuk keranjang", {
      loadingLabel: "Menambahkan ke keranjang...",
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

  return (
    <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.handleWrap}>
        <View style={[styles.handleBar, { backgroundColor: colors.border }]} />
      </View>

      {/* Header + 3-Tahap Checkout ala Website */}
      <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
        <View style={{ gap: 2, flex: 1 }}>
          <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
            {isProduct ? "Checkout Produk Digital" : "Checkout Jasa Ber-Escrow"}
          </Text>
          <View style={styles.stepRow}>
            <Text style={[styles.stepActive, { color: colors.foreground }]}>1. Konfirmasi</Text>
            <Text style={{ color: colors.border, fontSize: 11 }}>·</Text>
            <Text style={[styles.stepMuted, { color: colors.mutedForeground }]}>2. Pembayaran</Text>
            <Text style={{ color: colors.border, fontSize: 11 }}>·</Text>
            <Text style={[styles.stepMuted, { color: colors.mutedForeground }]}>3. Struk & Akses</Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tutup"
          onPress={onClose}
          style={[styles.closeBtn, { backgroundColor: colors.surface }]}
        >
          <X size={17} color={colors.foreground} />
        </Pressable>
      </View>

      <ScrollView
        style={{ maxHeight: 480 }}
        contentContainerStyle={styles.sheetContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Ringkasan Item */}
        <View style={[styles.itemCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.thumbBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {thumbUrl ? (
              <Image source={{ uri: thumbUrl }} style={styles.thumbImg} contentFit="cover" />
            ) : isProduct ? (
              <Package size={22} color={colors.mutedForeground} />
            ) : (
              <Briefcase size={22} color={colors.mutedForeground} />
            )}
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <View style={styles.storeRow}>
              <Store size={11.5} color={colors.mutedForeground} />
              <Text style={[styles.storeText, { color: colors.mutedForeground }]} numberOfLines={1}>
                {storeName}
              </Text>
            </View>
            <Text style={[styles.itemName, { color: colors.foreground }]} numberOfLines={2}>
              {target.name}
            </Text>
            <View style={styles.priceRow}>
              <Text style={[styles.priceMain, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                {formatIDR(unitPricing.effectivePrice)}
              </Text>
              {unitPricing.hasDiscount ? (
                <Text style={[styles.priceOrig, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                  {formatIDR(unitPricing.originalPrice)}
                </Text>
              ) : null}
            </View>
            <View style={styles.deliveryTagRow}>
              <Zap size={11} color="#16A34A" />
              <Text style={styles.deliveryTagText}>
                {!isProduct
                  ? "Dilindungi Escrow Rekber"
                  : isSupplier
                    ? "Diproses otomatis setelah bayar"
                    : "Akses instan setelah bayar"}
              </Text>
            </View>
          </View>
        </View>

        {/* Pilihan Varian Produk */}
        {isProduct && variants.length > 0 ? (
          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Pilih variasi</Text>
            <View style={styles.variantGrid}>
              {variants.map((v) => {
                const active = v.id === activeVariant?.id;
                const vp = priceDetails(v.price, v.discountPrice);
                return (
                  <Pressable
                    key={v.id}
                    onPress={() => {
                      setSelectedVariantId(v.id);
                    }}
                    style={[
                      styles.variantChip,
                      {
                        backgroundColor: active ? colors.primary : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontFamily: active ? FONTS.bodyBold : FONTS.bodyMedium,
                        fontSize: 12.5,
                        color: active ? colors.primaryForeground : colors.foreground,
                      }}
                    >
                      {v.name}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.tabular,
                        {
                          fontFamily: FONTS.body,
                          fontSize: 11.5,
                          color: active ? colors.primaryForeground : colors.mutedForeground,
                          opacity: active ? 0.85 : 1,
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

        {/* Stepper Jumlah Pembelian */}
        {isProduct ? (
          <View style={[styles.qtyBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Jumlah unit</Text>
              <Text style={[styles.qtyHint, { color: colors.mutedForeground }]}>
                {maxQty === 1
                  ? "Produk kode/file unik dibatasi 1 unit per pesanan"
                  : "Maksimal 10 unit per pesanan"}
              </Text>
            </View>
            <View style={styles.stepper}>
              <Pressable
                disabled={quantity <= 1}
                onPress={() => {
                  setQuantity((q) => Math.max(1, q - 1));
                }}
                style={[
                  styles.stepBtn,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: quantity <= 1 ? 0.4 : 1,
                  },
                ]}
              >
                <Minus size={14} color={colors.foreground} />
              </Pressable>
              <Text style={[styles.qtyValue, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                {quantity}
              </Text>
              <Pressable
                disabled={quantity >= maxQty}
                onPress={() => {
                  setQuantity((q) => Math.min(maxQty, q + 1));
                }}
                style={[
                  styles.stepBtn,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: quantity >= maxQty ? 0.4 : 1,
                  },
                ]}
              >
                <Plus size={14} color={colors.foreground} />
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Catatan / Brief Jasa */}
        {isProduct ? (
          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
              Catatan untuk penjual (opsional)
            </Text>
            <TextInput
              value={buyerNote}
              onChangeText={setBuyerNote}
              maxLength={500}
              placeholder="Contoh: email akun atau catatan tambahan..."
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                {
                  color: colors.foreground,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            />
          </View>
        ) : (
          <>
            <View style={[styles.escrowNote, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <ShieldCheck size={16} color={colors.foreground} />
              <Text style={[styles.escrowText, { color: colors.foreground }]}>
                Estimasi {serviceQ.data?.durationDays ?? target.durationDays ?? 3} hari kerja ·{" "}
                {serviceQ.data?.revisionLimit ?? target.revisionLimit ?? 1}x revisi · Dana aman di
                Rekber hingga hasil diterima.
              </Text>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
                Brief kebutuhan pengerjaan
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
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              />
            </View>

            <Pressable onPress={() => setAgreementAccepted((v) => !v)} style={styles.agreeRow}>
              <View
                style={[
                  styles.checkbox,
                  {
                    backgroundColor: agreementAccepted ? colors.primary : colors.card,
                    borderColor: agreementAccepted ? colors.primary : colors.border,
                  },
                ]}
              >
                {agreementAccepted ? <Check size={13} color={colors.primaryForeground} /> : null}
              </View>
              <Text style={[styles.agreeText, { color: colors.foreground }]}>
                Saya menyetujui ruang lingkup, durasi pengerjaan, dan ketentuan revisi jasa ini.
              </Text>
            </Pressable>
          </>
        )}

        {/* Opsi Pakai Saldo MyPay (1:1 Website CreditUseOption: Penuh atau Parsial) */}
        {userId ? (
          <View
            style={[
              styles.walletCard,
              {
                backgroundColor: colors.surface,
                borderColor: creditWillApply ? colors.foreground : colors.border,
              },
            ]}
          >
            <View style={styles.walletTop}>
              <View style={[styles.walletIconBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Wallet size={16} color={colors.foreground} />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[styles.walletTitle, { color: colors.foreground }]}>
                  Pakai Saldo MyPay
                </Text>
                <Text style={[styles.walletSub, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                  Tersedia {formatIDR(balance)}
                  {canUseCreditHere && creditWillApply
                    ? creditCoversAll
                      ? " · melunasi penuh"
                      : ` · potong ${formatIDR(estimatedCreditUsed)}`
                    : balance > 0 && !canUseCreditHere
                      ? ` · sisa QRIS min. ${formatIDR(minQrisRemainder)}`
                      : ""}
                </Text>
              </View>
              {canUseCreditHere ? (
                <Switch
                  value={useCredit}
                  onValueChange={(v) => {
                    setUseCredit(v);
                  }}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={colors.card}
                />
              ) : (
                <Pressable
                  onPress={() => {
                    onClose();
                    openTopupSheet();
                  }}
                  style={[styles.topupMiniBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={[styles.topupMiniText, { color: colors.primaryForeground }]}>
                    + Isi Saldo
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        ) : null}

        {/* Ringkasan Pesanan (1:1 Website) */}
        <View style={[styles.summaryBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.sumRow}>
            <Text style={[styles.sumKey, { color: colors.mutedForeground }]}>
              Harga satuan x {quantity}
            </Text>
            <Text style={[styles.sumVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
              {formatIDR(estimatedTotal)}
            </Text>
          </View>
          {creditWillApply && estimatedCreditUsed > 0 ? (
            <View style={styles.sumRow}>
              <Text style={[styles.sumKey, { color: "#16A34A" }]}>Potongan Saldo MyPay</Text>
              <Text style={[styles.sumVal, TYPOGRAPHY.tabular, { color: "#16A34A" }]}>
                -{formatIDR(estimatedCreditUsed)}
              </Text>
            </View>
          ) : null}
          <View style={styles.sumRow}>
            <Text style={[styles.sumKey, { color: colors.mutedForeground }]}>Biaya layanan</Text>
            <Text style={[styles.sumKey, { color: colors.mutedForeground }]}>Dihitung server</Text>
          </View>
          <View style={[styles.sumDivider, { backgroundColor: colors.border }]} />
          <View style={styles.sumRow}>
            <Text style={[styles.sumTotalKey, { color: colors.foreground }]}>
              {creditCoversAll ? "Dibayar via MyPay" : "Perkiraan bayar"}
            </Text>
            <Text style={[styles.sumTotalVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
              {formatIDR(creditCoversAll ? estimatedTotal : estimatedRemaining)}
            </Text>
          </View>
        </View>

        <View style={styles.trustRow}>
          <BadgeCheck size={13} color={colors.mutedForeground} />
          <Text style={[styles.trustText, { color: colors.mutedForeground }]}>
            Harga final & stok diverifikasi server · Struk digital resmi otomatis diterbitkan.
          </Text>
        </View>
      </ScrollView>

      {/* Footer Aksi */}
      <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
        <View style={styles.actionRow}>
          {isProduct ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Tambah ke keranjang"
              disabled={cannotCheckout}
              onPress={handleAddToCart}
              style={[
                styles.cartBtn,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: cannotCheckout ? 0.45 : 1,
                },
              ]}
            >
              <ShoppingCart size={18} color={colors.foreground} />
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            disabled={cannotCheckout || checkoutMut.isPending}
            onPress={() => checkoutMut.mutate()}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: colors.primary,
                opacity: cannotCheckout || checkoutMut.isPending ? 0.45 : pressed ? 0.88 : 1,
              },
            ]}
          >
            {checkoutMut.isPending ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <>
                {!cannotCheckout && userId ? (
                  creditCoversAll ? (
                    <Wallet size={16} color={colors.primaryForeground} />
                  ) : (
                    <QrCode size={16} color={colors.primaryForeground} />
                  )
                ) : null}
                <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
                  {isOwnProduct
                    ? "Produk Toko Sendiri"
                    : fileUnavailable
                      ? "Berkas belum tersedia"
                      : productSoldOut
                        ? isSupplier
                          ? "Belum bisa dipesan"
                          : "Stok habis"
                        : !userId
                          ? "Masuk & Checkout"
                          : creditCoversAll
                            ? `Bayar Instan · ${formatIDR(estimatedTotal)}`
                            : `Lanjut Pembayaran · ${formatIDR(estimatedRemaining)}`}
                </Text>
              </>
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0, 0, 0, 0.56)",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  handleWrap: { alignItems: "center", paddingTop: 10, paddingBottom: 4 },
  handleBar: { width: 38, height: 4, borderRadius: 99 },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.block,
    paddingTop: 6,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  sheetTitle: { fontFamily: FONTS.displayBold, fontSize: 16.5, letterSpacing: -0.2 },
  stepRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  stepActive: { fontFamily: FONTS.bodyBold, fontSize: 11.5 },
  stepMuted: { fontFamily: FONTS.bodyMedium, fontSize: 11.5 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetContent: {
    padding: SPACING.block,
    gap: 14,
    paddingBottom: 20,
  },
  itemCard: {
    flexDirection: "row",
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  thumbBox: {
    width: 66,
    height: 66,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  thumbImg: { width: "100%", height: "100%" },
  storeRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  storeText: { fontFamily: FONTS.bodyMedium, fontSize: 11.5 },
  itemName: { fontFamily: FONTS.displayBold, fontSize: 14.5, lineHeight: 19.5 },
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: 6, marginTop: 1 },
  priceMain: { fontFamily: FONTS.displayBold, fontSize: 16.5 },
  priceOrig: { fontFamily: FONTS.body, fontSize: 12, textDecorationLine: "line-through" },
  deliveryTagRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  deliveryTagText: { fontFamily: FONTS.bodySemi, fontSize: 11.5, color: "#16A34A" },
  fieldGroup: { gap: 7 },
  fieldLabel: { fontFamily: FONTS.bodyBold, fontSize: 13 },
  variantGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  variantChip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 100,
    gap: 1,
  },
  qtyBar: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  qtyHint: { fontFamily: FONTS.body, fontSize: 11.5, marginTop: 1 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 8 },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  qtyValue: { fontFamily: FONTS.bodyBold, fontSize: 15, minWidth: 22, textAlign: "center" },
  input: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 13,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  escrowNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  escrowText: { flex: 1, fontFamily: FONTS.bodyMedium, fontSize: 12.5, lineHeight: 18 },
  textArea: {
    minHeight: 88,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: FONTS.body,
    fontSize: 14,
    textAlignVertical: "top",
  },
  agreeRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  agreeText: { flex: 1, fontFamily: FONTS.body, fontSize: 12.5, lineHeight: 18 },
  walletCard: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  walletTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  walletIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  walletTitle: { fontFamily: FONTS.bodyBold, fontSize: 13.5 },
  walletSub: { fontFamily: FONTS.body, fontSize: 12 },
  topupMiniBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
  },
  topupMiniText: { fontFamily: FONTS.bodyBold, fontSize: 12 },
  summaryBox: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 13,
    gap: 7,
  },
  sumRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  sumKey: { fontFamily: FONTS.body, fontSize: 12.5 },
  sumVal: { fontFamily: FONTS.bodySemi, fontSize: 13 },
  sumDivider: { height: StyleSheet.hairlineWidth, marginVertical: 2 },
  sumTotalKey: { fontFamily: FONTS.displayBold, fontSize: 14 },
  sumTotalVal: { fontFamily: FONTS.displayBold, fontSize: 16.5 },
  trustRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  trustText: { flex: 1, fontFamily: FONTS.body, fontSize: 11.5, lineHeight: 16 },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.block,
    paddingTop: 12,
    paddingBottom: 22,
  },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  cartBtn: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryBtnText: { fontFamily: FONTS.bodyBold, fontSize: 14.5 },
});
