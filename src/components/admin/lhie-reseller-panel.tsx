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
  loadResellerAdmin,
  saveResellerCatalogItem,
  type ResellerAdminItem,
  type ResellerAdminState,
} from "@/lib/lhie-reseller.functions";
import { parseIdr } from "@/lib/reseller-pricing";
import { cn } from "@/lib/utils";

type Filter = "all" | "active" | "unset";

const SELECT_CLASS =
  "h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const onlyDigits = (value: string) => value.replace(/\D/g, "").slice(0, 10);

function idr(value: string | null | undefined) {
  const n = parseIdr(value);
  return n === null ? "-" : formatRupiah(n);
}

/** Nilai awal yang aman: batas modal = harga supplier + 5%, modal reseller = batas + 15%. */
function defaultsFor(item: ResellerAdminItem) {
  const supplier = parseIdr(item.supplier_cost_idr) ?? 0;
  const maxCost =
    parseIdr(item.max_supplier_cost_idr) ??
    (supplier > 0 ? Math.ceil((supplier * 1.05) / 100) * 100 : 0);
  const resellerCost =
    parseIdr(item.reseller_cost_idr) ?? (maxCost > 0 ? Math.ceil((maxCost * 1.15) / 500) * 500 : 0);
  return {
    enabled: item.configured ? item.enabled : true,
    name: item.default_name ?? (item.supplier_name ?? "").replace(/lhie\s*(store)?/gi, "").trim(),
    shortDescription: item.default_short_description ?? "",
    description: item.default_description ?? "",
    categoryId: item.default_category_id ?? "",
    thumbnailUrl: item.default_thumbnail_url ?? "",
    maxCost: maxCost > 0 ? String(maxCost) : "",
    resellerCost: resellerCost > 0 ? String(resellerCost) : "",
    minPrice: item.min_selling_price_idr ?? "",
  };
}

export function LhieResellerPanel() {
  const qc = useQueryClient();
  const load = useServerFn(loadResellerAdmin);
  const save = useServerFn(saveResellerCatalogItem);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<ResellerAdminItem | null>(null);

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
    return {
      all: all.length,
      active: all.filter((i) => i.configured && i.enabled).length,
      unset: all.filter((i) => !i.configured).length,
    };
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

        <aside aria-labelledby="reseller-stores-heading" className="space-y-3">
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
        </aside>
      </div>

      {editing ? (
        <ResellerItemDialog
          key={editing.lhie_product_id}
          item={editing}
          categories={state.categories}
          saving={mutation.isPending}
          onClose={() => setEditing(null)}
          onSubmit={(payload) => mutation.mutate(payload)}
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

function ResellerItemDialog({
  item,
  categories,
  saving,
  onClose,
  onSubmit,
}: {
  item: ResellerAdminItem;
  categories: ResellerAdminState["categories"];
  saving: boolean;
  onClose: () => void;
  onSubmit: (payload: SavePayload) => void;
}) {
  const initial = defaultsFor(item);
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
