import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Briefcase, ExternalLink, Package } from "@/components/icons/lucide-compat";

import {
  AdminError,
  AdminLoading,
  AdminTableEmptyRow,
  EmptyRow,
  SearchField,
  StatusTabs,
} from "@/components/admin/admin-ui";
import { DetailCard, StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  StoreCatalogProductDTO,
  StoreCatalogServiceDTO,
  StoreServiceOrderDTO,
} from "@/lib/admin-seller.functions";
import { formatRupiah } from "@/lib/format";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { isRenderableImageUrl } from "@/lib/utils";
import {
  DELIVERY_MODE_LABEL,
  RECEIPT_STATUS_LABEL,
  ResponsiveTableWrap,
  SERVICE_STATUS_LABEL,
  WORK_STATE_LABEL,
} from "./shared";

export function SellerCatalogTab({
  isPending,
  error,
  products,
  services,
}: {
  isPending: boolean;
  error: string | null;
  products: StoreCatalogProductDTO[];
  services: StoreCatalogServiceDTO[];
}) {
  const [kind, setKind] = useState("all");
  const [search, setSearch] = useState("");

  const q = search.trim().toLowerCase();
  const resellerProducts = useMemo(() => products.filter((p) => p.isReseller), [products]);

  const filteredProducts = useMemo(() => {
    const base = kind === "reseller" ? resellerProducts : products;
    if (!q) return base;
    return base.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.categoryName ?? "").toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q),
    );
  }, [kind, products, resellerProducts, q]);

  const filteredServices = useMemo(() => {
    if (!q) return services;
    return services.filter(
      (s) => s.name.toLowerCase().includes(q) || (s.categoryName ?? "").toLowerCase().includes(q),
    );
  }, [services, q]);

  if (isPending) return <AdminLoading label="Memuat katalog produk dan jasa..." />;
  if (error) return <AdminError message={error} />;

  const showProducts = kind === "all" || kind === "products" || kind === "reseller";
  const showServices = kind === "all" || kind === "services";

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <StatusTabs
          label="Filter jenis katalog seller"
          value={kind}
          onChange={setKind}
          options={[
            { value: "all", label: "Semua", count: products.length + services.length },
            { value: "products", label: "Produk digital", count: products.length },
            { value: "services", label: "Jasa marketplace", count: services.length },
            { value: "reseller", label: "Reseller", count: resellerProducts.length },
          ]}
        />
        <SearchField
          id="seller-catalog-search"
          value={search}
          onChange={setSearch}
          placeholder="Cari nama produk, jasa, kategori..."
          label="Cari katalog seller"
          className="w-full sm:w-72"
        />
      </div>

      {showProducts ? (
        <DetailCard
          title={kind === "reseller" ? "Produk reseller toko" : "Produk digital toko"}
          description="Daftar produk milik seller (maksimal 100 terbaru) beserta status moderasi dan penjualan."
          actions={
            <Button asChild variant="outline" size="sm" className="min-h-9">
              <Link to="/admin/seller/produk">
                <Package className="size-3.5" aria-hidden="true" />
                Moderasi produk
              </Link>
            </Button>
          }
        >
          {products.length === 0 ? (
            <EmptyRow message="Seller ini belum mengunggah produk digital." />
          ) : (
            <ResponsiveTableWrap label="Tabel produk digital milik seller">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Produk</TableHead>
                    <TableHead>Tipe</TableHead>
                    <TableHead>Moderasi</TableHead>
                    <TableHead className="text-right">Harga</TableHead>
                    <TableHead className="text-right">Terjual</TableHead>
                    <TableHead className="text-right">Tautan</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredProducts.length === 0 ? (
                    <AdminTableEmptyRow
                      colSpan={6}
                      message="Tidak ada produk yang cocok dengan filter pencarian."
                    />
                  ) : (
                    filteredProducts.map((p) => {
                      const effPrice =
                        p.discountPrice != null && p.discountPrice > 0 ? p.discountPrice : p.price;
                      return (
                        <TableRow key={p.id}>
                          <TableCell className="min-w-[200px]">
                            <div className="flex items-center gap-2.5">
                              {isRenderableImageUrl(p.thumbnailUrl) && p.thumbnailUrl ? (
                                <img
                                  src={p.thumbnailUrl}
                                  alt=""
                                  className="size-9 shrink-0 rounded-md border border-border object-cover"
                                />
                              ) : (
                                <div className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-muted/40 text-muted-foreground">
                                  <Package className="size-4" aria-hidden="true" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="max-w-[240px] truncate font-medium text-foreground">
                                  {p.name}
                                </p>
                                <p className="truncate text-[11px] text-muted-foreground">
                                  {p.categoryName ?? "Tanpa kategori"}
                                  {p.isReseller ? " · Reseller" : ""}
                                </p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {DELIVERY_MODE_LABEL[p.deliveryMode] ?? p.deliveryMode}
                            {p.deliveryMode !== "file" && p.availableStock != null ? (
                              <span className="block text-[11px] tabular-nums">
                                Stok {p.availableStock}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            <div className="space-y-0.5">
                              <StatusBadge value={p.moderationStatus} kind="raw" />
                              {p.moderationNote ? (
                                <p
                                  title={p.moderationNote}
                                  className="max-w-[180px] truncate text-[11px] text-muted-foreground"
                                >
                                  {p.moderationNote}
                                </p>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {formatRupiah(effPrice)}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {p.soldCount}
                          </TableCell>
                          <TableCell className="text-right">
                            {p.status === "published" && p.slug ? (
                              <Button asChild variant="ghost" size="sm" className="min-h-9">
                                <a
                                  href={getPublicWebsiteHref(
                                    `/produk/${encodeURIComponent(p.slug)}`,
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <ExternalLink className="size-3.5" aria-hidden="true" />
                                  Etalase
                                </a>
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground">{p.status}</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </ResponsiveTableWrap>
          )}
        </DetailCard>
      ) : null}

      {showServices ? (
        <DetailCard
          title="Jasa marketplace toko"
          description="Layanan jasa yang ditawarkan seller beserta status moderasi/takedown dan total pesanan."
          actions={
            <Button asChild variant="outline" size="sm" className="min-h-9">
              <Link to="/admin/seller/jasa">
                <Briefcase className="size-3.5" aria-hidden="true" />
                Kelola jasa seller
              </Link>
            </Button>
          }
        >
          {services.length === 0 ? (
            <EmptyRow message="Seller ini belum mendaftarkan jasa marketplace." />
          ) : (
            <ResponsiveTableWrap label="Tabel jasa marketplace milik seller">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Jasa</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Harga mulai</TableHead>
                    <TableHead className="text-right">Pesanan</TableHead>
                    <TableHead className="text-right">Diperbarui</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredServices.length === 0 ? (
                    <AdminTableEmptyRow
                      colSpan={5}
                      message="Tidak ada jasa yang cocok dengan filter pencarian."
                    />
                  ) : (
                    filteredServices.map((svc) => (
                      <TableRow key={svc.id}>
                        <TableCell className="min-w-[200px]">
                          <p className="max-w-[260px] truncate font-medium text-foreground">
                            {svc.name}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {svc.categoryName ?? "Tanpa kategori"} · v{svc.version} ·{" "}
                            {svc.mediaCount} media
                          </p>
                        </TableCell>
                        <TableCell>
                          <StatusBadge
                            value={svc.status}
                            kind="raw"
                            label={SERVICE_STATUS_LABEL[svc.status] ?? svc.status}
                          />
                          {svc.moderationNote ? (
                            <p
                              title={svc.moderationNote}
                              className="mt-0.5 max-w-[180px] truncate text-[11px] text-muted-foreground"
                            >
                              {svc.moderationNote}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatRupiah(svc.price)}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {svc.ordersCount}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                          {formatDateTime(svc.updatedAt)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </ResponsiveTableWrap>
          )}
        </DetailCard>
      ) : null}
    </div>
  );
}

export function SellerOrdersTab({
  ordersPending,
  ordersError,
  orderItems,
  financeOpsPending,
  serviceOrders,
  receiptStatusByOrderId,
}: {
  ordersPending: boolean;
  ordersError: string | null;
  orderItems: any[];
  financeOpsPending: boolean;
  serviceOrders: StoreServiceOrderDTO[];
  receiptStatusByOrderId: Record<string, string>;
}) {
  const [view, setView] = useState("digital");
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();

  const openComplaintsCount = useMemo(
    () => serviceOrders.filter((o) => o.complaintOpen).length,
    [serviceOrders],
  );

  const filteredDigital = useMemo(() => {
    if (!q) return orderItems;
    return orderItems.filter(
      (o) =>
        String(o.item_name ?? "")
          .toLowerCase()
          .includes(q) ||
        String(o.order_number ?? "")
          .toLowerCase()
          .includes(q),
    );
  }, [orderItems, q]);

  const filteredServices = useMemo(() => {
    const base =
      view === "complaints" ? serviceOrders.filter((o) => o.complaintOpen) : serviceOrders;
    if (!q) return base;
    return base.filter(
      (o) =>
        o.serviceName.toLowerCase().includes(q) || o.orderNumber.toLowerCase().includes(q),
    );
  }, [view, serviceOrders, q]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <StatusTabs
          label="Filter jenis pesanan toko"
          value={view}
          onChange={setView}
          options={[
            { value: "digital", label: "Semua pesanan", count: orderItems.length },
            { value: "service", label: "Pesanan jasa", count: serviceOrders.length },
            { value: "complaints", label: "Komplain aktif", count: openComplaintsCount },
          ]}
        />
        <SearchField
          id="seller-orders-search"
          value={search}
          onChange={setSearch}
          placeholder="Cari nomor order atau nama item..."
          label="Cari pesanan seller"
          className="w-full sm:w-72"
        />
      </div>

      {view === "digital" ? (
        <DetailCard
          title="Pesanan terbaru toko"
          description="Hingga 50 transaksi terbaru milik toko beserta status escrow penerimaan pembeli."
        >
          {ordersPending ? (
            <AdminLoading label="Memuat pesanan..." />
          ) : ordersError ? (
            <AdminError message={ordersError} />
          ) : orderItems.length === 0 ? (
            <EmptyRow message="Belum ada pesanan untuk toko ini." />
          ) : (
            <ResponsiveTableWrap label="Tabel pesanan toko">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead>No. Order</TableHead>
                    <TableHead>Status order</TableHead>
                    <TableHead>Escrow</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Tanggal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredDigital.length === 0 ? (
                    <AdminTableEmptyRow
                      colSpan={6}
                      message="Tidak ada pesanan yang cocok dengan pencarian."
                    />
                  ) : (
                    filteredDigital.map((o: any) => {
                      const rcpt = o.order_id ? receiptStatusByOrderId[String(o.order_id)] : null;
                      return (
                        <TableRow key={o.item_id}>
                          <TableCell className="max-w-[220px] truncate font-medium">
                            {o.item_name}
                            {Number(o.quantity ?? 1) > 1 ? (
                              <span className="ml-1 text-xs text-muted-foreground tabular-nums">
                                x{o.quantity}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            {o.order_id ? (
                              <Link
                                to="/admin/orders/$id"
                                params={{ id: o.order_id }}
                                className="font-mono text-xs text-primary hover:underline"
                              >
                                {o.order_number}
                              </Link>
                            ) : (
                              <span className="font-mono text-xs text-muted-foreground">
                                {o.order_number}
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            <StatusBadge value={o.order_status} kind="order" />
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {rcpt ? (RECEIPT_STATUS_LABEL[rcpt] ?? rcpt) : "-"}
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {formatRupiah(Number(o.total))}
                          </TableCell>
                          <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                            {formatDateTime(o.created_at)}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </ResponsiveTableWrap>
          )}
        </DetailCard>
      ) : (
        <DetailCard
          title={view === "complaints" ? "Komplain jasa terbuka" : "Pesanan jasa marketplace"}
          description="Pantau progres pengerjaan jasa, revisi, tenggat, dan status komplain pembeli."
          actions={
            <Button asChild variant="outline" size="sm" className="min-h-9">
              <Link to="/admin/seller/jasa">Buka mediasi jasa</Link>
            </Button>
          }
        >
          {financeOpsPending ? (
            <AdminLoading label="Memuat pesanan jasa..." />
          ) : serviceOrders.length === 0 ? (
            <EmptyRow message="Belum ada pesanan jasa marketplace untuk toko ini." />
          ) : (
            <ResponsiveTableWrap label="Tabel pesanan jasa seller">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Jasa</TableHead>
                    <TableHead>No. Order</TableHead>
                    <TableHead>Progres</TableHead>
                    <TableHead>Revisi / Tenggat</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredServices.length === 0 ? (
                    <AdminTableEmptyRow
                      colSpan={5}
                      message={
                        view === "complaints"
                          ? "Tidak ada komplain jasa aktif. Kepatuhan toko bersih."
                          : "Tidak ada pesanan jasa yang cocok dengan pencarian."
                      }
                    />
                  ) : (
                    filteredServices.map((so) => (
                      <TableRow key={so.orderId}>
                        <TableCell className="min-w-[180px]">
                          <p className="max-w-[240px] truncate font-medium">{so.serviceName}</p>
                          {so.complaintOpen ? (
                            <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-destructive">
                              <AlertTriangle className="size-3" aria-hidden="true" />
                              Komplain terbuka
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Link
                            to="/admin/orders/$id"
                            params={{ id: so.orderId }}
                            className="font-mono text-xs text-primary hover:underline"
                          >
                            {so.orderNumber}
                          </Link>
                        </TableCell>
                        <TableCell>
                          <StatusBadge
                            value={so.workState}
                            kind="raw"
                            label={WORK_STATE_LABEL[so.workState] ?? so.workState}
                          />
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground tabular-nums">
                          <span>
                            Revisi {so.revisionUsed}/{so.revisionLimit}
                          </span>
                          {so.dueAt ? (
                            <span className="block text-[11px]">
                              Tenggat {formatDateTime(so.dueAt)}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatRupiah(so.total)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </ResponsiveTableWrap>
          )}
        </DetailCard>
      )}
    </div>
  );
}
