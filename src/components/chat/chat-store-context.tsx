import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaArrowUpRightIcon as ArrowUpRight,
  MetaBriefcaseIcon as BriefcaseBusiness,
  MetaCartIcon as ShoppingCart,
  MetaPackageIcon as Package,
  MetaPanelRightIcon as PanelRightClose,
  MetaPanelRightIcon as PanelRightOpen,
  MetaReceiptIcon as ReceiptText,
  MetaSealCheckIcon as BadgeCheck,
  MetaSendIcon as Send,
  MetaSpinnerIcon as Loader2,
  MetaStoreIcon as Store,
} from "@/components/icons/meta-icons";

import { openQuickCheckout } from "@/components/ebry/quick-checkout-sheet";
import { formatRupiah } from "@/lib/format";
import { getBuyerChatStoreContext } from "@/lib/inquiries.functions";
import { isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

const ORDER_STATUS_TEXT: Record<string, string> = {
  awaiting_payment: "Menunggu bayar",
  payment_under_review: "Verifikasi",
  paid: "Lunas",
  in_progress: "Diproses",
  waiting_customer_review: "Menunggu konfirmasi",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  expired: "Kedaluwarsa",
  refund_requested: "Ajuan refund",
  refund_processing: "Refund diproses",
  refunded: "Direfund",
};

/**
 * Collapsible right-hand store & order context column (`xl+`) for buyer chat.
 * Shows live verified store catalog + buyer's active/recent orders with this store.
 */
export function ChatStoreContextPanel({
  storeId,
  disabled = false,
  onSendProductCard,
  onSendServiceCard,
  onSendOrderSummary,
}: {
  storeId: string;
  disabled?: boolean;
  onSendProductCard: (productId: string, label: string) => void;
  onSendServiceCard: (serviceId: string, label: string) => void;
  onSendOrderSummary: (body: string) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const fetchContext = useServerFn(getBuyerChatStoreContext);

  const contextQ = useQuery({
    queryKey: ["buyer-chat-store-context", storeId],
    queryFn: () => fetchContext({ data: { storeId } }),
    staleTime: 60_000,
    enabled: Boolean(storeId),
  });

  if (collapsed) {
    return (
      <div className="hidden shrink-0 border-l border-border bg-card p-2 xl:flex xl:flex-col xl:items-center">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label="Tampilkan panel konteks toko dan pesanan"
          title="Buka panel konteks toko"
          className="grid size-10 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PanelRightOpen className="size-4" aria-hidden="true" />
        </button>
      </div>
    );
  }

  const store = contextQ.data?.store ?? null;
  const products = contextQ.data?.products ?? [];
  const services = contextQ.data?.services ?? [];
  const orders = contextQ.data?.orders ?? [];

  return (
    <aside
      aria-label="Konteks toko dan pesanan"
      className="chat-scroll hidden w-[280px] shrink-0 flex-col overflow-y-auto overscroll-contain border-l border-border bg-card xl:flex"
    >
      <div className="flex min-h-[3.75rem] shrink-0 items-center justify-between gap-2 border-b border-border px-3.5">
        <h2 className="truncate font-display text-sm font-bold text-foreground">
          Info Toko & Pesanan
        </h2>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Sembunyikan panel konteks toko"
          title="Sembunyikan panel"
          className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PanelRightClose className="size-4" aria-hidden="true" />
        </button>
      </div>

      {contextQ.isPending ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          <span>Memuat konteks toko...</span>
        </div>
      ) : contextQ.isError ? (
        <div className="p-4 text-center text-xs">
          <p className="text-muted-foreground">Info toko belum bisa dimuat.</p>
          <button
            type="button"
            onClick={() => void contextQ.refetch()}
            className="mt-2 min-h-9 rounded-lg px-3 font-semibold text-primary hover:bg-surface"
          >
            Coba lagi
          </button>
        </div>
      ) : (
        <div className="divide-y divide-border/80">
          {/* 1. Store Header */}
          {store ? (
            <div className="p-3.5">
              <div className="flex items-center gap-2.5">
                <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-surface text-primary">
                  {isRenderableImageUrl(store.logoUrl) ? (
                    <img
                      src={optimizedMediaUrl(store.logoUrl!, 96)}
                      alt={store.name}
                      className="size-full object-cover"
                    />
                  ) : (
                    <Store className="size-4" aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1 truncate text-xs font-bold text-foreground">
                    <span className="truncate">{store.name}</span>
                    <BadgeCheck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {store.isPlatform ? "Toko resmi Ebrystore" : "Toko terverifikasi"}
                  </p>
                </div>
              </div>
              {store.slug ? (
                <Link
                  to="/toko/$slug"
                  params={{ slug: store.slug }}
                  className="mt-2.5 inline-flex min-h-9 w-full items-center justify-center gap-1 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Kunjungi etalase toko</span>
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              ) : null}
            </div>
          ) : null}

          {/* 2. Buyer's Orders with this Store */}
          <div className="p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <ReceiptText className="size-3.5 text-primary" aria-hidden="true" />
                <span>Pesanan Anda</span>
              </h3>
              <span className="text-[11px] tabular-nums text-muted-foreground">{orders.length}</span>
            </div>

            {orders.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Belum ada pesanan dengan toko ini.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-2">
                {orders.map((order) => {
                  const statusLabel = ORDER_STATUS_TEXT[order.status] ?? order.status;
                  return (
                    <li
                      key={order.id}
                      className="rounded-xl border border-border/80 bg-surface/55 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate font-mono text-[11px] font-semibold text-foreground">
                          {order.orderNumber}
                        </span>
                        <span className="shrink-0 rounded-full bg-[#EDF8C8] px-2 py-0.5 text-[10px] font-semibold text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]">
                          {statusLabel}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-1 text-muted-foreground">
                        {order.firstItemName}
                      </p>
                      <p className="mt-0.5 font-semibold tabular-nums text-foreground">
                        {formatRupiah(order.total)}
                      </p>
                      <div className="mt-2 flex items-center gap-1.5">
                        <Link
                          to="/dashboard/pesanan/$id"
                          params={{ id: order.id }}
                          className="inline-flex min-h-8 flex-1 items-center justify-center rounded-lg border border-border bg-card px-2 text-[11px] font-semibold text-foreground hover:bg-surface-selected"
                        >
                          Lihat pesanan
                        </Link>
                        {!disabled ? (
                          <button
                            type="button"
                            onClick={() =>
                              onSendOrderSummary(
                                `Halo, saya ingin menanyakan pesanan ${order.orderNumber} (${order.firstItemName} · status: ${statusLabel}).`,
                              )
                            }
                            title="Kirim nomor pesanan ke chat"
                            aria-label={`Kirim info pesanan ${order.orderNumber} ke chat`}
                            className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#0A0A0B] text-[#FBFBFA] transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-[#C6F432] dark:text-[#08090A]"
                          >
                            <Send active className="size-3.5" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* 3. Top Store Products & Services */}
          {products.length > 0 || services.length > 0 ? (
            <div className="p-3.5">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Package className="size-3.5 text-primary" aria-hidden="true" />
                <span>Katalog Toko</span>
              </h3>
              <ul className="mt-2.5 space-y-2">
                {products.map((product) => {
                  const thumb = isRenderableImageUrl(product.thumbnailUrl)
                    ? product.thumbnailUrl
                    : null;
                  const price = product.discountPrice ?? product.price;
                  return (
                    <li
                      key={product.id}
                      className="rounded-xl border border-border/80 bg-surface/45 p-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-card text-primary">
                          {thumb ? (
                            <img
                              src={optimizedMediaUrl(thumb, 96)}
                              alt=""
                              className="size-full object-cover"
                            />
                          ) : (
                            <Package className="size-4" aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-1 font-semibold text-foreground">{product.name}</p>
                          <p className="font-bold tabular-nums text-price">{formatRupiah(price)}</p>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            openQuickCheckout({
                              kind: "product",
                              id: product.id,
                              slug: product.slug,
                              name: product.name,
                              price: product.price,
                              discountPrice: product.discountPrice,
                              thumbnailUrl: product.thumbnailUrl,
                              storeId,
                              storeName: store?.name ?? null,
                            })
                          }
                          className="inline-flex min-h-8 flex-1 items-center justify-center gap-1 rounded-full bg-[#C6F432] px-2.5 text-[11px] font-semibold text-[#08090A] hover:bg-[#B8E622]"
                        >
                          <ShoppingCart active className="size-3" aria-hidden="true" />
                          <span>Beli cepat</span>
                        </button>
                        {!disabled ? (
                          <button
                            type="button"
                            onClick={() => onSendProductCard(product.id, product.name)}
                            className="inline-flex min-h-8 items-center rounded-lg border border-border bg-card px-2 text-[11px] font-medium text-foreground hover:bg-surface-selected"
                          >
                            Tanya
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}

                {services.map((svc) => (
                  <li
                    key={svc.id}
                    className="rounded-xl border border-border/80 bg-surface/45 p-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-card text-primary">
                        <BriefcaseBusiness className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-1 font-semibold text-foreground">{svc.name}</p>
                        <p className="tabular-nums text-muted-foreground">
                          <strong className="text-price">{formatRupiah(svc.price)}</strong> ·{" "}
                          {svc.durationDays} hari
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      <Link
                        to="/jasa/$id"
                        params={{ id: svc.id }}
                        className="inline-flex min-h-8 flex-1 items-center justify-center rounded-full bg-[#C6F432] px-2.5 text-[11px] font-semibold text-[#08090A] hover:bg-[#B8E622]"
                      >
                        Lihat jasa
                      </Link>
                      {!disabled ? (
                        <button
                          type="button"
                          onClick={() => onSendServiceCard(svc.id, svc.name)}
                          className="inline-flex min-h-8 items-center rounded-lg border border-border bg-card px-2 text-[11px] font-medium text-foreground hover:bg-surface-selected"
                        >
                          Tanya
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </aside>
  );
}
