import { useMemo, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { AdminLoading, EmptyRow, SearchField } from "@/components/admin/admin-ui";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatRupiah } from "@/lib/format";
import {
  bulkOpenResellerCatalog,
  loadResellerAdmin,
  saveResellerAutoSync,
  saveResellerCatalogItem,
  type ResellerAdminItem,
  type ResellerAdminState,
  type ResellerAutoSyncConfig,
} from "@/lib/lhie-reseller.functions";
import { computeAutoResellerPricing, parseIdr, sanitizeResellerName } from "@/lib/reseller-pricing";
import { cn } from "@/lib/utils";

type Filter = "all" | "active" | "unset";

const SELECT_CLASS =
  "h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const onlyDigits = (value: string) => value.replace(/\D/g, "").slice(0, 10);
const onlyPercent = (value: string) =>
  value
    .replace(",", ".")
    .replace(/[^0-9.]/g, "")
    .replace(/^(\d*\.\d*).*$/, "$1")
    .slice(0, 6);

function percentToBps(raw: string): number | null {
  if (raw.trim() === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

function bpsToPercentStr(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return "";
  const pct = bps / 100;
  return Number.isInteger(pct) ? String(pct) : String(pct);
}

function idr(value: string | null | undefined) {
  const n = parseIdr(value);
  return n === null ? "-" : formatRupiah(n);
}

/** Nilai awal yang aman: batas modal = harga supplier + 5%, modal reseller = batas + 15%. */
function defaultsFor(item: ResellerAdminItem, autoSync?: ResellerAutoSyncConfig) {
  const supplier = parseIdr(item.supplier_cost_idr) ?? 0;
  const auto = computeAutoResellerPricing(supplier, {
    bufferBps: autoSync?.buffer_bps ?? 500,
    markupBps: autoSync?.markup_bps ?? 1500,
    minMarginBps: autoSync?.min_margin_bps ?? null,
  });
  const maxCost = parseIdr(item.max_supplier_cost_idr) ?? auto.maxSupplierCostIdr;
  const resellerCost = parseIdr(item.reseller_cost_idr) ?? auto.resellerCostIdr;
  const minPrice =
    item.min_selling_price_idr ??
    (!item.configured && auto.minSellingPriceIdr !== null ? String(auto.minSellingPriceIdr) : "");
  return {
    enabled: item.configured ? item.enabled : true,
    name:
      item.default_name ??
      sanitizeResellerName(item.supplier_name ?? "", item.plan_label, item.lhie_product_id),
    shortDescription: item.default_short_description ?? "",
    description: item.default_description ?? "",
    categoryId:
      item.default_category_id ?? (!item.configured ? (autoSync?.default_category_id ?? "") : ""),
    thumbnailUrl: item.default_thumbnail_url ?? "",
    maxCost: maxCost > 0 ? String(maxCost) : "",
    resellerCost: resellerCost > 0 ? String(resellerCost) : "",
    minPrice,
  };
}

export function LhieResellerPanel() {
  const qc = useQueryClient();
  const load = useServerFn(loadResellerAdmin);
  const save = useServerFn(saveResellerCatalogItem);
  const bulkOpen = useServerFn(bulkOpenResellerCatalog);
  const saveAutoSync = useServerFn(saveResellerAutoSync);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<ResellerAdminItem | null>(null);
  const [bulkOpenDialog, setBulkOpenDialog] = useState(false);

  const query = useQuery({
    queryKey: ["lhie-reseller-admin"],
    queryFn: () => load(),
  });

  const result = query.data;
  const state: ResellerAdminState | null = result && result.ok ? result.state : null;

  const items = useMemo(() => {
    if (!state) return [];
    const term = search.trim().toLowerCase();
    return state.items.filter((item) => {
      if (filter === "active" && !(item.configured && item.enabled)) return false;
      if (filter === "unset" && item.configured) return false;
      if (!term) return true;
      return [item.supplier_name, item.default_name, item.plan_label, item.lhie_product_id]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term));
    });
  }, [state, filter, search]);

  const counts = useMemo(() => {
    const all = state?.items ?? [];
    const eligibleUnsetAll = all.filter(
      (i) => !i.configured && (parseIdr(i.supplier_cost_idr) ?? 0) > 0,
    ).length;
    const eligibleUnsetAvailable = all.filter(
      (i) => !i.configured && i.supplier_available && (parseIdr(i.supplier_cost_idr) ?? 0) > 0,
    ).length;
    return {
      all: all.length,
      active: all.filter((i) => i.configured && i.enabled).length,
      unset: all.filter((i) => !i.configured).length,
      eligibleUnsetAll,
      eligibleUnsetAvailable,
    };
  }, [state]);

  const sampleItem = useMemo(() => {
    const all = state?.items ?? [];
    return (
      all.find(
        (i) => !i.configured && i.supplier_available && (parseIdr(i.supplier_cost_idr) ?? 0) > 0,
      ) ??
      all.find((i) => (parseIdr(i.supplier_cost_idr) ?? 0) > 0) ??
      null
    );
  }, [state]);

  const mutation = useMutation({
    mutationFn: (payload: SavePayload) => save({ data: payload }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Katalog reseller disimpan.");
      setEditing(null);
      await qc.invalidateQueries({ queryKey: ["lhie-reseller-admin"] });
    },
    onError: () => toast.error("Katalog reseller gagal disimpan."),
  });

  const bulkMutation = useMutation({
    mutationFn: (payload: BulkPayload) => bulkOpen({ data: payload }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { inserted, updated } = res.result;
      if (inserted === 0 && updated === 0) {
        toast.info("Tidak ada produk baru yang perlu dibuka atau diperbarui.");
      } else {
        const parts: string[] = [];
        if (inserted > 0) parts.push(`${inserted} produk dibuka ke Katalog Reseller`);
        if (updated > 0) parts.push(`${updated} harga produk diperbarui`);
        toast.success(`${parts.join(", ")}.`);
      }
      setBulkOpenDialog(false);
      await qc.invalidateQueries({ queryKey: ["lhie-reseller-admin"] });
    },
    onError: () => toast.error("Gagal membuka produk massal ke katalog reseller."),
  });

  const autoSyncMutation = useMutation({
    mutationFn: (payload: AutoSyncPayload) => saveAutoSync({ data: payload }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const extra =
        res.result.inserted > 0
          ? ` ${res.result.inserted} produk baru langsung dibuka ke Katalog Reseller.`
          : "";
      toast.success(
        (res.result.enabled
          ? "Auto-masuk katalog reseller aktif."
          : "Auto-masuk katalog reseller dimatikan.") + extra,
      );
      await qc.invalidateQueries({ queryKey: ["lhie-reseller-admin"] });
    },
    onError: () => toast.error("Pengaturan auto-masuk reseller gagal disimpan."),
  });

  if (query.isPending) return <AdminLoading label="Memuat katalog reseller..." />;
  if (!result || !result.ok || !state) {
    return (
      <div className="rounded-xl border border-border bg-card p-5 text-sm">
        <p className="font-semibold text-foreground">Katalog reseller belum bisa dimuat</p>
        <p className="mt-1 text-muted-foreground">
          {result && !result.ok ? result.error : "Coba muat ulang halaman."}
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-3 min-h-11"
          onClick={() => void query.refetch()}
        >
          Coba lagi
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-3.5 sm:px-5">
          <h2 className="text-base font-bold">Penjualan lewat reseller</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Pembeli membayar penuh ke Ebrystore. Modal reseller ditahan platform, sisanya masuk
            saldo toko setelah kode terkirim dan pesanan diterima.
          </p>
        </div>
        <dl className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-4 sm:divide-y-0">
          <div className="px-4 py-3 sm:px-5">
            <dt className="text-xs text-muted-foreground">Pesanan dibayar</dt>
            <dd className="mt-1 text-base font-bold tabular-nums">{state.metrics.orders}</dd>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <dt className="text-xs text-muted-foreground">Omzet toko reseller</dt>
            <dd className="mt-1 text-base font-bold tabular-nums">
              {idr(state.metrics.gross_sales_idr)}
            </dd>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <dt className="text-xs text-muted-foreground">Modal reseller (platform)</dt>
            <dd className="mt-1 text-base font-bold tabular-nums">
              {idr(state.metrics.platform_revenue_idr)}
            </dd>
            <dd className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
              Biaya supplier terkirim {idr(state.metrics.supplier_cost_idr)}
            </dd>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <dt className="text-xs text-muted-foreground">Profit milik seller</dt>
            <dd className="mt-1 text-base font-bold tabular-nums">
              {idr(state.metrics.seller_profit_idr)}
            </dd>
          </div>
        </dl>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <section aria-labelledby="reseller-catalog-heading" className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="reseller-catalog-heading" className="text-base font-bold">
                Produk yang dibuka untuk reseller
              </h2>
              <p className="text-xs text-muted-foreground">
                Seller melihat nama, deskripsi, gambar, dan modal reseller. SKU dan harga supplier
                tidak ditampilkan ke seller.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                className="min-h-11"
                onClick={() => setBulkOpenDialog(true)}
                disabled={state.items.length === 0}
              >
                {counts.eligibleUnsetAvailable > 0
                  ? `Buka semua (${counts.eligibleUnsetAvailable})`
                  : "Buka massal"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => void query.refetch()}
                disabled={query.isFetching}
              >
                {query.isFetching ? "Memuat..." : "Muat ulang"}
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="group"
              aria-label="Filter katalog reseller"
              className="flex flex-wrap gap-1.5"
            >
              {(
                [
                  { key: "all", label: "Semua", count: counts.all },
                  { key: "active", label: "Dibuka", count: counts.active },
                  { key: "unset", label: "Belum diatur", count: counts.unset },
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
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {f.label}
                  <span className="tabular-nums opacity-75">{f.count}</span>
                </button>
              ))}
            </div>
            <SearchField
              id="reseller-search"
              label="Cari produk supplier"
              value={search}
              onChange={setSearch}
              placeholder="Nama produk atau SKU"
              className="sm:w-64"
            />
          </div>

          {items.length === 0 ? (
            <EmptyRow
              message={
                state.items.length === 0
                  ? "Katalog supplier kosong. Ambil katalog terbaru di tab Katalog & Kalkulator."
                  : "Tidak ada produk pada filter ini."
              }
            />
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {items.map((item) => {
                const supplierCost = parseIdr(item.supplier_cost_idr);
                const resellerCost = parseIdr(item.reseller_cost_idr);
                const margin =
                  supplierCost !== null && resellerCost !== null
                    ? resellerCost - supplierCost
                    : null;
                return (
                  <li
                    key={item.lhie_product_id}
                    className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {item.default_name ?? item.supplier_name ?? `SKU ${item.lhie_product_id}`}
                        </p>
                        {item.configured ? (
                          <span
                            className={cn(
                              "rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                              item.enabled
                                ? "bg-success/12 text-success"
                                : "bg-muted text-muted-foreground",
                            )}
                          >
                            {item.enabled ? "Dibuka" : "Ditutup"}
                          </span>
                        ) : null}
                        {!item.supplier_available ? (
                          <span className="rounded-md bg-warning/15 px-1.5 py-0.5 text-[11px] font-medium text-warning-foreground dark:text-warning">
                            Stok supplier kosong
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        Supplier: {item.supplier_name ?? "-"}
                        {item.plan_label ? ` · ${item.plan_label}` : ""} · SKU{" "}
                        <span className="font-mono">#{item.lhie_product_id}</span>
                        {item.stock_available !== null ? ` · Stok ${item.stock_available}` : ""}
                      </p>
                    </div>
                    <dl className="grid grid-cols-3 gap-4 text-xs sm:w-[340px] sm:text-right">
                      <div>
                        <dt className="text-muted-foreground">Harga supplier</dt>
                        <dd className="font-semibold tabular-nums">
                          {idr(item.supplier_cost_idr)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Modal reseller</dt>
                        <dd className="font-semibold tabular-nums">
                          {idr(item.reseller_cost_idr)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Margin platform</dt>
                        <dd
                          className={cn(
                            "font-semibold tabular-nums",
                            margin !== null && margin < 0 && "text-destructive",
                          )}
                        >
                          {margin === null ? "-" : formatRupiah(margin)}
                        </dd>
                      </div>
                    </dl>
                    <div className="flex items-center gap-3 sm:w-[150px] sm:justify-end">
                      {item.configured ? (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {item.reseller_products} toko
                        </span>
                      ) : null}
                      <Button
                        type="button"
                        variant={item.configured ? "outline" : "default"}
                        className="min-h-10"
                        onClick={() => setEditing(item)}
                      >
                        {item.configured ? "Ubah" : "Buka untuk reseller"}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside aria-labelledby="reseller-stores-heading" className="space-y-6">
          <AutoSyncCard
            key={JSON.stringify(state.auto_sync ?? null)}
            config={state.auto_sync}
            categories={state.categories}
            eligibleUnsetAvailable={counts.eligibleUnsetAvailable}
            saving={autoSyncMutation.isPending}
            onSave={(payload) => autoSyncMutation.mutate(payload)}
          />

          <div className="space-y-3">
            <div>
              <h2 id="reseller-stores-heading" className="text-base font-bold">
                Toko reseller
              </h2>
              <p className="text-xs text-muted-foreground">
                Izin diberikan per toko dari halaman detail seller.
              </p>
            </div>
            {state.stores.length === 0 ? (
              <EmptyRow message="Belum ada toko yang diizinkan menjadi reseller." />
            ) : (
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                {state.stores.map((store) => (
                  <li key={store.id}>
                    <Link
                      to="/admin/seller/$id"
                      params={{ id: store.id }}
                      className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-foreground">
                          {store.name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          /toko/{store.slug}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {store.reseller_products} produk
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {editing ? (
        <ResellerItemDialog
          key={editing.lhie_product_id}
          item={editing}
          autoSync={state.auto_sync}
          categories={state.categories}
          saving={mutation.isPending}
          onClose={() => setEditing(null)}
          onSubmit={(payload) => mutation.mutate(payload)}
        />
      ) : null}

      {bulkOpenDialog ? (
        <BulkOpenResellerDialog
          autoSync={state.auto_sync}
          categories={state.categories}
          eligibleUnsetAvailable={counts.eligibleUnsetAvailable}
          eligibleUnsetAll={counts.eligibleUnsetAll}
          sampleItem={sampleItem}
          saving={bulkMutation.isPending}
          onClose={() => setBulkOpenDialog(false)}
          onSubmit={(payload) => bulkMutation.mutate(payload)}
        />
      ) : null}
    </div>
  );
}

type SavePayload = {
  lhieProductId: string;
  enabled: boolean;
  defaultName: string;
  defaultShortDescription?: string;
  defaultDescription?: string;
  defaultCategoryId?: string | null;
  defaultThumbnailUrl?: string;
  maxSupplierCostIdr: number;
  resellerCostIdr: number;
  minSellingPriceIdr?: number | null;
};

type BulkPayload = {
  bufferBps: number;
  markupBps: number;
  minMarginBps: number | null;
  defaultCategoryId: string | null;
  onlyAvailable: boolean;
  updateExistingPrices: boolean;
};

type AutoSyncPayload = {
  enabled: boolean;
  bufferBps: number;
  markupBps: number;
  minMarginBps: number | null;
  defaultCategoryId: string | null;
  syncNow: boolean;
};

function AutoSyncCard({
  config,
  categories,
  eligibleUnsetAvailable,
  saving,
  onSave,
}: {
  config?: ResellerAutoSyncConfig;
  categories: ResellerAdminState["categories"];
  eligibleUnsetAvailable: number;
  saving: boolean;
  onSave: (payload: AutoSyncPayload) => void;
}) {
  const [enabled, setEnabled] = useState(config?.enabled ?? false);
  const [bufferPct, setBufferPct] = useState(bpsToPercentStr(config?.buffer_bps ?? 500));
  const [markupPct, setMarkupPct] = useState(bpsToPercentStr(config?.markup_bps ?? 1500));
  const [minMarginPct, setMinMarginPct] = useState(bpsToPercentStr(config?.min_margin_bps));
  const [categoryId, setCategoryId] = useState(config?.default_category_id ?? "");
  const [syncNow, setSyncNow] = useState(eligibleUnsetAvailable > 0);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const bufferBps = percentToBps(bufferPct);
    const markupBps = percentToBps(markupPct);
    const minMarginBps = minMarginPct.trim() === "" ? null : percentToBps(minMarginPct);
    if (bufferBps === null || bufferBps > 10000) {
      return setError("Buffer batas modal harus antara 0% sampai 100%.");
    }
    if (markupBps === null || markupBps > 50000) {
      return setError("Margin platform harus antara 0% sampai 500%.");
    }
    if (minMarginPct.trim() !== "" && (minMarginBps === null || minMarginBps > 50000)) {
      return setError("Margin minimum seller harus antara 0% sampai 500%.");
    }
    setError(null);
    onSave({
      enabled,
      bufferBps,
      markupBps,
      minMarginBps,
      defaultCategoryId: categoryId || null,
      syncNow: enabled && syncNow,
    });
  }

  return (
    <section
      aria-labelledby="reseller-autosync-heading"
      className="rounded-xl border border-border bg-card p-4"
    >
      <form className="space-y-3.5" onSubmit={handleSubmit} noValidate>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="reseller-autosync-heading" className="text-sm font-bold text-foreground">
              Auto-masuk saat sinkron
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              SKU baru yang tersedia otomatis dibuka ke Katalog Reseller tiap sinkron katalog tanpa
              menimpa item yang sudah diatur.
            </p>
          </div>
          <Switch
            id="reseller-autosync-switch"
            aria-label="Aktifkan auto-masuk katalog reseller saat sinkron"
            checked={enabled}
            onCheckedChange={setEnabled}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <Label htmlFor="auto-buffer" className="text-xs">
              Buffer modal (%)
            </Label>
            <Input
              id="auto-buffer"
              name="buffer_pct"
              value={bufferPct}
              onChange={(e) => setBufferPct(onlyPercent(e.target.value))}
              inputMode="decimal"
              className="min-h-10 tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="auto-markup" className="text-xs">
              Margin platform (%)
            </Label>
            <Input
              id="auto-markup"
              name="markup_pct"
              value={markupPct}
              onChange={(e) => setMarkupPct(onlyPercent(e.target.value))}
              inputMode="decimal"
              className="min-h-10 tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <Label htmlFor="auto-min-margin" className="text-xs">
              Min seller (%)
            </Label>
            <Input
              id="auto-min-margin"
              name="min_margin_pct"
              value={minMarginPct}
              onChange={(e) => setMinMarginPct(onlyPercent(e.target.value))}
              inputMode="decimal"
              placeholder="Opsional"
              className="min-h-10 tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="auto-category" className="text-xs">
              Kategori bawaan
            </Label>
            <select
              id="auto-category"
              name="default_category_id"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Tanpa kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {enabled && eligibleUnsetAvailable > 0 ? (
          <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              name="sync_now"
              checked={syncNow}
              onChange={(e) => setSyncNow(e.target.checked)}
              className="size-4 accent-[var(--color-primary)]"
            />
            Sekaligus buka {eligibleUnsetAvailable} SKU belum diatur sekarang
          </label>
        ) : null}

        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}

        <Button type="submit" variant="outline" className="min-h-10 w-full" disabled={saving}>
          {saving ? "Menyimpan..." : "Simpan aturan otomatis"}
        </Button>
      </form>
    </section>
  );
}

function BulkOpenResellerDialog({
  autoSync,
  categories,
  eligibleUnsetAvailable,
  eligibleUnsetAll,
  sampleItem,
  saving,
  onClose,
  onSubmit,
}: {
  autoSync?: ResellerAutoSyncConfig;
  categories: ResellerAdminState["categories"];
  eligibleUnsetAvailable: number;
  eligibleUnsetAll: number;
  sampleItem: ResellerAdminItem | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (payload: BulkPayload) => void;
}) {
  const [onlyAvailable, setOnlyAvailable] = useState(true);
  const [bufferPct, setBufferPct] = useState(bpsToPercentStr(autoSync?.buffer_bps ?? 500));
  const [markupPct, setMarkupPct] = useState(bpsToPercentStr(autoSync?.markup_bps ?? 1500));
  const [minMarginPct, setMinMarginPct] = useState(bpsToPercentStr(autoSync?.min_margin_bps));
  const [categoryId, setCategoryId] = useState(autoSync?.default_category_id ?? "");
  const [updateExistingPrices, setUpdateExistingPrices] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sampleCost = parseIdr(sampleItem?.supplier_cost_idr) ?? 20000;
  const previewBufferBps = percentToBps(bufferPct) ?? 0;
  const previewMarkupBps = percentToBps(markupPct) ?? 0;
  const previewMinMarginBps = minMarginPct.trim() === "" ? null : percentToBps(minMarginPct);
  const preview = computeAutoResellerPricing(sampleCost, {
    bufferBps: previewBufferBps,
    markupBps: previewMarkupBps,
    minMarginBps: previewMinMarginBps,
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const bufferBps = percentToBps(bufferPct);
    const markupBps = percentToBps(markupPct);
    const minMarginBps = minMarginPct.trim() === "" ? null : percentToBps(minMarginPct);
    if (bufferBps === null || bufferBps > 10000) {
      return setError("Buffer batas modal harus antara 0% sampai 100%.");
    }
    if (markupBps === null || markupBps > 50000) {
      return setError("Margin platform harus antara 0% sampai 500%.");
    }
    if (minMarginPct.trim() !== "" && (minMarginBps === null || minMarginBps > 50000)) {
      return setError("Margin minimum seller harus antara 0% sampai 500%.");
    }
    setError(null);
    onSubmit({
      bufferBps,
      markupBps,
      minMarginBps,
      defaultCategoryId: categoryId || null,
      onlyAvailable,
      updateExistingPrices,
    });
  }

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Buka massal ke Katalog Reseller</DialogTitle>
          <DialogDescription>
            Tambahkan seluruh SKU supplier IDR yang memenuhi syarat ke Katalog Reseller dalam 1
            klik. Nama produk otomatis dibersihkan agar tetap white-label.
          </DialogDescription>
        </DialogHeader>

        <form id="reseller-bulk-form" className="space-y-4" onSubmit={handleSubmit} noValidate>
          <fieldset className="space-y-2 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-semibold">Cakupan produk</legend>
            <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="radio"
                name="bulk-scope"
                checked={onlyAvailable}
                onChange={() => setOnlyAvailable(true)}
                className="size-4 accent-[var(--color-primary)]"
              />
              <span>
                Hanya produk tersedia & belum diatur{" "}
                <span className="tabular-nums text-muted-foreground">
                  ({eligibleUnsetAvailable} SKU)
                </span>
              </span>
            </label>
            <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="radio"
                name="bulk-scope"
                checked={!onlyAvailable}
                onChange={() => setOnlyAvailable(false)}
                className="size-4 accent-[var(--color-primary)]"
              />
              <span>
                Semua produk IDR belum diatur{" "}
                <span className="tabular-nums text-muted-foreground">({eligibleUnsetAll} SKU)</span>
              </span>
            </label>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="bulk-buffer">Buffer modal (%)</Label>
              <Input
                id="bulk-buffer"
                name="buffer_pct"
                value={bufferPct}
                onChange={(e) => setBufferPct(onlyPercent(e.target.value))}
                inputMode="decimal"
                className="min-h-11 tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bulk-markup">Margin platform (%)</Label>
              <Input
                id="bulk-markup"
                name="markup_pct"
                value={markupPct}
                onChange={(e) => setMarkupPct(onlyPercent(e.target.value))}
                inputMode="decimal"
                className="min-h-11 tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bulk-min">Min seller (%)</Label>
              <Input
                id="bulk-min"
                name="min_margin_pct"
                value={minMarginPct}
                onChange={(e) => setMinMarginPct(onlyPercent(e.target.value))}
                inputMode="decimal"
                placeholder="Opsional"
                className="min-h-11 tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bulk-category">Kategori bawaan (opsional)</Label>
            <select
              id="bulk-category"
              name="default_category_id"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">Tanpa kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <label className="flex min-h-10 cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              name="update_existing_prices"
              checked={updateExistingPrices}
              onChange={(e) => setUpdateExistingPrices(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-[var(--color-primary)]"
            />
            <span>
              <strong className="font-medium text-foreground">
                Perbarui juga harga produk yang sudah ada
              </strong>
              <span className="mt-0.5 block">
                Jika dicentang, batas modal & modal reseller produk yang sudah diatur ikut dihitung
                ulang (nama, deskripsi, gambar, dan status buka/tutup tetap dipertahankan).
              </span>
            </span>
          </label>

          <dl className="divide-y divide-border/70 rounded-lg border border-border bg-surface px-3 text-xs">
            <div className="flex items-center justify-between py-2">
              <dt className="text-muted-foreground">
                Contoh {sampleItem ? `(${sampleItem.supplier_name ?? "SKU"})` : "(simulasi)"}
              </dt>
              <dd className="tabular-nums text-foreground">Supplier {formatRupiah(sampleCost)}</dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-muted-foreground">Batas modal supplier</dt>
              <dd className="tabular-nums text-foreground">
                {formatRupiah(preview.maxSupplierCostIdr)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="font-medium text-foreground">Modal reseller</dt>
              <dd className="font-semibold tabular-nums text-foreground">
                {formatRupiah(preview.resellerCostIdr)}{" "}
                <span className="font-normal text-muted-foreground">
                  (margin {formatRupiah(preview.resellerCostIdr - sampleCost)})
                </span>
              </dd>
            </div>
            {preview.minSellingPriceIdr !== null ? (
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">Harga jual minimum seller</dt>
                <dd className="tabular-nums text-foreground">
                  {formatRupiah(preview.minSellingPriceIdr)}
                </dd>
              </div>
            ) : null}
          </dl>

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
          <Button type="submit" form="reseller-bulk-form" className="min-h-11" disabled={saving}>
            {saving ? "Memproses..." : "Buka ke Katalog Reseller"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResellerItemDialog({
  item,
  autoSync,
  categories,
  saving,
  onClose,
  onSubmit,
}: {
  item: ResellerAdminItem;
  autoSync?: ResellerAutoSyncConfig;
  categories: ResellerAdminState["categories"];
  saving: boolean;
  onClose: () => void;
  onSubmit: (payload: SavePayload) => void;
}) {
  const initial = defaultsFor(item, autoSync);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [name, setName] = useState(initial.name);
  const [shortDescription, setShortDescription] = useState(initial.shortDescription);
  const [description, setDescription] = useState(initial.description);
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [thumbnailUrl, setThumbnailUrl] = useState(initial.thumbnailUrl);
  const [maxCost, setMaxCost] = useState(initial.maxCost);
  const [resellerCost, setResellerCost] = useState(initial.resellerCost);
  const [minPrice, setMinPrice] = useState(initial.minPrice);
  const [error, setError] = useState<string | null>(null);

  const supplierCost = parseIdr(item.supplier_cost_idr);
  const maxCostNum = Number(maxCost || 0);
  const resellerCostNum = Number(resellerCost || 0);
  const minPriceNum = minPrice ? Number(minPrice) : null;
  const platformMargin =
    supplierCost !== null && resellerCostNum > 0 ? resellerCostNum - supplierCost : null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length < 3) return setError("Nama untuk reseller minimal 3 karakter.");
    if (/lhie/i.test(`${name} ${shortDescription} ${description}`)) {
      return setError("Nama dan deskripsi untuk reseller tidak boleh menyebut nama supplier.");
    }
    if (maxCostNum <= 0) return setError("Isi batas modal supplier.");
    if (supplierCost !== null && maxCostNum < supplierCost) {
      return setError(
        "Batas modal supplier di bawah harga supplier saat ini, produk akan tampil kosong.",
      );
    }
    if (resellerCostNum < maxCostNum) {
      return setError("Modal reseller harus sama atau lebih besar dari batas modal supplier.");
    }
    if (minPriceNum !== null && minPriceNum < resellerCostNum) {
      return setError("Harga jual minimum tidak boleh di bawah modal reseller.");
    }
    setError(null);
    onSubmit({
      lhieProductId: item.lhie_product_id,
      enabled,
      defaultName: name.trim(),
      defaultShortDescription: shortDescription.trim() || undefined,
      defaultDescription: description.trim() || undefined,
      defaultCategoryId: categoryId || null,
      defaultThumbnailUrl: thumbnailUrl.trim() || undefined,
      maxSupplierCostIdr: maxCostNum,
      resellerCostIdr: resellerCostNum,
      minSellingPriceIdr: minPriceNum,
    });
  }

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {item.configured ? "Ubah produk reseller" : "Buka untuk reseller"}
          </DialogTitle>
          <DialogDescription>
            Supplier: {item.supplier_name ?? "-"} · harga saat ini {idr(item.supplier_cost_idr)}
          </DialogDescription>
        </DialogHeader>

        <form id="reseller-item-form" className="space-y-4" onSubmit={submit} noValidate>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
            <div>
              <Label htmlFor="reseller-enabled" className="text-sm font-medium">
                Tampilkan ke seller reseller
              </Label>
              <p className="text-xs text-muted-foreground">
                Saat dimatikan, produk reseller yang sudah ada tidak bisa dibeli sementara.
              </p>
            </div>
            <Switch id="reseller-enabled" checked={enabled} onCheckedChange={setEnabled} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reseller-name">Nama untuk reseller</Label>
            <Input
              id="reseller-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              className="min-h-11"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="reseller-category">Kategori bawaan</Label>
              <select
                id="reseller-category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">Tanpa kategori</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reseller-thumb">URL gambar bawaan</Label>
              <Input
                id="reseller-thumb"
                value={thumbnailUrl}
                onChange={(e) => setThumbnailUrl(e.target.value)}
                maxLength={500}
                placeholder="https://..."
                className="min-h-11"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reseller-short">Deskripsi singkat bawaan</Label>
            <Input
              id="reseller-short"
              value={shortDescription}
              onChange={(e) => setShortDescription(e.target.value)}
              maxLength={300}
              className="min-h-11"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reseller-desc">Deskripsi lengkap bawaan</Label>
            <Textarea
              id="reseller-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              maxLength={5000}
            />
          </div>

          <fieldset className="space-y-3 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-semibold">Harga</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="reseller-max">Batas modal supplier</Label>
                <Input
                  id="reseller-max"
                  value={maxCost}
                  onChange={(e) => setMaxCost(onlyDigits(e.target.value))}
                  inputMode="numeric"
                  className="min-h-11 tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reseller-cost">Modal reseller</Label>
                <Input
                  id="reseller-cost"
                  value={resellerCost}
                  onChange={(e) => setResellerCost(onlyDigits(e.target.value))}
                  inputMode="numeric"
                  className="min-h-11 tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reseller-min">Harga jual minimum</Label>
                <Input
                  id="reseller-min"
                  value={minPrice}
                  onChange={(e) => setMinPrice(onlyDigits(e.target.value))}
                  inputMode="numeric"
                  placeholder="Opsional"
                  className="min-h-11 tabular-nums"
                />
              </div>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Batas modal supplier melindungi dari kenaikan harga: bila harga supplier melewati
              batas, produk reseller otomatis tidak bisa dibeli. Margin platform per penjualan:{" "}
              <strong
                className={cn(
                  "tabular-nums text-foreground",
                  platformMargin !== null && platformMargin < 0 && "text-destructive",
                )}
              >
                {platformMargin === null ? "-" : formatRupiah(platformMargin)}
              </strong>
              .
            </p>
          </fieldset>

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
          <Button type="submit" form="reseller-item-form" className="min-h-11" disabled={saving}>
            {saving ? "Menyimpan..." : "Simpan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
