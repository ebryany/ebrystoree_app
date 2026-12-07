import React, { useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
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
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { useSessionStore } from "../store/sessionStore";
import { useCartStore } from "../store/cartStore";
import { Button } from "./Button";
import { openTopupSheet } from "./TopupBottomSheet";
import { appAlert } from "./FeedbackHost";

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
 * Host Bottom-Sheet Quick Checkout native React Native:
 * Memungkinkan pembeli memilih varian, jumlah, brief jasa, lalu membayar instan
 * memakai Saldo MyPay atau QRIS tanpa meninggalkan posisi gulir di Katalog atau Teras.
 */
export function QuickCheckoutSheetHost() {
  const target = useQuickCheckoutStore((s) => s.target);
  const close = useQuickCheckoutStore((s) => s.close);

  return (
    <Modal
      visible={Boolean(target)}
      transparent
      animationType="slide"
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.overlay}
      >
        <Pressable
          accessibilityLabel="Tutup panel beli cepat"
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

  const paymentMethodsQ = useQuery({
    queryKey: ["payment-methods"],
    queryFn: async () => (await apiRequest<{ qris: boolean; manual: boolean }>("/v1/payments/methods")).data,
    enabled: Boolean(userId),
  });
  const qrisAvailable = paymentMethodsQ.data?.qris ?? true;

  const productQ = useQuery({
    queryKey: ["quick-checkout-product", isProduct ? target.slug : ""],
    queryFn: async () =>
      (
        await apiRequest<any>(
          `/v1/catalog/products/${encodeURIComponent(isProduct ? target.slug : "")}`,
          { auth: false },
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

  const deliveryMode = String(productQ.data?.deliveryMode ?? "file");
  const isUniqueStock = deliveryMode === "code" || deliveryMode === "unique";
  const isSupplier = typeof productQ.data?.supplierAvailable === "boolean";
  const productSoldOut =
    isProduct &&
    Boolean(productQ.data) &&
    (isSupplier
      ? !productQ.data.supplierAvailable
      : isUniqueStock && productQ.data.stockCount != null && Number(productQ.data.stockCount) < 1);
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

  const canPayWithMyPay = balance >= estimatedTotal && estimatedTotal > 0;

  const checkoutMut = useMutation({
    mutationFn: async (payMode: "mypay" | "qris") => {
      if (!userId) {
        onClose();
        router.push("/(auth)/login");
        return null;
      }

      const idempotencyKey = `qco-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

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

        if (payMode === "mypay") {
          await apiRequest("/v1/orders/pay-credit", {
            method: "POST",
            body: { orderId: created.order_id },
          });
        }
        return { kind: "product" as const, orderId: created.order_id, payMode };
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

      if (payMode === "mypay") {
        await apiRequest("/v1/orders/pay-credit", {
          method: "POST",
          body: { orderId: createdSvc.order_id },
        });
      }
      return { kind: "service" as const, orderId: createdSvc.order_id, payMode };
    },
    onSuccess: (res) => {
      if (!res) return;
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-service-orders"] });
      onClose();
      if (res.kind === "service") {
        router.push(
          res.payMode === "qris"
            ? `/order/${res.orderId}${qrisAvailable ? "?autostartQris=1" : ""}`
            : `/service-order/${res.orderId}`,
        );
      } else {
        router.push(
          res.payMode === "qris"
            ? `/order/${res.orderId}${qrisAvailable ? "?autostartQris=1" : ""}`
            : `/order/${res.orderId}`,
        );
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
        return;
      }
      appAlert("Checkout belum berhasil", msg);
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
    appAlert("Masuk Keranjang", `${target.name} ditambahkan ke keranjang belanja.`, [
      { text: "Lanjut Belanja", style: "cancel" },
      { text: "Lihat Keranjang", onPress: () => router.push("/cart") },
    ]);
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

      <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {isProduct ? "Beli Cepat" : "Pesan Jasa Ber-Escrow"}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tutup"
          onPress={onClose}
          style={styles.closeBtn}
        >
          <X size={20} color={colors.mutedForeground} />
        </Pressable>
      </View>

      <ScrollView
        style={{ maxHeight: 440 }}
        contentContainerStyle={styles.sheetContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* Ringkasan Item */}
        <View style={styles.itemSummary}>
          <View
            style={[
              styles.thumbBox,
              { backgroundColor: colors.surfaceSelected, borderColor: colors.border },
            ]}
          >
            {thumbUrl ? (
              <Image source={{ uri: thumbUrl }} style={styles.thumbImg} contentFit="cover" />
            ) : isProduct ? (
              <Package size={22} color={colors.primary} />
            ) : (
              <Briefcase size={22} color={colors.primary} />
            )}
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <View style={styles.storeRow}>
              <Store size={12} color={colors.primary} />
              <Text style={[styles.storeText, { color: colors.primary }]} numberOfLines={1}>
                {storeName}
              </Text>
            </View>
            <Text style={[styles.itemName, { color: colors.foreground }]} numberOfLines={2}>
              {target.name}
            </Text>
            <View style={styles.priceRow}>
              <Text style={[styles.priceMain, TYPOGRAPHY.tabular, { color: colors.price }]}>
                {formatIDR(unitPricing.effectivePrice)}
              </Text>
              {unitPricing.hasDiscount ? (
                <Text
                  style={[styles.priceOrig, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
                >
                  {formatIDR(unitPricing.originalPrice)}
                </Text>
              ) : null}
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
                    onPress={() => setSelectedVariantId(v.id)}
                    style={[
                      styles.variantChip,
                      {
                        backgroundColor: active ? colors.surfaceSelected : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
                        fontSize: 13,
                        color: active ? colors.primary : colors.foreground,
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
                          color: colors.mutedForeground,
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

        {/* Stepper Jumlah Pembelian atau Info Stok Kode */}
        {isProduct ? (
          <View style={[styles.qtyBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Jumlah unit</Text>
              {maxQty === 1 ? (
                <Text style={[styles.qtyHint, { color: colors.mutedForeground }]}>
                  Produk kode/file unik dibatasi 1 unit per pesanan
                </Text>
              ) : null}
            </View>
            <View style={styles.stepper}>
              <Pressable
                disabled={quantity <= 1}
                onPress={() => setQuantity((q) => Math.max(1, q - 1))}
                style={[
                  styles.stepBtn,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: quantity <= 1 ? 0.45 : 1,
                  },
                ]}
              >
                <Minus size={15} color={colors.foreground} />
              </Pressable>
              <Text style={[styles.qtyValue, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                {quantity}
              </Text>
              <Pressable
                disabled={quantity >= maxQty}
                onPress={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                style={[
                  styles.stepBtn,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: quantity >= maxQty ? 0.45 : 1,
                  },
                ]}
              >
                <Plus size={15} color={colors.foreground} />
              </Pressable>
            </View>
          </View>
        ) : null}

        {isProduct ? (
          <View style={styles.fieldGroup}>
            <Text style={[styles.fieldLabel, { color: colors.foreground }]}>
              Catatan pesanan (opsional)
            </Text>
            <TextInput
              value={buyerNote}
              onChangeText={setBuyerNote}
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
          /* Form Kebutuhan & Persetujuan Jasa */
          <>
            <View style={[styles.escrowNote, { backgroundColor: colors.surfaceSelected, borderColor: colors.border }]}>
              <ShieldCheck size={16} color={colors.primary} />
              <Text style={[styles.escrowText, { color: colors.foreground }]}>
                Estimasi {serviceQ.data?.durationDays ?? target.durationDays ?? 3} hari kerja ·{" "}
                {serviceQ.data?.revisionLimit ?? target.revisionLimit ?? 1}x revisi · Dana ditahan
                Rekber hingga hasil Anda terima.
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
                placeholder="Jelaskan detail pekerjaan, referensi, atau target hasil (minimal 10 karakter)..."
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

            <Pressable
              onPress={() => setAgreementAccepted((v) => !v)}
              style={styles.agreeRow}
            >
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

        {/* Kartu Saldo MyPay */}
        {userId ? (
          <View
            style={[
              styles.walletBox,
              {
                backgroundColor: canPayWithMyPay ? colors.surfaceSelected : colors.surface,
                borderColor: canPayWithMyPay ? colors.primary : colors.border,
              },
            ]}
          >
            <View style={styles.walletLeft}>
              <Wallet size={17} color={colors.primary} />
              <View>
                <Text style={[styles.walletLabel, { color: colors.mutedForeground }]}>
                  Saldo MyPay tersedia
                </Text>
                <Text style={[styles.walletAmount, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {formatIDR(balance)}
                </Text>
              </View>
            </View>
            {!canPayWithMyPay ? (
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
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      {/* Footer Aksi Pembayaran */}
      <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
        <View style={styles.totalRow}>
          <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>Estimasi total</Text>
          <Text style={[styles.totalValue, TYPOGRAPHY.tabular, { color: colors.price }]}>
            {formatIDR(estimatedTotal)}
          </Text>
        </View>

        <View style={styles.actionRow}>
          {isProduct ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Tambah ke keranjang"
              disabled={productSoldOut}
              onPress={handleAddToCart}
              style={[
                styles.cartBtn,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: productSoldOut ? 0.45 : 1,
                },
              ]}
            >
              <ShoppingCart size={18} color={colors.foreground} />
            </Pressable>
          ) : null}

          <Button
            label={qrisAvailable ? "QRIS" : "Bayar"}
            variant="outline"
            icon={<QrCode size={16} color={colors.foreground} />}
            disabled={productSoldOut}
            loading={checkoutMut.isPending}
            onPress={() => checkoutMut.mutate("qris")}
            style={{ flex: 1, borderRadius: RADIUS.panel }}
          />

          <Button
            label={
              productSoldOut
                ? isSupplier
                  ? "Belum bisa dipesan"
                  : "Stok habis"
                : !userId
                  ? "Masuk & Beli"
                  : canPayWithMyPay
                    ? "Bayar MyPay"
                    : "Checkout"
            }
            icon={
              !productSoldOut && userId && canPayWithMyPay ? (
                <Wallet size={16} color={colors.primaryForeground} />
              ) : undefined
            }
            disabled={productSoldOut}
            loading={checkoutMut.isPending}
            onPress={() => checkoutMut.mutate(userId && canPayWithMyPay ? "mypay" : "qris")}
            style={{ flex: 1.35, borderRadius: RADIUS.panel }}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(5, 12, 14, 0.52)",
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    overflow: "hidden",
  },
  handleWrap: {
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 4,
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: RADIUS.full,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
  },
  closeBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetContent: {
    padding: 18,
    gap: 14,
  },
  itemSummary: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
  },
  thumbBox: {
    width: 64,
    height: 64,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  thumbImg: {
    width: "100%",
    height: "100%",
  },
  storeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  storeText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  itemName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 15,
    lineHeight: 20,
  },
  priceRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
  },
  priceMain: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
  },
  priceOrig: {
    fontFamily: FONTS.body,
    fontSize: 12,
    textDecorationLine: "line-through",
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  variantGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  variantChip: {
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 2,
  },
  qtyBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 12,
  },
  qtyHint: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    marginTop: 2,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  qtyValue: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
    minWidth: 22,
    textAlign: "center",
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    paddingHorizontal: 12,
    fontFamily: FONTS.body,
    fontSize: 13.5,
  },
  textArea: {
    minHeight: 92,
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: FONTS.body,
    fontSize: 13.5,
    textAlignVertical: "top",
  },
  escrowNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    padding: 12,
  },
  escrowText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  agreeRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 2,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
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
  walletBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: RADIUS.panel,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  walletLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  walletLabel: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  walletAmount: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
  },
  topupMiniBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
  },
  topupMiniText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: SPACING.block + 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  totalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  totalLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
  },
  totalValue: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cartBtn: {
    width: 46,
    height: 46,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
