import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  Loader2,
  MessageCircle,
  Minus,
  Package,
  Plus,
  ShoppingCart,
  Store,
  Wallet,
  X,
  Zap,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { DigitalReceiptPanel } from "@/components/ebry/digital-receipt";
import { OrderReceiptTicket } from "@/components/ebry/order-receipt-ticket";
import { QrisPayment, type QrisProvider } from "@/components/ebry/qris-payment";
import { TopupPanel } from "@/components/ebry/topup-panel";
import { Button } from "@/components/ui/button";
import { addToCart, removeFromCart } from "@/lib/cart-store";
import { effectivePrice, formatRupiah } from "@/lib/format";
import { createProductInquiry, findMyStoreThread } from "@/lib/inquiries.functions";
import {
  applyCreditToOrder,
  createDigitalOrder,
  getMyCredit,
  getMyOrder,
  getProductDetail,
  type ProductVariant,
} from "@/lib/orders.functions";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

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
    }
  | {
      kind: "service";
      id: string;
      name: string;
      price: number;
      durationDays?: number | null;
      revisionLimit?: number | null;
      storeId?: string | null;
      storeName?: string | null;
    };

const QUICK_CHECKOUT_EVENT = "ebry:quick-checkout";
let mountedHostCount = 0;

/**
 * Open the Quick-Checkout Sheet in place without losing feed or chat scroll position.
 * Returns `false` if no QuickCheckoutHost is mounted on the current layout so callers
 * can fall back to standard route navigation.
 */
export function openQuickCheckout(target: QuickCheckoutTarget): boolean {
  if (typeof window === "undefined" || mountedHostCount <= 0) return false;
  window.dispatchEvent(
    new CustomEvent<QuickCheckoutTarget>(QUICK_CHECKOUT_EVENT, { detail: target }),
  );
  return true;
}

/**
 * Single page-level host mounted once inside DashboardLayout.
 * Lazily renders the sheet contents only while open (zero upfront query/DOM cost).
 */
export function QuickCheckoutHost() {
  const [target, setTarget] = useState<QuickCheckoutTarget | null>(null);

  useEffect(() => {
    mountedHostCount += 1;
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<QuickCheckoutTarget>).detail;
      if (detail) setTarget(detail);
    };
    window.addEventListener(QUICK_CHECKOUT_EVENT, onOpen);
    return () => {
      mountedHostCount = Math.max(0, mountedHostCount - 1);
      window.removeEventListener(QUICK_CHECKOUT_EVENT, onOpen);
    };
  }, []);

  return <QuickCheckoutSheet target={target} onClose={() => setTarget(null)} />;
}

export function QuickCheckoutSheet({
  target,
  onClose,
}: {
  target: QuickCheckoutTarget | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (target) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [target]);

  // Progressive light-dismiss fallback for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        onClose();
      }}
      className="teras-sheet-dialog fixed inset-x-0 bottom-0 top-auto m-0 w-full max-w-none max-h-[90dvh] overflow-y-auto rounded-t-2xl border border-border bg-card p-0 text-foreground shadow-[var(--elev-3)] sm:inset-auto sm:m-auto sm:w-[min(100dvw-2rem,30rem)] sm:rounded-2xl"
    >
      {target ? (
        <QuickCheckoutSheetBody
          key={`${target.kind}:${target.id}`}
          target={target}
          titleId={titleId}
          onRequestClose={() => dialogRef.current?.close()}
        />
      ) : null}
    </dialog>
  );
}

function QuickCheckoutSheetBody({
  target,
  titleId,
  onRequestClose,
}: {
  target: QuickCheckoutTarget;
  titleId: string;
  onRequestClose: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const fetchProduct = useServerFn(getProductDetail);
  const fetchCredit = useServerFn(getMyCredit);
  const createOrderFn = useServerFn(createDigitalOrder);
  const applyCreditFn = useServerFn(applyCreditToOrder);
  const fetchOrderFn = useServerFn(getMyOrder);
  const findThreadFn = useServerFn(findMyStoreThread);
  const createThreadFn = useServerFn(createProductInquiry);

  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [applyingCredit, setApplyingCredit] = useState(false);
  const [openingChat, setOpeningChat] = useState(false);
  const [showInlineTopup, setShowInlineTopup] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [qrisProvider, setQrisProvider] = useState<QrisProvider>("shopeepay");
  const [failedOverProviders, setFailedOverProviders] = useState<QrisProvider[]>([]);
  const idempotencyKeyRef = useRef<string>(`qco-${crypto.randomUUID().slice(0, 24)}`);

  const isProduct = target.kind === "product";

  const productQ = useQuery({
    queryKey: ["quick-checkout-product", isProduct ? target.slug : ""],
    queryFn: () => fetchProduct({ data: { slug: isProduct ? target.slug : "" } }),
    enabled: isProduct && Boolean(target.slug),
    staleTime: 15_000,
  });

  const creditQ = useQuery({
    queryKey: ["my-credit"],
    queryFn: () => fetchCredit({}),
    staleTime: 30_000,
  });

  const orderQ = useQuery({
    queryKey: ["quick-checkout-order", orderId ?? ""],
    queryFn: () => fetchOrderFn({ data: { id: orderId! } }),
    enabled: Boolean(orderId),
  });

  const detail = productQ.data?.product ?? null;
  const variants: ProductVariant[] = useMemo(
    () => (Array.isArray(detail?.variants) ? (detail.variants as ProductVariant[]) : []),
    [detail?.variants],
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

  const balance = creditQ.data?.balance ?? 0;

  // Pricing preview (always informational; server RPC computes authoritative subtotal & admin fee)
  const unitPrice = useMemo(() => {
    if (!isProduct) return target.price;
    if (activeVariant) return effectivePrice(activeVariant.price, activeVariant.discount_price);
    if (detail) return effectivePrice(detail.price, detail.discount_price);
    return effectivePrice(target.price, target.discountPrice ?? null);
  }, [isProduct, target, activeVariant, detail]);

  const isLhieProduct = detail?.delivery_mode === "code" && detail?.supplierAvailable !== null;
  const liveStock = useMemo(() => {
    if (!detail) return null;
    if (isLhieProduct) {
      return typeof detail.supplierStock === "number" ? detail.supplierStock : null;
    }
    if (detail.delivery_mode === "code" || detail.delivery_mode === "unique") {
      return typeof detail.available_stock === "number" ? detail.available_stock : null;
    }
    return null;
  }, [detail, isLhieProduct]);

  const outOfStock = useMemo(() => {
    if (!detail) return false;
    if (isLhieProduct) return detail.supplierAvailable === false || detail.supplierStock === 0;
    if (detail.delivery_mode === "code" || detail.delivery_mode === "unique") {
      return Number(detail.available_stock ?? 0) < 1;
    }
    return false;
  }, [detail, isLhieProduct]);

  const maxQty = useMemo(() => {
    // Selaras dengan create_digital_order di DB: produk stok unik/kode/supplier dibatasi 1 unit per order.
    if (isLhieProduct || detail?.delivery_mode === "code" || detail?.delivery_mode === "unique") {
      return 1;
    }
    if (liveStock !== null) return Math.max(1, Math.min(10, liveStock));
    return 10;
  }, [isLhieProduct, detail?.delivery_mode, liveStock]);

  useEffect(() => {
    setQuantity((q) => Math.max(1, Math.min(maxQty, q)));
  }, [maxQty]);

  useEffect(() => {
    idempotencyKeyRef.current = `qco-${crypto.randomUUID().slice(0, 24)}`;
  }, [target.id, activeVariant?.id, quantity]);

  const supportsAutoDelivery =
    isProduct &&
    detail &&
    !outOfStock &&
    (detail.delivery_mode === "shared" ||
      detail.delivery_mode === "unique" ||
      (detail.delivery_mode === "code" &&
        (detail.supplierAvailable === true || Number(detail.available_stock ?? 0) > 0)));

  const orderData = orderQ.data;
  const activeOrder = orderData?.order ?? null;
  const activePayment = useMemo(() => {
    const list = (orderData?.payments ?? []) as any[];
    return (
      list.find((p) =>
        ["waiting_payment", "pending", "processing", "rejected"].includes(p.status),
      ) ??
      list[0] ??
      null
    );
  }, [orderData?.payments]);

  const shopeepayQrisMaxAmount = Number(orderData?.shopeepayQrisMaxAmount ?? 500_000);
  const activePayableBase = Number(
    activePayment?.expected_amount ?? activeOrder?.amount_due ?? activeOrder?.total ?? 0,
  );
  const shopeepayQrisEligible =
    Boolean(orderData?.shopeepayQrisAvailable) &&
    !failedOverProviders.includes("shopeepay_qris") &&
    (activePayableBase <= shopeepayQrisMaxAmount ||
      activePayment?.provider === "shopeepay_qris");

  useEffect(() => {
    setFailedOverProviders([]);
  }, [orderId]);

  useEffect(() => {
    if (!orderData) return;
    if (shopeepayQrisEligible) setQrisProvider("shopeepay_qris");
    else if (orderData.digitalpediaAvailable) setQrisProvider("digitalpedia");
    else if (orderData.sennpayyAvailable) setQrisProvider("sennpayy");
    else if (orderData.shopeepayAvailable) setQrisProvider("shopeepay");
    else if (orderData.qrisAvailable) setQrisProvider("sumopod");
  }, [
    shopeepayQrisEligible,
    orderData?.digitalpediaAvailable,
    orderData?.sennpayyAvailable,
    orderData?.shopeepayAvailable,
    orderData?.qrisAvailable,
  ]);

  const isSettled =
    Boolean(activeOrder) &&
    ["paid", "completed", "in_progress", "waiting_customer_review"].includes(activeOrder.status);

  const refreshAfterPayment = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["quick-checkout-order", orderId ?? ""] }),
      queryClient.invalidateQueries({ queryKey: ["my-credit"] }),
      queryClient.invalidateQueries({ queryKey: ["customer-summary"] }),
      queryClient.invalidateQueries({ queryKey: ["my-notifications"] }),
    ]);
  }, [orderId, queryClient]);

  async function handleCheckout(payWithCreditFirst: boolean) {
    if (!isProduct || submitting || outOfStock) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const productId = detail?.id ?? target.id;
      const created = await createOrderFn({
        data: {
          productId,
          variantId: activeVariant?.id,
          quantity,
          idempotencyKey: idempotencyKeyRef.current,
        },
      });
      if (!created.ok) {
        setErrorMsg(created.error);
        return;
      }

      removeFromCart(productId, activeVariant?.id ?? null);
      idempotencyKeyRef.current = `qco-${crypto.randomUUID().slice(0, 24)}`;
      const newOrderId = created.order_id;
      setOrderId(newOrderId);

      if (payWithCreditFirst && balance > 0) {
        const applied = await applyCreditFn({ data: { orderId: newOrderId } });
        if (!applied.ok) {
          toast.error(applied.error);
        } else if (!applied.settled && Number(applied.amount_due) > 0) {
          // Hanya tampilkan toast saat saldo parsial; saat lunas penuh struk langsung tampil + notifikasi `order.paid` server aktif.
          toast.success(
            `Saldo ${formatRupiah(Number(applied.credit_used))} diterapkan. Lanjutkan sisa tagihan.`,
          );
        }
      }

      await queryClient.invalidateQueries({ queryKey: ["quick-checkout-order", newOrderId] });
      await queryClient.invalidateQueries({ queryKey: ["my-credit"] });
      await queryClient.invalidateQueries({ queryKey: ["customer-summary"] });
    } catch {
      setErrorMsg("Gagal membuat pesanan. Periksa koneksi Anda lalu coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApplyCreditExistingOrder() {
    if (!orderId || applyingCredit) return;
    setApplyingCredit(true);
    setErrorMsg(null);
    try {
      const applied = await applyCreditFn({ data: { orderId } });
      if (!applied.ok) {
        setErrorMsg(applied.error);
        return;
      }
      if (!applied.settled && Number(applied.amount_due) > 0) {
        toast.success(`Saldo ${formatRupiah(Number(applied.credit_used))} diterapkan.`);
      }
      await refreshAfterPayment();
    } catch {
      setErrorMsg("Gagal menerapkan saldo. Muat ulang status pesanan.");
    } finally {
      setApplyingCredit(false);
    }
  }

  async function handleStartChat() {
    if (openingChat) return;
    setOpeningChat(true);
    try {
      const existing = await findThreadFn({
        data: isProduct
          ? { productId: detail?.id ?? target.id, storeId: target.storeId ?? undefined }
          : { serviceId: target.id, storeId: target.storeId ?? undefined },
      });
      if (existing.id) {
        onRequestClose();
        void navigate({ to: "/dashboard/chat/$id", params: { id: existing.id } });
        return;
      }
      const created = await createThreadFn({
        data: isProduct
          ? {
              productId: detail?.id ?? target.id,
              subject: `Tanya produk: ${target.name}`.slice(0, 150),
              body: `Halo, saya ingin menanyakan detail produk "${target.name}" sebelum membeli.`,
            }
          : {
              serviceId: target.id,
              subject: `Tanya jasa: ${target.name}`.slice(0, 150),
              body: `Halo, saya tertarik dengan jasa "${target.name}". Boleh diskusi ruang lingkup dan jadwalnya?`,
            },
      });
      if (!created.ok) {
        toast.error(created.error);
        return;
      }
      onRequestClose();
      void navigate({ to: "/dashboard/chat/$id", params: { id: created.id } });
    } catch {
      toast.error("Gagal membuka percakapan dengan toko.");
    } finally {
      setOpeningChat(false);
    }
  }

  function handleAddToCart() {
    if (!isProduct) return;
    addToCart({
      productId: detail?.id ?? target.id,
      variantId: activeVariant?.id ?? null,
      variantName: activeVariant?.name ?? null,
      slug: target.slug,
      name: target.name,
      thumbnailUrl: target.thumbnailUrl ?? detail?.thumbnail_url ?? null,
      storeId: target.storeId ?? detail?.store_id ?? null,
      storeName: target.storeName ?? (detail?.stores as any)?.name ?? null,
      priceHint: unitPrice,
    });
    toast.success("Produk ditambahkan ke keranjang.");
    onRequestClose();
  }

  const thumb =
    isProduct && isRenderableImageUrl(detail?.thumbnail_url ?? target.thumbnailUrl)
      ? (detail?.thumbnail_url ?? target.thumbnailUrl)!
      : null;

  const estimatedSubtotal = unitPrice * quantity;
  const storeDisplay =
    target.storeName ?? (detail?.stores as { name?: string } | null)?.name ?? "Ebrystore";

  return (
    <div className="flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h1 id={titleId} className="font-display text-base font-bold text-foreground">
            {isSettled
              ? "Pesanan Lunas"
              : orderId
                ? "Selesaikan Pembayaran"
                : isProduct
                  ? "Beli Cepat"
                  : "Ringkasan Jasa"}
          </h1>
          <p className="truncate text-xs text-muted-foreground">
            {activeOrder ? activeOrder.order_number : storeDisplay}
          </p>
        </div>
        <button
          type="button"
          onClick={onRequestClose}
          aria-label="Tutup panel beli cepat"
          className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      {/* Body */}
      <div className="space-y-4 p-4 sm:p-5">
        {/* Product / Service Summary Row */}
        <div className="flex items-start gap-3 rounded-xl border border-border bg-surface/60 p-3">
          <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-card text-primary">
            {thumb ? (
              <img
                src={optimizedMediaUrl(thumb, 128)}
                alt={target.name}
                width={56}
                height={56}
                className="size-full object-cover"
              />
            ) : isProduct ? (
              <Package className="size-5" aria-hidden="true" />
            ) : (
              <BriefcaseBusiness className="size-5" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-sm font-semibold text-foreground">{target.name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Store className="size-3" aria-hidden="true" />
                <span>{storeDisplay}</span>
              </span>
              {supportsAutoDelivery ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-primary/12 px-1.5 py-0.5 text-[11px] font-semibold text-primary">
                  <Zap className="size-3" aria-hidden="true" />
                  Pengiriman Otomatis
                </span>
              ) : null}
              {liveStock !== null ? (
                <span className="tabular-nums">
                  {liveStock > 0 ? `Stok: ${liveStock}` : "Stok habis"}
                </span>
              ) : null}
            </div>
            <p className="mt-1.5 text-base font-bold tabular-nums text-price">
              {formatRupiah(unitPrice)}
            </p>
          </div>
        </div>

        {/* Service Preview Path */}
        {!isProduct ? (
          <div className="space-y-3">
            {target.durationDays || target.revisionLimit != null ? (
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                {target.durationDays ? (
                  <span className="rounded-lg border border-border bg-surface px-2.5 py-1">
                    Estimasi {target.durationDays} hari kerja
                  </span>
                ) : null}
                {target.revisionLimit != null ? (
                  <span className="rounded-lg border border-border bg-surface px-2.5 py-1">
                    {target.revisionLimit}x revisi
                  </span>
                ) : null}
              </div>
            ) : null}
            <p className="text-xs leading-relaxed text-muted-foreground">
              Dana dilindungi escrow sampai hasil pekerjaan Anda setujui. Pilih paket dan isi brief
              lengkap pada halaman jasa, atau diskusi dulu dengan seller lewat Chat.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                disabled={openingChat}
                onClick={() => void handleStartChat()}
                className="min-h-11"
              >
                {openingChat ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <MessageCircle className="mr-1.5 size-4 text-primary" aria-hidden="true" />
                )}
                Diskusi di Chat
              </Button>
              <Button asChild className="min-h-11">
                <Link to="/jasa/$id" params={{ id: target.id }} onClick={onRequestClose}>
                  Pesan Jasa
                  <ArrowUpRight className="ml-1.5 size-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        ) : isSettled && activeOrder ? (
          /* Step C: Paid & Live Receipt Ticket with Embedded Product Data inside the same sheet! */
          <div className="space-y-3.5">
            <div className="rounded-[20px] bg-[#F5F5F5] p-3.5 dark:bg-[#0A0A0A]">
              <OrderReceiptTicket
                compact
                orderNumber={activeOrder.order_number}
                status={activeOrder.status}
                createdAt={activeOrder.created_at}
                paidAt={activeOrder.paid_at ?? activePayment?.paid_at ?? null}
                subtotal={Number(activeOrder.subtotal ?? 0)}
                adminFee={Number(activeOrder.admin_fee ?? 0)}
                creditUsed={Number(activeOrder.credit_used ?? 0)}
                amountDue={Number(activeOrder.amount_due ?? 0)}
                total={Number(activeOrder.total ?? 0)}
                items={(orderData?.items ?? []).map((item: any) => ({
                  id: item.id,
                  name: item.name_snapshot,
                  quantity: Number(item.quantity ?? 1),
                  total: Number(item.total ?? 0),
                }))}
                paymentNumber={activePayment?.payment_number ?? null}
                paymentMethod={activePayment?.method ?? null}
                paymentProvider={activePayment?.provider ?? null}
                paymentStatus={activePayment?.status ?? null}
                productAccessSlot={
                  <DigitalReceiptPanel
                    orderId={activeOrder.id}
                    embedded
                    entitlementId={orderData?.entitlements?.[0]?.id}
                    entitlements={orderData?.entitlements}
                    productId={orderData?.entitlements?.[0]?.product_id}
                    productName={orderData?.items?.[0]?.name_snapshot}
                    onConfirmed={refreshAfterPayment}
                  />
                }
                primaryAction={{
                  label: "Buka Produk Saya",
                  to: "/dashboard/produk-saya",
                  onClick: onRequestClose,
                }}
              />
            </div>

            <Button asChild variant="outline" className="min-h-11 w-full">
              <Link
                to="/dashboard/pesanan/$id"
                params={{ id: activeOrder.id }}
                onClick={onRequestClose}
              >
                Buka halaman detail pesanan
                <ArrowUpRight className="ml-1.5 size-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ) : orderId ? (
          /* Step B: Order Created -> Pay remaining balance via Credit or QRIS in-sheet */
          orderQ.isPending || !activeOrder ? (
            <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
              Menyiapkan tagihan pesanan...
            </div>
          ) : (
            <div className="space-y-3.5">
              <dl className="space-y-1.5 rounded-xl border border-border bg-surface/50 p-3 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Subtotal</dt>
                  <dd className="tabular-nums font-medium">
                    {formatRupiah(Number(activeOrder.subtotal))}
                  </dd>
                </div>
                {Number(activeOrder.admin_fee) > 0 ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Biaya admin</dt>
                    <dd className="tabular-nums font-medium">
                      {formatRupiah(Number(activeOrder.admin_fee))}
                    </dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-2 border-t border-border/70 pt-1.5 text-sm font-bold">
                  <dt>Total pesanan</dt>
                  <dd className="tabular-nums">{formatRupiah(Number(activeOrder.total))}</dd>
                </div>
                {Number(activeOrder.credit_used) > 0 ? (
                  <>
                    <div className="flex justify-between gap-2 text-primary">
                      <dt>Saldo terpakai</dt>
                      <dd className="tabular-nums font-semibold">
                        -{formatRupiah(Number(activeOrder.credit_used))}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 font-bold text-foreground">
                      <dt>Sisa tagihan</dt>
                      <dd className="tabular-nums">
                        {formatRupiah(Number(activeOrder.amount_due))}
                      </dd>
                    </div>
                  </>
                ) : null}
              </dl>

              {Number(activeOrder.credit_used) === 0 && balance > 0 ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
                  <div className="min-w-0 text-xs">
                    <p className="font-semibold text-foreground">
                      Saldo tersedia: <span className="tabular-nums">{formatRupiah(balance)}</span>
                    </p>
                    <p className="text-muted-foreground">
                      {balance >= Number(activeOrder.amount_due)
                        ? "Cukup untuk melunasi pesanan ini."
                        : "Dapat memotong sebagian sisa tagihan."}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={applyingCredit}
                    onClick={() => void handleApplyCreditExistingOrder()}
                    className="min-h-10 shrink-0"
                  >
                    {applyingCredit ? (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Wallet className="mr-1.5 size-3.5" aria-hidden="true" />
                    )}
                    Pakai saldo
                  </Button>
                </div>
              ) : null}

              {activePayment &&
              (shopeepayQrisEligible ||
                orderData?.digitalpediaAvailable ||
                orderData?.sennpayyAvailable ||
                orderData?.shopeepayAvailable ||
                orderData?.qrisAvailable) ? (
                <div className="space-y-2.5">
                  {(() => {
                    const providers: readonly (readonly [QrisProvider, string])[] = [
                      ...(shopeepayQrisEligible
                        ? ([["shopeepay_qris", "QRIS 0% Fee"]] as const)
                        : []),
                      ...(orderData?.digitalpediaAvailable
                        ? ([["digitalpedia", "QRIS DigitalPedia"]] as const)
                        : []),
                      ...(orderData?.sennpayyAvailable
                        ? ([["sennpayy", "QRIS SennPayy"]] as const)
                        : []),
                      ...(orderData?.shopeepayAvailable
                        ? ([["shopeepay", "ShopeePay QRIS"]] as const)
                        : []),
                      ...(orderData?.qrisAvailable ? ([["sumopod", "QRIS"]] as const) : []),
                    ];
                    const nextFallback = providers.find(([prov]) => prov !== qrisProvider)?.[0];
                    return (
                      <>
                        {providers.length > 1 ? (
                          <div
                            className="flex flex-wrap gap-1.5"
                            role="group"
                            aria-label="Pilih penyedia QRIS"
                          >
                            {providers.map(([prov, label]) => (
                              <button
                                key={prov}
                                type="button"
                                onClick={() => setQrisProvider(prov)}
                                aria-pressed={qrisProvider === prov}
                                className={cn(
                                  "min-h-10 flex-1 rounded-lg border px-2 text-xs font-semibold transition-colors",
                                  qrisProvider === prov
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-surface text-muted-foreground hover:text-foreground",
                                )}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        ) : null}
                        <QrisPayment
                          key={`${qrisProvider}:${activePayment.id}:${activePayment.expected_amount}`}
                          paymentId={activePayment.id}
                          provider={qrisProvider}
                          onFailover={
                            nextFallback
                              ? () => {
                                  setFailedOverProviders((prev) =>
                                    prev.includes(qrisProvider) ? prev : [...prev, qrisProvider],
                                  );
                                  setQrisProvider(nextFallback);
                                  toast.info(
                                    "Dialihkan otomatis ke jalur QRIS cadangan yang aktif.",
                                  );
                                }
                              : undefined
                          }
                          onPaid={refreshAfterPayment}
                        />
                      </>
                    );
                  })()}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <Button asChild variant="outline" className="min-h-11 flex-1">
                  <Link
                    to="/dashboard/pesanan/$id"
                    params={{ id: activeOrder.id }}
                    onClick={onRequestClose}
                  >
                    Bayar manual / lihat detail
                    <ArrowUpRight className="ml-1.5 size-4" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </div>
          )
        ) : (
          /* Step A: Preview Product, Variants, Qty, Balance -> 1-Tap Checkout */
          <div className="space-y-3.5">
            {productQ.isPending ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                Memeriksa ketersediaan stok terbaru...
              </div>
            ) : productQ.isError || productQ.data?.error ? (
              <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                <p>{productQ.data?.error ?? "Gagal memuat detail produk."}</p>
                <button
                  type="button"
                  onClick={() => void productQ.refetch()}
                  className="mt-1.5 font-semibold underline"
                >
                  Coba muat ulang
                </button>
              </div>
            ) : null}

            {/* Variants */}
            {variants.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-foreground">Pilih varian</p>
                <div className="flex flex-wrap gap-1.5">
                  {variants.map((v) => {
                    const active = v.id === activeVariant?.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedVariantId(v.id)}
                        className={cn(
                          "min-h-10 rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-surface text-foreground hover:bg-surface-selected",
                        )}
                      >
                        {v.name} ·{" "}
                        <span className="tabular-nums">
                          {formatRupiah(Number(v.discount_price ?? v.price))}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Quantity selector (only when >1 allowed) */}
            {maxQty > 1 ? (
              <div className="flex items-center justify-between rounded-xl border border-border px-3 py-2">
                <span className="text-xs font-semibold text-foreground">Jumlah</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={quantity <= 1}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    aria-label="Kurangi jumlah"
                    className="grid size-9 place-items-center rounded-lg border border-border bg-surface text-foreground disabled:opacity-40"
                  >
                    <Minus className="size-3.5" aria-hidden="true" />
                  </button>
                  <span className="w-7 text-center text-sm font-bold tabular-nums">{quantity}</span>
                  <button
                    type="button"
                    disabled={quantity >= maxQty}
                    onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                    aria-label="Tambah jumlah"
                    className="grid size-9 place-items-center rounded-lg border border-border bg-surface text-foreground disabled:opacity-40"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : null}

            {/* Balance Bar + Inline Top-Up toggle */}
            <div className="rounded-xl border border-border bg-surface/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <Wallet className="size-4 text-primary" aria-hidden="true" />
                  <span className="text-muted-foreground">Saldo Ebrystore:</span>
                  <strong className="tabular-nums text-foreground">{formatRupiah(balance)}</strong>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInlineTopup((v) => !v)}
                  className="min-h-8 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showInlineTopup ? "Tutup top up" : "+ Isi saldo"}
                </button>
              </div>
              {showInlineTopup ? (
                <div className="mt-3 border-t border-border pt-3">
                  <TopupPanel
                    onPaid={() => {
                      void queryClient.invalidateQueries({ queryKey: ["my-credit"] });
                      setShowInlineTopup(false);
                    }}
                  />
                </div>
              ) : null}
            </div>

            {errorMsg ? (
              <p
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
              >
                {errorMsg}
              </p>
            ) : null}

            {/* Primary CTA(s) */}
            {outOfStock ? (
              <div className="rounded-xl border border-border bg-surface p-3 text-center text-xs text-muted-foreground">
                Produk ini sedang habis stok. Hubungi toko lewat Chat untuk menanyakan jadwal
                restock.
              </div>
            ) : (
              <div className="space-y-2">
                {balance >= estimatedSubtotal && estimatedSubtotal > 0 ? (
                  <Button
                    type="button"
                    disabled={submitting || productQ.isPending}
                    onClick={() => void handleCheckout(true)}
                    className="min-h-12 w-full text-sm font-bold"
                  >
                    {submitting ? (
                      <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Zap className="mr-1.5 size-4" aria-hidden="true" />
                    )}
                    Bayar Pakai Saldo ({formatRupiah(estimatedSubtotal)})
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={submitting || productQ.isPending}
                    onClick={() => void handleCheckout(balance > 0)}
                    className="min-h-12 w-full text-sm font-bold"
                  >
                    {submitting ? (
                      <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ShoppingCart className="mr-1.5 size-4" aria-hidden="true" />
                    )}
                    {balance > 0
                      ? `Beli Sekarang (Potong Saldo ${formatRupiah(balance)})`
                      : `Lanjut Bayar (${formatRupiah(estimatedSubtotal)})`}
                  </Button>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleAddToCart}
                    className="min-h-11 text-xs"
                  >
                    <ShoppingCart className="mr-1.5 size-3.5" aria-hidden="true" />
                    Tambah keranjang
                  </Button>
                  <Button asChild variant="outline" className="min-h-11 text-xs">
                    <Link
                      to="/produk/$slug"
                      params={{ slug: target.slug }}
                      onClick={onRequestClose}
                    >
                      Lihat detail
                      <ArrowUpRight className="ml-1.5 size-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
                <p className="text-center text-[11px] text-muted-foreground">
                  Total akhir termasuk biaya admin diverifikasi otomatis oleh server saat pesanan
                  dibuat.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
