import { useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Download,
  ExternalLink,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Send,
  Store,
} from "@/components/icons/lucide-compat";

import { AdminError, AdminLoading, EmptyRow, SearchField } from "@/components/admin/admin-ui";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatRupiah } from "@/lib/format";
import type {
  ResellerAdminItem,
  ResellerAdminState,
  ResellerMarketplaceListing,
  ResellerMarketplaceOrder,
} from "@/lib/lhie-reseller.functions";
import {
  computeSellerAutoPrice,
  parseIdr,
  type SellerRoundStep,
} from "@/lib/reseller-pricing";
import { cn } from "@/lib/utils";

type ListingFilter = "all" | "ready" | "price_issue" | "draft" | "moderation";
type OrderFilter = "all" | "settled" | "processing" | "review";
type PushPricingMode = "percent" | "fixed" | "custom";

const ROUND_OPTIONS: { value: SellerRoundStep; label: string }[] = [
  { value: 100, label: "Rp100" },
  { value: 500, label: "Rp500" },
  { value: 1000, label: "Rp1.000" },
  { value: 1, label: "Rp1" },
];

const JOB_STATE_LABEL: Record<string, string> = {
  awaiting_payment: "Menunggu bayar",
  awaiting_approval: "Menunggu persetujuan",
  approved: "Antre worker",
  processing: "Diproses supplier",
  ready: "Kode terkirim",
  review: "Perlu pemeriksaan",
};

const ORDER_STATUS_LABEL: Record<string, string> = {
  awaiting_payment: "Belum bayar",
  payment_under_review: "Verifikasi bayar",
  paid: "Dibayar",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  refund_requested: "Ajuan refund",
  refund_processing: "Proses refund",
  refunded: "Refund selesai",
  disputed: "Komplain",
};

const onlyDigits = (value: string) => value.replace(/\D/g, "").slice(0, 10);
const onlyDecimal = (value: string) =>
  value
    .replace(",", ".")
    .replace(/[^0-9.]/g, "")
    .replace(/^(\d*\.\d*).*$/, "$1")
    .slice(0, 6);

function idr(value: string | null | undefined) {
  const n = parseIdr(value);
  return n === null ? "-" : formatRupiah(n);
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function csvEscape(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export type AdminPushPayload = {
  storeIds: string[];
  catalogIds: string[];
  pricingMode: PushPricingMode;
  markupValue: number;
  roundTo: SellerRoundStep;
  publish: boolean;
  customName?: string;
  reason?: string;
};

/* ============================== TAB: LISTING MARKETPLACE ============================== */

export function ResellerListingsTab({
  listings,
  migrationReady,
  loading,
  fetching,
  error,
  canManageSellers,
  canPush,
  notifyingCatalogId,
  savingStatus,
  onRefetch,
  onOpenPush,
  onNotifyPriceImpact,
  onChangeListingStatus,
}: {
  listings: ResellerMarketplaceListing[];
  migrationReady: boolean;
  loading: boolean;
  fetching: boolean;
  error?: string | null;
  canManageSellers: boolean;
  canPush: boolean;
  notifyingCatalogId: string | null;
  savingStatus: boolean;
  onRefetch: () => void;
  onOpenPush: () => void;
  onNotifyPriceImpact: (catalogId: string) => void;
  onChangeListingStatus: (payload: {
    productId: string;
    status: "published" | "draft";
    reason: string;
  }) => Promise<boolean>;
}) {
  const [filter, setFilter] = useState<ListingFilter>("all");
  const [storeIdFilter, setStoreIdFilter] = useState("");
  const [search, setSearch] = useState("");
  const [statusTarget, setStatusTarget] = useState<{
    listing: ResellerMarketplaceListing;
    nextStatus: "published" | "draft";
  } | null>(null);

  const storeOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of listings) {
      if (!map.has(l.store_id)) map.set(l.store_id, l.store_name);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "id"));
  }, [listings]);

  const counts = useMemo(() => {
    let ready = 0;
    let priceIssue = 0;
    let draft = 0;
    let moderation = 0;
    for (const l of listings) {
      if (l.checkout_ready) ready += 1;
      if (l.below_cost || l.below_minimum) priceIssue += 1;
      if (l.status !== "published") draft += 1;
      if (l.moderation_status !== "approved") moderation += 1;
    }
    return { all: listings.length, ready, priceIssue, draft, moderation };
  }, [listings]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return listings.filter((l) => {
      if (storeIdFilter && l.store_id !== storeIdFilter) return false;
      if (filter === "ready" && !l.checkout_ready) return false;
      if (filter === "price_issue" && !(l.below_cost || l.below_minimum)) return false;
      if (filter === "draft" && l.status === "published") return false;
      if (filter === "moderation" && l.moderation_status === "approved") return false;
      if (!term) return true;
      return [l.name, l.catalog_name, l.store_name, l.store_slug]
        .filter(Boolean)
        .some((v) => v.toLowerCase().includes(term));
    });
  }, [listings, storeIdFilter, filter, search]);

  if (!migrationReady) {
    return (
      <div
        role="status"
        className="rounded-xl border border-warning/40 bg-warning/10 p-5 text-sm text-foreground"
      >
        <p className="font-semibold">Migrasi monitoring marketplace belum diterapkan di database</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Terapkan migrasi SQL <code className="font-mono">20261206053000_admin_reseller_push_and_marketplace_ops.sql</code>{" "}
          untuk mengaktifkan fitur Push ke Toko Reseller, Monitoring Listing Marketplace, dan
          Riwayat Pesanan Reseller.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-foreground">
            Listing Produk Reseller di Marketplace
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Pantau seluruh produk reseller yang tayang atau tersimpan sebagai draf di etalase toko
            mitra, deteksi harga di bawah modal/minimum, dan kendalikan tayangnya langsung dari
            sini.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPush ? (
            <Button type="button" className="min-h-10" onClick={onOpenPush}>
              <Send className="mr-1.5 size-4" aria-hidden="true" />
              Tambahkan ke Toko Reseller
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="min-h-10"
            onClick={onRefetch}
            disabled={fetching}
          >
            <RefreshCw
              className={cn("mr-1.5 size-4", fetching && "animate-spin")}
              aria-hidden="true"
            />
            Muat ulang
          </Button>
        </div>
      </div>

      {counts.priceIssue > 0 ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/35 bg-destructive/5 px-4 py-3 text-xs text-destructive"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              <strong className="font-semibold">{counts.priceIssue} listing reseller</strong>{" "}
              memiliki harga jual di bawah modal reseller atau batas minimum saat ini sehingga
              otomatis terkunci dari checkout pembeli.
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9 border-destructive/40 text-destructive hover:text-destructive"
            onClick={() => setFilter("price_issue")}
          >
            Lihat yang terdampak
          </Button>
        </div>
      ) : null}

      <search className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="group" aria-label="Filter status listing reseller" className="flex flex-wrap gap-1.5">
          {(
            [
              { key: "all", label: "Semua", count: counts.all },
              { key: "ready", label: "Siap checkout", count: counts.ready },
              { key: "price_issue", label: "Harga < modal/min", count: counts.priceIssue },
              { key: "draft", label: "Draf / dijeda", count: counts.draft },
              { key: "moderation", label: "Moderasi", count: counts.moderation },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filter === f.key
                  ? "border-transparent bg-foreground text-background"
                  : f.key === "price_issue" && f.count > 0
                    ? "border-destructive/40 bg-destructive/5 text-destructive hover:bg-destructive/10"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
              <span className="tabular-nums opacity-75">{f.count}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {storeOptions.length > 1 ? (
            <select
              aria-label="Filter berdasarkan toko reseller"
              value={storeIdFilter}
              onChange={(e) => setStoreIdFilter(e.target.value)}
              className="h-10 rounded-md border border-input bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-48"
            >
              <option value="">Semua toko ({storeOptions.length})</option>
              {storeOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          ) : null}
          <SearchField
            id="reseller-listing-search"
            label="Cari listing reseller"
            value={search}
            onChange={setSearch}
            placeholder="Cari produk atau toko..."
            className="sm:w-64"
          />
        </div>
      </search>

      {loading ? (
        <AdminLoading label="Memuat listing marketplace reseller..." />
      ) : error ? (
        <AdminError message={error} />
      ) : visible.length === 0 ? (
        <EmptyRow
          message={
            listings.length === 0
              ? "Belum ada produk reseller yang ditayangkan di toko mitra. Klik 'Tambahkan ke Toko Reseller' untuk mendorong produk ke marketplace."
              : "Tidak ada listing reseller yang cocok dengan filter ini."
          }
        />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {visible.map((l) => {
            const hasPriceIssue = l.below_cost || l.below_minimum;
            const profit = parseIdr(l.seller_profit_idr) ?? 0;
            const isPublished = l.status === "published";
            return (
              <li
                key={l.product_id}
                className="flex flex-col gap-3 px-4 py-3.5 xl:flex-row xl:items-center xl:px-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold text-foreground">{l.name}</p>
                    <Badge
                      variant={isPublished ? "default" : "secondary"}
                      className={cn(
                        "text-[11px]",
                        isPublished
                          ? "border-transparent bg-success/15 text-success hover:bg-success/15"
                          : "",
                      )}
                    >
                      {isPublished ? "Tayang" : l.status === "draft" ? "Draf" : l.status}
                    </Badge>
                    {hasPriceIssue ? (
                      <Badge variant="destructive" className="text-[11px]">
                        {l.below_cost ? "Harga < modal reseller" : "Harga < batas minimum"}
                      </Badge>
                    ) : l.checkout_ready ? (
                      <Badge
                        variant="outline"
                        className="border-success/40 text-[11px] text-success"
                      >
                        Siap checkout
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[11px] text-muted-foreground">
                        {!l.catalog_enabled
                          ? "Katalog ditutup"
                          : !l.store_reseller_enabled
                            ? "Izin toko nonaktif"
                            : l.moderation_status !== "approved"
                              ? `Moderasi: ${l.moderation_status}`
                              : "Stok / koneksi jeda"}
                      </Badge>
                    )}
                  </div>

                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    Toko:{" "}
                    <Link
                      to="/admin/seller/$id"
                      params={{ id: l.store_id }}
                      className="font-medium text-foreground underline-offset-2 hover:underline"
                    >
                      {l.store_name}
                    </Link>{" "}
                    (/toko/{l.store_slug}) · Katalog: {l.catalog_name} · Terjual{" "}
                    <span className="tabular-nums">{l.sold_count}</span>
                  </p>
                </div>

                <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4 xl:w-[420px] xl:text-right">
                  <div>
                    <dt className="text-muted-foreground">Modal reseller</dt>
                    <dd className="font-semibold tabular-nums">{idr(l.reseller_cost_idr)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Harga jual toko</dt>
                    <dd
                      className={cn(
                        "font-semibold tabular-nums",
                        hasPriceIssue ? "text-destructive" : "text-foreground",
                      )}
                    >
                      {idr(l.effective_price_idr)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Min. jual</dt>
                    <dd className="font-semibold tabular-nums">{idr(l.min_selling_price_idr)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Profit seller</dt>
                    <dd
                      className={cn(
                        "font-semibold tabular-nums",
                        profit < 0 ? "text-destructive" : "text-success",
                      )}
                    >
                      {formatRupiah(profit)}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center gap-2 xl:w-[235px] xl:justify-end">
                  {isPublished ? (
                    <Button asChild variant="ghost" size="sm" className="min-h-9 text-xs">
                      <a
                        href={getPublicWebsiteHref(`/produk/${encodeURIComponent(l.slug)}`)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Etalase
                        <ExternalLink className="ml-1 size-3.5" aria-hidden="true" />
                      </a>
                    </Button>
                  ) : null}

                  {hasPriceIssue ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-9 text-xs"
                      disabled={notifyingCatalogId === l.catalog_id}
                      onClick={() => onNotifyPriceImpact(l.catalog_id)}
                    >
                      <BellRing className="mr-1 size-3.5" aria-hidden="true" />
                      {notifyingCatalogId === l.catalog_id ? "Mengirim..." : "Ingatkan harga"}
                    </Button>
                  ) : null}

                  {canManageSellers ? (
                    isPublished ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-9 text-xs"
                        onClick={() => setStatusTarget({ listing: l, nextStatus: "draft" })}
                      >
                        <PauseCircle className="mr-1 size-3.5" aria-hidden="true" />
                        Jeda
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-9 text-xs"
                        disabled={hasPriceIssue || l.moderation_status !== "approved"}
                        onClick={() => setStatusTarget({ listing: l, nextStatus: "published" })}
                      >
                        <PlayCircle className="mr-1 size-3.5" aria-hidden="true" />
                        Tayangkan
                      </Button>
                    )
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {statusTarget ? (
        <ListingStatusDialog
          listing={statusTarget.listing}
          nextStatus={statusTarget.nextStatus}
          saving={savingStatus}
          onClose={() => setStatusTarget(null)}
          onSubmit={async (reason) => {
            const ok = await onChangeListingStatus({
              productId: statusTarget.listing.product_id,
              status: statusTarget.nextStatus,
              reason,
            });
            if (ok) setStatusTarget(null);
          }}
        />
      ) : null}
    </div>
  );
}

function ListingStatusDialog({
  listing,
  nextStatus,
  saving,
  onClose,
  onSubmit,
}: {
  listing: ResellerMarketplaceListing;
  nextStatus: "published" | "draft";
  saving: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void | Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = reason.trim();
    if (clean.length < 5) {
      setError("Alasan wajib diisi minimal 5 karakter untuk pencatatan audit.");
      reasonRef.current?.focus();
      return;
    }
    setError(null);
    onSubmit(clean);
  }

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {nextStatus === "draft" ? "Jeda listing reseller" : "Tayangkan ulang listing reseller"}
          </DialogTitle>
          <DialogDescription>
            Produk <strong className="text-foreground">{listing.name}</strong> di toko{" "}
            <strong className="text-foreground">{listing.store_name}</strong>. Pemilik toko akan
            menerima notifikasi otomatis bersama alasan ini.
          </DialogDescription>
        </DialogHeader>

        <form id="listing-status-form" className="space-y-3" onSubmit={handleSubmit} noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="listing-status-reason">Alasan perubahan (wajib)</Label>
            <Textarea
              ref={reasonRef}
              id="listing-status-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder={
                nextStatus === "draft"
                  ? "Contoh: Harga jual di bawah batas modal terbaru, perlu penyesuaian."
                  : "Contoh: Harga dan deskripsi sudah sesuai ketentuan marketplace."
              }
              aria-invalid={error ? "true" : "false"}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </form>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
            Batal
          </Button>
          <Button
            type="submit"
            form="listing-status-form"
            variant={nextStatus === "draft" ? "destructive" : "default"}
            className="min-h-11"
            disabled={saving}
          >
            {saving
              ? "Menyimpan..."
              : nextStatus === "draft"
                ? "Jeda ke draf"
                : "Tayangkan di marketplace"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================== TAB: PESANAN & LABA ============================== */

export function ResellerOrdersAndMetricsTab({
  state,
  orders,
  migrationReady,
  loading,
  fetching,
  error,
  topAdoptedItems,
  onRefetch,
}: {
  state: ResellerAdminState;
  orders: ResellerMarketplaceOrder[];
  migrationReady: boolean;
  loading: boolean;
  fetching: boolean;
  error?: string | null;
  topAdoptedItems: ResellerAdminItem[];
  onRefetch: () => void;
}) {
  const [filter, setFilter] = useState<OrderFilter>("all");
  const [storeIdFilter, setStoreIdFilter] = useState("");
  const [search, setSearch] = useState("");

  const storeOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of orders) {
      if (o.store_id && o.store_name && !map.has(o.store_id)) {
        map.set(o.store_id, o.store_name);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "id"));
  }, [orders]);

  const counts = useMemo(() => {
    let settled = 0;
    let processing = 0;
    let review = 0;
    for (const o of orders) {
      if (o.settled) settled += 1;
      if (o.job_state === "review") review += 1;
      else if (o.job_state !== "ready") processing += 1;
    }
    return { all: orders.length, settled, processing, review };
  }, [orders]);

  const visibleOrders = useMemo(() => {
    const term = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (storeIdFilter && o.store_id !== storeIdFilter) return false;
      if (filter === "settled" && !o.settled) return false;
      if (filter === "review" && o.job_state !== "review") return false;
      if (filter === "processing" && (o.job_state === "ready" || o.job_state === "review")) {
        return false;
      }
      if (!term) return true;
      return [o.order_number, o.product_name, o.store_name, o.store_slug]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term));
    });
  }, [orders, storeIdFilter, filter, search]);

  function handleExportCsv() {
    if (visibleOrders.length === 0) return;
    const header = [
      "Nomor Order",
      "Tanggal Bayar",
      "Toko Reseller",
      "Produk",
      "Qty",
      "Harga Pembeli (IDR)",
      "Modal Reseller Platform (IDR)",
      "Biaya Supplier (IDR)",
      "Laba Platform (IDR)",
      "Profit Seller (IDR)",
      "Status Order",
      "Status Pengiriman Kode",
      "Settlement Seller",
    ];
    const rows = visibleOrders.map((o) => [
      o.order_number,
      o.paid_at ?? o.created_at,
      o.store_name ?? "-",
      o.product_name,
      o.quantity,
      o.buyer_total_idr,
      o.reseller_cost_idr,
      o.supplier_cost_idr ?? "",
      o.platform_margin_idr ?? "",
      o.seller_profit_idr,
      o.order_status,
      o.job_state,
      o.settled ? "Cair" : "Belum cair",
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pesanan-reseller-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-3.5 sm:px-5">
          <h2 className="text-base font-bold text-foreground">
            Arus Keuangan Program Reseller
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Ringkasan transaksi produk reseller yang sudah dibayar. Platform menahan modal reseller
            untuk melunasi supplier dan mengambil margin platform, sedangkan profit seller dilepas
            ke saldo toko setelah kode terkirim dan pesanan diterima pembeli.
          </p>
        </div>
        <dl className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-x lg:grid-cols-5 lg:divide-y-0">
          <div className="px-4 py-3.5 sm:px-5">
            <dt className="text-xs text-muted-foreground">Pesanan dibayar</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums">{state.metrics.orders}</dd>
          </div>
          <div className="px-4 py-3.5 sm:px-5">
            <dt className="text-xs text-muted-foreground">Omzet toko seller</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums">
              {idr(state.metrics.gross_sales_idr)}
            </dd>
          </div>
          <div className="px-4 py-3.5 sm:px-5">
            <dt className="text-xs text-muted-foreground">Pendapatan modal reseller</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums">
              {idr(state.metrics.platform_revenue_idr)}
            </dd>
          </div>
          <div className="px-4 py-3.5 sm:px-5">
            <dt className="text-xs text-muted-foreground">Biaya supplier terkirim</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums">
              {idr(state.metrics.supplier_cost_idr)}
            </dd>
          </div>
          <div className="px-4 py-3.5 sm:px-5">
            <dt className="text-xs text-muted-foreground">Profit milik seller</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-success">
              {idr(state.metrics.seller_profit_idr)}
            </dd>
          </div>
        </dl>
      </div>

      {/* RIWAYAT PESANAN RESELLER */}
      <section aria-labelledby="reseller-orders-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id="reseller-orders-heading" className="text-base font-bold text-foreground">
              Riwayat Transaksi Pesanan Reseller
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Audit per transaksi tanpa menampilkan PII pembeli. Gunakan untuk memantau pengiriman
              kode dan pencairan saldo profit seller.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={handleExportCsv}
              disabled={visibleOrders.length === 0}
            >
              <Download className="mr-1.5 size-4" aria-hidden="true" />
              Export CSV ({visibleOrders.length})
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={onRefetch}
              disabled={fetching}
            >
              <RefreshCw
                className={cn("mr-1.5 size-4", fetching && "animate-spin")}
                aria-hidden="true"
              />
              Muat ulang
            </Button>
          </div>
        </div>

        {!migrationReady ? (
          <div
            role="status"
            className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-xs text-foreground"
          >
            Terapkan migrasi SQL <code className="font-mono">20261206053000</code> untuk melihat
            daftar transaksi pesanan reseller secara rinci.
          </div>
        ) : (
          <>
            <search className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div role="group" aria-label="Filter transaksi reseller" className="flex flex-wrap gap-1.5">
                {(
                  [
                    { key: "all", label: "Semua", count: counts.all },
                    { key: "settled", label: "Profit cair", count: counts.settled },
                    { key: "processing", label: "Dalam proses", count: counts.processing },
                    { key: "review", label: "Perlu review", count: counts.review },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={filter === f.key}
                    onClick={() => setFilter(f.key)}
                    className={cn(
                      "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      filter === f.key
                        ? "border-transparent bg-foreground text-background"
                        : f.key === "review" && f.count > 0
                          ? "border-destructive/40 bg-destructive/5 text-destructive"
                          : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {f.label}
                    <span className="tabular-nums opacity-75">{f.count}</span>
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                {storeOptions.length > 1 ? (
                  <select
                    aria-label="Filter pesanan per toko reseller"
                    value={storeIdFilter}
                    onChange={(e) => setStoreIdFilter(e.target.value)}
                    className="h-10 rounded-md border border-input bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-48"
                  >
                    <option value="">Semua toko ({storeOptions.length})</option>
                    {storeOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                <SearchField
                  id="reseller-order-search"
                  label="Cari pesanan reseller"
                  value={search}
                  onChange={setSearch}
                  placeholder="No. order, produk, atau toko..."
                  className="sm:w-64"
                />
              </div>
            </search>

            {loading ? (
              <AdminLoading label="Memuat riwayat pesanan reseller..." />
            ) : error ? (
              <AdminError message={error} />
            ) : visibleOrders.length === 0 ? (
              <EmptyRow
                message={
                  orders.length === 0
                    ? "Belum ada transaksi produk reseller yang tercatat."
                    : "Tidak ada pesanan reseller yang cocok dengan filter ini."
                }
              />
            ) : (
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                {visibleOrders.map((o) => {
                  const platformMargin = parseIdr(o.platform_margin_idr);
                  return (
                    <li
                      key={o.order_id}
                      className="flex flex-col gap-3 px-4 py-3.5 xl:flex-row xl:items-center xl:px-5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to="/admin/orders/$id"
                            params={{ id: o.order_id }}
                            className="font-mono text-sm font-bold text-foreground underline-offset-2 hover:underline"
                          >
                            {o.order_number}
                          </Link>
                          <Badge
                            variant={
                              o.job_state === "review"
                                ? "destructive"
                                : o.job_state === "ready"
                                  ? "default"
                                  : "outline"
                            }
                            className={cn(
                              "text-[11px]",
                              o.job_state === "ready"
                                ? "border-transparent bg-success/15 text-success hover:bg-success/15"
                                : "",
                            )}
                          >
                            {JOB_STATE_LABEL[o.job_state] ?? o.job_state}
                          </Badge>
                          <Badge variant="secondary" className="text-[11px]">
                            {ORDER_STATUS_LABEL[o.order_status] ?? o.order_status}
                          </Badge>
                          {o.settled ? (
                            <Badge
                              variant="outline"
                              className="border-success/40 text-[11px] text-success"
                            >
                              Profit cair
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {o.product_name} (x{o.quantity}) · Toko:{" "}
                          <span className="font-medium text-foreground">
                            {o.store_name ?? "-"}
                          </span>{" "}
                          · {formatDateTime(o.paid_at ?? o.created_at)}
                        </p>
                      </div>

                      <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4 xl:w-[440px] xl:text-right">
                        <div>
                          <dt className="text-muted-foreground">Harga pembeli</dt>
                          <dd className="font-semibold tabular-nums">{idr(o.buyer_total_idr)}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Modal platform</dt>
                          <dd className="font-semibold tabular-nums">{idr(o.reseller_cost_idr)}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Laba platform</dt>
                          <dd
                            className={cn(
                              "font-semibold tabular-nums",
                              platformMargin !== null && platformMargin < 0
                                ? "text-destructive"
                                : platformMargin !== null
                                  ? "text-success"
                                  : "text-muted-foreground",
                            )}
                          >
                            {platformMargin === null ? "-" : formatRupiah(platformMargin)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Profit seller</dt>
                          <dd className="font-semibold tabular-nums text-primary">
                            {idr(o.seller_profit_idr)}
                          </dd>
                        </div>
                      </dl>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-bold text-foreground">
            Produk Reseller Paling Banyak Diadopsi Toko
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Menampilkan produk katalog reseller yang aktif dijual di etalase mitra seller.
          </p>
          {topAdoptedItems.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              Belum ada toko reseller yang menambahkan produk dari katalog.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-border/80">
              {topAdoptedItems.map((item) => {
                const sup = parseIdr(item.supplier_cost_idr);
                const res = parseIdr(item.reseller_cost_idr);
                const margin = sup !== null && res !== null ? res - sup : null;
                return (
                  <li
                    key={item.lhie_product_id}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">
                        {item.default_name ?? item.supplier_name}
                      </p>
                      <p className="tabular-nums text-muted-foreground">
                        Modal reseller {idr(item.reseller_cost_idr)}
                        {margin !== null ? ` · Margin platform ${formatRupiah(margin)}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 font-semibold tabular-nums text-primary">
                      {item.reseller_products} toko
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-bold text-foreground">
            Dua Jalur Penjualan Reseller di Ebrystore
          </h3>
          <dl className="mt-3 space-y-3 text-xs text-muted-foreground">
            <div className="rounded-lg border border-border/80 bg-surface p-3.5">
              <dt className="flex items-center gap-1.5 font-semibold text-foreground">
                <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                Jalur 1: Jual otomatis di etalase toko seller
              </dt>
              <dd className="mt-1 leading-relaxed">
                Produk dapat ditambahkan oleh seller sendiri maupun didorong langsung oleh admin ke
                toko mitra. Pembeli checkout di marketplace, kode terkirim otomatis, dan selisih
                profit masuk ke saldo toko seller setelah pesanan diterima.
              </dd>
            </div>
            <div className="rounded-lg border border-border/80 bg-surface p-3.5">
              <dt className="flex items-center gap-1.5 font-semibold text-foreground">
                <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
                Jalur 2: Beli langsung harga modal reseller
              </dt>
              <dd className="mt-1 leading-relaxed">
                Toko reseller aktif dapat membeli produk resmi platform dengan harga grosir (modal
                reseller) untuk penjualan manual ke pelanggan di luar marketplace.
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}

/* ============================== DIALOG: ADMIN PUSH KE TOKO RESELLER ============================== */

export function AdminPushToMarketplaceDialog({
  enabledItems,
  activeResellerStores,
  initialStoreIds,
  initialCatalogIds,
  saving,
  onClose,
  onSubmit,
}: {
  enabledItems: ResellerAdminItem[];
  activeResellerStores: ResellerAdminState["stores"];
  initialStoreIds?: string[];
  initialCatalogIds?: string[];
  saving: boolean;
  onClose: () => void;
  onSubmit: (payload: AdminPushPayload) => void;
}) {
  const eligibleStores = useMemo(
    () => activeResellerStores.filter((s) => s.status === "active"),
    [activeResellerStores],
  );
  const eligibleCatalogs = useMemo(
    () => enabledItems.filter((i) => i.configured && i.enabled && Boolean(i.catalog_id)),
    [enabledItems],
  );

  const [selectedStoreIds, setSelectedStoreIds] = useState<string[]>(() => {
    if (initialStoreIds && initialStoreIds.length > 0) return initialStoreIds;
    return eligibleStores.length === 1 ? [eligibleStores[0].id] : [];
  });
  const [selectedCatalogIds, setSelectedCatalogIds] = useState<string[]>(() =>
    initialCatalogIds && initialCatalogIds.length > 0 ? initialCatalogIds : [],
  );
  const [catalogSearch, setCatalogSearch] = useState("");
  const [pricingMode, setPricingMode] = useState<PushPricingMode>("percent");
  const [markupInput, setMarkupInput] = useState("20");
  const [roundTo, setRoundTo] = useState<SellerRoundStep>(500);
  const [publish, setPublish] = useState(true);
  const [customName, setCustomName] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const markupRef = useRef<HTMLInputElement>(null);
  const customNameRef = useRef<HTMLInputElement>(null);

  const singleItem = useMemo(() => {
    if (selectedCatalogIds.length !== 1) return null;
    return eligibleCatalogs.find((i) => i.catalog_id === selectedCatalogIds[0]) ?? null;
  }, [eligibleCatalogs, selectedCatalogIds]);

  const filteredCatalogs = useMemo(() => {
    const term = catalogSearch.trim().toLowerCase();
    if (!term) return eligibleCatalogs;
    return eligibleCatalogs.filter((i) =>
      [i.default_name, i.supplier_name, i.plan_label]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term)),
    );
  }, [eligibleCatalogs, catalogSearch]);

  const parsedValue = useMemo(() => {
    const raw = markupInput.trim();
    if (raw === "") return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }, [markupInput]);

  const totalOperations = selectedStoreIds.length * selectedCatalogIds.length;

  function toggleStore(id: string) {
    setError(null);
    setSelectedStoreIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function toggleCatalog(catalogId: string) {
    setError(null);
    setSelectedCatalogIds((prev) => {
      const next = prev.includes(catalogId)
        ? prev.filter((x) => x !== catalogId)
        : [...prev, catalogId];
      if (next.length > 1 && pricingMode === "custom") {
        setPricingMode("percent");
        setMarkupInput("20");
      }
      return next;
    });
  }

  function handlePricingModeChange(next: PushPricingMode) {
    setPricingMode(next);
    setError(null);
    if (next === "percent") {
      setMarkupInput("20");
    } else if (next === "fixed") {
      setMarkupInput("5000");
    } else if (singleItem) {
      const cost = parseIdr(singleItem.reseller_cost_idr) ?? 0;
      const min = parseIdr(singleItem.min_selling_price_idr);
      const suggested = computeSellerAutoPrice(cost, min, {
        mode: "percent",
        value: 20,
        roundTo: 500,
      }).price;
      setMarkupInput(String(suggested));
    }
  }

  function computePreviewPrice(item: ResellerAdminItem): {
    price: number;
    profit: number;
    invalidCustom?: boolean;
  } {
    const cost = parseIdr(item.reseller_cost_idr) ?? 0;
    const min = parseIdr(item.min_selling_price_idr);
    if (pricingMode === "custom") {
      const p = Math.trunc(parsedValue);
      const floor = Math.max(cost, min ?? 0);
      return { price: p, profit: p - cost, invalidCustom: p < floor };
    }
    const calc = computeSellerAutoPrice(cost, min, {
      mode: pricingMode,
      value: parsedValue,
      roundTo,
    });
    return { price: calc.price, profit: calc.profit };
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedStoreIds.length === 0) {
      setError("Pilih minimal 1 toko reseller aktif.");
      return;
    }
    if (selectedCatalogIds.length === 0) {
      setError("Pilih minimal 1 produk dari katalog reseller.");
      return;
    }
    if (totalOperations > 50) {
      setError(
        `Terlalu banyak kombinasi (${totalOperations}). Maksimal 50 kombinasi toko x produk sekali proses.`,
      );
      return;
    }
    if (markupInput.trim() === "" || !Number.isFinite(Number(markupInput))) {
      setError("Isi nilai markup atau harga jual terlebih dahulu.");
      markupRef.current?.focus();
      return;
    }
    if (pricingMode === "percent" && parsedValue > 500) {
      setError("Markup persen maksimal 500%.");
      markupRef.current?.focus();
      return;
    }
    if (pricingMode === "custom" && singleItem) {
      const cost = parseIdr(singleItem.reseller_cost_idr) ?? 0;
      const min = parseIdr(singleItem.min_selling_price_idr);
      const floor = Math.max(cost, min ?? 0);
      if (Math.trunc(parsedValue) < floor) {
        setError(`Harga custom minimal ${formatRupiah(floor)} (sesuai modal/minimum).`);
        markupRef.current?.focus();
        return;
      }
    }
    const cleanName = customName.trim();
    if (selectedCatalogIds.length === 1 && cleanName !== "") {
      if (cleanName.length < 3) {
        setError("Nama produk custom minimal 3 karakter.");
        customNameRef.current?.focus();
        return;
      }
      if (/lhie/i.test(cleanName)) {
        setError("Nama produk untuk marketplace tidak boleh menyebut nama supplier.");
        customNameRef.current?.focus();
        return;
      }
    }

    setError(null);
    onSubmit({
      storeIds: selectedStoreIds,
      catalogIds: selectedCatalogIds,
      pricingMode,
      markupValue: parsedValue,
      roundTo,
      publish,
      customName: selectedCatalogIds.length === 1 && cleanName ? cleanName : undefined,
      reason: reason.trim() || undefined,
    });
  }

  const previewItems = eligibleCatalogs
    .filter((i) => i.catalog_id && selectedCatalogIds.includes(i.catalog_id))
    .slice(0, 5);

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Tambahkan Produk Reseller ke Marketplace</DialogTitle>
          <DialogDescription>
            Pilih toko mitra reseller aktif dan produk katalog reseller untuk langsung ditambahkan
            ke etalase mereka. Produk yang sudah ada di toko tujuan akan dilewati otomatis.
          </DialogDescription>
        </DialogHeader>

        {eligibleStores.length === 0 || eligibleCatalogs.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface p-4 text-sm text-muted-foreground">
            {eligibleStores.length === 0
              ? "Belum ada toko reseller aktif. Aktifkan izin minimal 1 toko di tab Toko Reseller & Izin terlebih dahulu."
              : "Belum ada produk katalog reseller yang dibuka. Buka produk di tab Katalog & Harga terlebih dahulu."}
          </div>
        ) : (
          <form id="admin-push-reseller-form" className="space-y-5" onSubmit={handleSubmit} noValidate>
            {/* 1. Pilih Toko Reseller */}
            <fieldset className="space-y-2 rounded-lg border border-border p-3.5">
              <div className="flex items-center justify-between gap-2">
                <legend className="px-1 text-sm font-semibold text-foreground">
                  1. Toko reseller tujuan ({selectedStoreIds.length}/{eligibleStores.length})
                </legend>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => setSelectedStoreIds(eligibleStores.slice(0, 20).map((s) => s.id))}
                  >
                    Pilih semua
                  </Button>
                  {selectedStoreIds.length > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => setSelectedStoreIds([])}
                    >
                      Kosongkan
                    </Button>
                  ) : null}
                </div>
              </div>
              <div className="grid max-h-36 gap-1.5 overflow-y-auto sm:grid-cols-2">
                {eligibleStores.map((store) => {
                  const checked = selectedStoreIds.includes(store.id);
                  return (
                    <label
                      key={store.id}
                      className={cn(
                        "flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-xs transition-colors",
                        checked
                          ? "border-primary bg-primary/5 font-medium text-foreground"
                          : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleStore(store.id)}
                        className="size-4 shrink-0 accent-[var(--color-primary)]"
                      />
                      <Store className="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{store.name}</span>
                      <span className="shrink-0 tabular-nums text-[11px] opacity-70">
                        {store.reseller_products} prod
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* 2. Pilih Produk Katalog Reseller */}
            <fieldset className="space-y-2.5 rounded-lg border border-border p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <legend className="px-1 text-sm font-semibold text-foreground">
                  2. Produk katalog reseller ({selectedCatalogIds.length}/{eligibleCatalogs.length})
                </legend>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() =>
                      setSelectedCatalogIds(
                        filteredCatalogs
                          .map((i) => i.catalog_id!)
                          .slice(0, 25),
                      )
                    }
                  >
                    Pilih semua (maks 25)
                  </Button>
                  {selectedCatalogIds.length > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => setSelectedCatalogIds([])}
                    >
                      Kosongkan
                    </Button>
                  ) : null}
                </div>
              </div>

              <Input
                type="search"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Cari produk katalog reseller..."
                aria-label="Cari produk katalog reseller untuk ditambahkan"
                className="min-h-10 text-xs"
              />

              <div className="max-h-44 divide-y divide-border/70 overflow-y-auto rounded-md border border-border">
                {filteredCatalogs.map((item) => {
                  const cid = item.catalog_id!;
                  const checked = selectedCatalogIds.includes(cid);
                  const preview = computePreviewPrice(item);
                  return (
                    <label
                      key={cid}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs",
                        checked ? "bg-primary/5" : "hover:bg-surface",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCatalog(cid)}
                          className="size-4 shrink-0 accent-[var(--color-primary)]"
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-foreground">
                            {item.default_name ?? item.supplier_name}
                          </span>
                          <span className="block truncate text-[11px] text-muted-foreground tabular-nums">
                            Modal reseller {idr(item.reseller_cost_idr)}
                            {item.min_selling_price_idr
                              ? ` · Min. ${idr(item.min_selling_price_idr)}`
                              : ""}
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 text-right tabular-nums">
                        <span className="block font-semibold text-foreground">
                          {formatRupiah(preview.price)}
                        </span>
                        <span
                          className={cn(
                            "block text-[11px]",
                            preview.invalidCustom ? "text-destructive" : "text-success",
                          )}
                        >
                          Profit seller {formatRupiah(preview.profit)}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* 3. Harga & Status Etalase */}
            <div className="grid gap-4 sm:grid-cols-2">
              <fieldset className="space-y-2 rounded-lg border border-border p-3">
                <legend className="px-1 text-xs font-semibold text-foreground">
                  3. Skema harga jual di etalase
                </legend>
                <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="radio"
                    name="push-pricing-mode"
                    checked={pricingMode === "percent"}
                    onChange={() => handlePricingModeChange("percent")}
                    className="size-4 accent-[var(--color-primary)]"
                  />
                  Markup persentase dari modal (%)
                </label>
                <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="radio"
                    name="push-pricing-mode"
                    checked={pricingMode === "fixed"}
                    onChange={() => handlePricingModeChange("fixed")}
                    className="size-4 accent-[var(--color-primary)]"
                  />
                  Markup nominal tetap (+Rp)
                </label>
                {selectedCatalogIds.length === 1 ? (
                  <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs">
                    <input
                      type="radio"
                      name="push-pricing-mode"
                      checked={pricingMode === "custom"}
                      onChange={() => handlePricingModeChange("custom")}
                      className="size-4 accent-[var(--color-primary)]"
                    />
                    Harga jual custom satuan (Rp)
                  </label>
                ) : null}

                <div className="pt-1">
                  <Label htmlFor="push-markup-value" className="text-xs">
                    {pricingMode === "percent"
                      ? "Persentase markup (%)"
                      : pricingMode === "fixed"
                        ? "Nominal profit seller (Rp)"
                        : "Harga jual satuan (Rp)"}
                  </Label>
                  <Input
                    ref={markupRef}
                    id="push-markup-value"
                    value={markupInput}
                    onChange={(e) =>
                      setMarkupInput(
                        pricingMode === "percent"
                          ? onlyDecimal(e.target.value)
                          : onlyDigits(e.target.value),
                      )
                    }
                    inputMode={pricingMode === "percent" ? "decimal" : "numeric"}
                    className="mt-1 min-h-10 tabular-nums"
                  />
                </div>
              </fieldset>

              <div className="space-y-3">
                <fieldset className="space-y-2 rounded-lg border border-border p-3">
                  <legend className="px-1 text-xs font-semibold text-foreground">
                    4. Status di etalase toko seller
                  </legend>
                  <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs">
                    <input
                      type="radio"
                      name="push-publish"
                      checked={publish}
                      onChange={() => setPublish(true)}
                      className="size-4 accent-[var(--color-primary)]"
                    />
                    Langsung tayang di marketplace
                  </label>
                  <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs">
                    <input
                      type="radio"
                      name="push-publish"
                      checked={!publish}
                      onChange={() => setPublish(false)}
                      className="size-4 accent-[var(--color-primary)]"
                    />
                    Simpan sebagai draf (seller review dulu)
                  </label>
                </fieldset>

                {pricingMode !== "custom" ? (
                  <fieldset className="space-y-1.5 rounded-lg border border-border p-3">
                    <legend className="px-1 text-xs font-semibold text-foreground">
                      Pembulatan ke atas
                    </legend>
                    <div className="grid grid-cols-2 gap-1.5">
                      {ROUND_OPTIONS.map((opt) => (
                        <label
                          key={opt.value}
                          className="flex min-h-8 cursor-pointer items-center gap-1.5 text-xs"
                        >
                          <input
                            type="radio"
                            name="push-round"
                            checked={roundTo === opt.value}
                            onChange={() => setRoundTo(opt.value)}
                            className="size-3.5 accent-[var(--color-primary)]"
                          />
                          {opt.label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ) : null}
              </div>
            </div>

            {selectedCatalogIds.length === 1 ? (
              <div className="space-y-1.5">
                <Label htmlFor="push-custom-name" className="text-xs">
                  Nama produk custom di etalase (opsional, kosongkan untuk nama katalog)
                </Label>
                <Input
                  ref={customNameRef}
                  id="push-custom-name"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  maxLength={160}
                  placeholder={singleItem?.default_name ?? "Nama produk white-label"}
                  className="min-h-10"
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="push-reason" className="text-xs">
                Catatan audit admin (opsional)
              </Label>
              <Input
                id="push-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
                placeholder="Contoh: Onboarding awal katalog unggulan untuk mitra baru"
                className="min-h-10"
              />
            </div>

            {previewItems.length > 0 && selectedStoreIds.length > 0 ? (
              <div className="rounded-lg border border-border bg-surface p-3 text-xs">
                <p className="font-semibold text-foreground">
                  Ringkasan: {selectedCatalogIds.length} produk x {selectedStoreIds.length} toko (
                  <span className="tabular-nums">{totalOperations}</span> listing,{" "}
                  {publish ? "langsung tayang" : "draf"})
                </p>
                <ul className="mt-1.5 space-y-1 text-muted-foreground">
                  {previewItems.map((it) => {
                    const p = computePreviewPrice(it);
                    return (
                      <li key={it.catalog_id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{it.default_name ?? it.supplier_name}</span>
                        <span className="shrink-0 tabular-nums text-foreground">
                          Jual {formatRupiah(p.price)} (profit {formatRupiah(p.profit)})
                        </span>
                      </li>
                    );
                  })}
                  {selectedCatalogIds.length > previewItems.length ? (
                    <li className="text-[11px]">
                      + {selectedCatalogIds.length - previewItems.length} produk lainnya...
                    </li>
                  ) : null}
                </ul>
              </div>
            ) : null}

            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </form>
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
            Batal
          </Button>
          {eligibleStores.length > 0 && eligibleCatalogs.length > 0 ? (
            <Button
              type="submit"
              form="admin-push-reseller-form"
              className="min-h-11"
              disabled={saving || totalOperations === 0}
            >
              {saving
                ? "Menambahkan ke marketplace..."
                : `Tambahkan (${totalOperations} listing)`}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
