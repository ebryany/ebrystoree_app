import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Calculator, Clock, Edit3, RefreshCw, SlidersHorizontal } from "@/components/icons/lucide-compat";

import { AdminTableEmptyRow, SearchField, StatusTabs } from "@/components/admin/admin-ui";
import { DetailCard } from "@/components/admin/tx-ui";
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
import { Switch } from "@/components/ui/switch";
import {
  computeDigiflazzSkuPricing,
  getPriceListCooldownRemainingSeconds,
  isWithinDigiflazzCutOff,
} from "@/lib/digiflazz";
import type {
  DigiflazzAdminCommand,
  DigiflazzCatalogRow,
  DigiflazzControlState,
} from "@/lib/digiflazz-admin.functions";
import type { MarginMode, RoundStep } from "@/lib/lhie-margin";
import {
  CopyInlineControl,
  DIGIFLAZZ_SELECT_CLASS,
  formatDateTimeId,
  formatRupiah,
  parseFloatSafe,
  parseIntSafe,
  ResponsiveTableWrap,
} from "./shared";

interface CatalogTabProps {
  control: DigiflazzControlState;
  catalog: DigiflazzCatalogRow[];
  configured: boolean;
  busy: boolean;
  onCommand: (cmd: DigiflazzAdminCommand) => Promise<{ ok: boolean; message?: string; error?: string }>;
}

type CatalogFilter =
  | "all"
  | "active_offer"
  | "unpublished"
  | "available"
  | "cutoff"
  | "buyer_off"
  | "unavailable";

type SkuHealthCode =
  | "ready"
  | "buyer_off"
  | "seller_off"
  | "out_of_stock"
  | "zero_price"
  | "price_spike"
  | "cost_exceeds_max"
  | "below_min_profit";

function getSkuHealth(
  sku: DigiflazzCatalogRow,
  minProfitIdr: number,
): {
  code: SkuHealthCode;
  label: string;
  detail: string | null;
  storefrontReady: boolean;
} {
  const cost = parseIntSafe(sku.price_idr, 0);
  const sell = sku.offering_selling_price_idr ? parseIntSafe(sku.offering_selling_price_idr, 0) : null;
  const maxCost = sku.offering_max_cost_idr ? parseIntSafe(sku.offering_max_cost_idr, 0) : null;

  if (!sku.buyer_product_status) {
    return {
      code: "buyer_off",
      label: "Nonaktif Digiflazz",
      detail: "Dimatikan di panel Buyer Digiflazz",
      storefrontReady: false,
    };
  }
  if (sku.price_spike_held_at) {
    return {
      code: "price_spike",
      label: `Lonjakan +${sku.price_spike_pct ?? "10"}%`,
      detail: "Ditahan Price Spike Guard (lepas di Tab Proteksi)",
      storefrontReady: false,
    };
  }
  if (!sku.seller_product_status) {
    return {
      code: "seller_off",
      label: "Gangguan Seller",
      detail: "Gangguan di sisi supplier Digiflazz",
      storefrontReady: false,
    };
  }
  if (!sku.unlimited_stock && sku.stock <= 0) {
    return {
      code: "out_of_stock",
      label: "Stok Habis",
      detail: "Stok supplier saat ini 0",
      storefrontReady: false,
    };
  }
  if (cost <= 0) {
    return {
      code: "zero_price",
      label: "Modal Rp0",
      detail: "Harga modal supplier tidak valid",
      storefrontReady: false,
    };
  }
  if (sku.offering_active && maxCost !== null && maxCost > 0 && cost > maxCost) {
    return {
      code: "cost_exceeds_max",
      label: "Modal > Max Cost",
      detail: "Perbarui harga / max_price agar tayang normal",
      storefrontReady: false,
    };
  }
  if (sku.offering_active && sell !== null && minProfitIdr > 0 && sell - cost < minProfitIdr) {
    return {
      code: "below_min_profit",
      label: "Laba < Floor",
      detail: `Di bawah batas minimal +${formatRupiah(minProfitIdr)}`,
      storefrontReady: true,
    };
  }
  return {
    code: "ready",
    label: "Siap Jual",
    detail: null,
    storefrontReady: true,
  };
}

interface EditDraft {
  sku: DigiflazzCatalogRow;
  displayName: string;
  active: boolean;
  marginMode: MarginMode;
  marginValue: string;
  roundTo: RoundStep;
  customSell: string;
  maxCost: string;
  sortOrder: string;
}

export function DigiflazzCatalogTab({
  control,
  catalog,
  configured,
  busy,
  onCommand,
}: CatalogTabProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<CatalogFilter>("all");
  const [category, setCategory] = useState("ALL");
  const [brand, setBrand] = useState("ALL");
  const [page, setPage] = useState(1);

  const [bulkMode, setBulkMode] = useState<"fixed" | "percent">(control.default_margin_mode);
  const [bulkValue, setBulkValue] = useState(String(control.default_margin_value));
  const [bulkRound, setBulkRound] = useState<RoundStep>(
    (control.default_round_to as RoundStep) || 100,
  );
  const [bulkBuffer, setBulkBuffer] = useState(String(control.cost_buffer_percent));
  const [bulkActivate, setBulkActivate] = useState(true);

  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [cooldownSec, setCooldownSec] = useState(() =>
    getPriceListCooldownRemainingSeconds(control.last_catalog_synced_at),
  );

  useEffect(() => {
    setCooldownSec(getPriceListCooldownRemainingSeconds(control.last_catalog_synced_at));
    const timer = setInterval(() => {
      setCooldownSec(getPriceListCooldownRemainingSeconds(control.last_catalog_synced_at));
    }, 1000);
    return () => clearInterval(timer);
  }, [control.last_catalog_synced_at]);

  const categories = useMemo(
    () => Array.from(new Set(catalog.map((c) => c.category))).sort((a, b) => a.localeCompare(b)),
    [catalog],
  );

  const brands = useMemo(() => {
    const src = category === "ALL" ? catalog : catalog.filter((c) => c.category === category);
    return Array.from(new Set(src.map((c) => c.brand))).sort((a, b) => a.localeCompare(b));
  }, [catalog, category]);

  const minProfitIdr = parseIntSafe(control.min_profit_idr ?? "200", 200);

  const counts = useMemo(() => {
    let activeOffer = 0;
    let unpublished = 0;
    let available = 0;
    let cutoff = 0;
    let buyerOff = 0;
    let unavailable = 0;
    for (const item of catalog) {
      const health = getSkuHealth(item, minProfitIdr);
      if (item.offering_active && item.buyer_product_status) activeOffer += 1;
      if (health.storefrontReady) {
        available += 1;
        if (!item.offering_active) unpublished += 1;
      }
      if (health.code === "buyer_off") {
        buyerOff += 1;
      } else if (!health.storefrontReady) {
        unavailable += 1;
      }
      if (isWithinDigiflazzCutOff(item.start_cut_off, item.end_cut_off)) cutoff += 1;
    }
    return { all: catalog.length, activeOffer, unpublished, available, cutoff, buyerOff, unavailable };
  }, [catalog, minProfitIdr]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((item) => {
      if (category !== "ALL" && item.category !== category) return false;
      if (brand !== "ALL" && item.brand !== brand) return false;
      const health = getSkuHealth(item, minProfitIdr);
      const inCutoff = isWithinDigiflazzCutOff(item.start_cut_off, item.end_cut_off);
      if (filter === "active_offer" && !(item.offering_active && item.buyer_product_status)) return false;
      if (filter === "unpublished" && !(health.storefrontReady && !item.offering_active)) return false;
      if (filter === "available" && !health.storefrontReady) return false;
      if (filter === "cutoff" && !inCutoff) return false;
      if (filter === "buyer_off" && health.code !== "buyer_off") return false;
      if (filter === "unavailable" && (health.storefrontReady || health.code === "buyer_off")) return false;
      if (!q) return true;
      return (
        item.buyer_sku_code.toLowerCase().includes(q) ||
        item.product_name.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.offering_display_name ?? "").toLowerCase().includes(q)
      );
    });
  }, [catalog, category, brand, filter, search, minProfitIdr]);

  const PAGE_SIZE = 30;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const openEdit = (sku: DigiflazzCatalogRow) => {
    const cost = parseIntSafe(sku.price_idr, 0);
    const mode: MarginMode = sku.offering_margin_mode ?? control.default_margin_mode;
    const val = sku.offering_margin_value ?? control.default_margin_value;
    const round = (sku.offering_round_to as RoundStep) || (control.default_round_to as RoundStep) || 100;
    const metrics = computeDigiflazzSkuPricing({
      costIdr: cost,
      mode: mode === "custom" ? "fixed" : mode,
      marginValue: parseFloatSafe(String(val), 1500),
      roundTo: round,
      costBufferPercent: parseFloatSafe(control.cost_buffer_percent, 3),
    });
    const sell = sku.offering_selling_price_idr
      ? parseIntSafe(sku.offering_selling_price_idr, metrics.sellingPrice)
      : metrics.sellingPrice;
    const maxCost = sku.offering_max_cost_idr
      ? parseIntSafe(sku.offering_max_cost_idr, metrics.recommendedMaxCost)
      : metrics.recommendedMaxCost;

    setEditDraft({
      sku,
      displayName: sku.offering_display_name || sku.product_name,
      active: Boolean(sku.offering_active),
      marginMode: mode,
      marginValue: String(val),
      roundTo: round,
      customSell: String(sell),
      maxCost: String(maxCost),
      sortOrder: String(sku.offering_sort_order ?? 0),
    });
  };

  const editPreview = useMemo(() => {
    if (!editDraft) return null;
    const cost = parseIntSafe(editDraft.sku.price_idr, 0);
    const val =
      editDraft.marginMode === "custom"
        ? parseIntSafe(editDraft.customSell, cost)
        : parseFloatSafe(editDraft.marginValue, 0);
    return computeDigiflazzSkuPricing({
      costIdr: cost,
      mode: editDraft.marginMode,
      marginValue: val,
      roundTo: editDraft.roundTo,
      costBufferPercent: parseFloatSafe(control.cost_buffer_percent, 3),
    });
  }, [editDraft, control.cost_buffer_percent]);

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editDraft || !editPreview) return;
    const sellPrice =
      editDraft.marginMode === "custom"
        ? parseIntSafe(editDraft.customSell, editPreview.sellingPrice)
        : editPreview.sellingPrice;
    const maxCostInput = parseIntSafe(editDraft.maxCost, editPreview.recommendedMaxCost);
    const safeMaxCost = Math.min(sellPrice, Math.max(1, maxCostInput));

    const res = await onCommand({
      action: "upsert_offering",
      buyerSkuCode: editDraft.sku.buyer_sku_code,
      displayName: editDraft.displayName.trim(),
      active: editDraft.active,
      marginMode: editDraft.marginMode,
      marginValue:
        editDraft.marginMode === "custom"
          ? sellPrice
          : parseFloatSafe(editDraft.marginValue, 0),
      roundTo: editDraft.roundTo,
      sellingPriceIdr: sellPrice,
      maxCostIdr: safeMaxCost,
      sortOrder: parseIntSafe(editDraft.sortOrder, 0),
    });
    if (res.ok) setEditDraft(null);
  };

  const handleQuickToggle = (sku: DigiflazzCatalogRow, nextActive: boolean) => {
    const cost = parseIntSafe(sku.price_idr, 0);
    const mode = sku.offering_margin_mode ?? control.default_margin_mode;
    const marginVal = parseFloatSafe(
      sku.offering_margin_value ?? control.default_margin_value,
      1500,
    );
    const round =
      (sku.offering_round_to as RoundStep) || (control.default_round_to as RoundStep) || 100;
    const calc = computeDigiflazzSkuPricing({
      costIdr: cost,
      mode: mode === "custom" ? "fixed" : mode,
      marginValue: marginVal,
      roundTo: round,
      costBufferPercent: parseFloatSafe(control.cost_buffer_percent, 3),
    });
    const sell = sku.offering_selling_price_idr
      ? parseIntSafe(sku.offering_selling_price_idr, calc.sellingPrice)
      : calc.sellingPrice;
    const maxCost = sku.offering_max_cost_idr
      ? parseIntSafe(sku.offering_max_cost_idr, calc.recommendedMaxCost)
      : calc.recommendedMaxCost;

    void onCommand({
      action: "upsert_offering",
      buyerSkuCode: sku.buyer_sku_code,
      displayName: sku.offering_display_name || sku.product_name,
      active: nextActive,
      marginMode: mode,
      marginValue: mode === "custom" ? sell : marginVal,
      roundTo: round,
      sellingPriceIdr: Math.max(1, sell),
      maxCostIdr: Math.min(Math.max(1, sell), Math.max(1, maxCost)),
      sortOrder: sku.offering_sort_order ?? 0,
    });
  };

  const bulkEligibleCodes = useMemo(
    () =>
      filtered
        .filter((item) => {
          if (parseIntSafe(item.price_idr, 0) <= 0) return false;
          if (bulkActivate && !item.buyer_product_status) return false;
          return true;
        })
        .slice(0, 1500)
        .map((item) => item.buyer_sku_code),
    [filtered, bulkActivate],
  );

  const handleBulkApply = () => {
    if (bulkEligibleCodes.length === 0) return;

    void onCommand({
      action: "bulk_apply_pricing",
      skuCodes: bulkEligibleCodes,
      marginMode: bulkMode,
      marginValue: parseFloatSafe(bulkValue, 1500),
      roundTo: bulkRound,
      costBufferPercent: Math.min(50, Math.max(0, parseFloatSafe(bulkBuffer, 3))),
      activate: bulkActivate,
    });
  };

  return (
    <div className="space-y-5">
      {/* Bar Sinkronisasi & Kalkulator Massal */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <DetailCard
            title="Sinkronisasi Price-List Prabayar"
            description="Digiflazz membatasi pengambilan katalog penuh maksimal 1x per 5 menit (rc 83)."
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs text-muted-foreground">
                <p>
                  Sinkron terakhir:{" "}
                  <span className="font-medium text-foreground">
                    {formatDateTimeId(control.last_catalog_synced_at)}
                  </span>
                </p>
                <p>
                  Total di cache:{" "}
                  <span className="font-medium tabular-nums text-foreground">
                    {catalog.length} SKU
                  </span>
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={busy || !configured || cooldownSec > 0}
                className="min-h-10 gap-1.5"
                onClick={() => void onCommand({ action: "sync_catalog" })}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                {cooldownSec > 0 ? `Tunggu ${cooldownSec} dtk` : "Sinkron Katalog"}
              </Button>
            </div>
          </DetailCard>
        </div>

        <div className="lg:col-span-7">
          <DetailCard
            title="Terapkan Margin Massal ke Hasil Filter"
            description={`Terapkan margin & status kurasi ${control.storefront_path} sekaligus (maks 1.500 SKU per eksekusi). SKU nonaktif di Buyer Digiflazz otomatis dilewati saat aktivasi.`}
          >
            <div className="grid gap-3 sm:grid-cols-5">
              <select
                aria-label="Mode margin massal"
                value={bulkMode}
                disabled={busy}
                onChange={(e) => setBulkMode(e.target.value as "fixed" | "percent")}
                className={DIGIFLAZZ_SELECT_CLASS}
              >
                <option value="fixed">+Rp Tetap</option>
                <option value="percent">+% Persen</option>
              </select>
              <Input
                aria-label="Nilai margin massal"
                type="number"
                min={0}
                value={bulkValue}
                disabled={busy}
                onChange={(e) => setBulkValue(e.target.value)}
                className="min-h-11 tabular-nums"
              />
              <select
                aria-label="Pembulatan massal"
                value={bulkRound}
                disabled={busy}
                onChange={(e) => setBulkRound(Number(e.target.value) as RoundStep)}
                className={DIGIFLAZZ_SELECT_CLASS}
              >
                <option value={1}>Rp1</option>
                <option value={100}>Rp100</option>
                <option value={500}>Rp500</option>
                <option value={1000}>Rp1.000</option>
              </select>
              <Input
                aria-label="Buffer max price persen"
                type="number"
                min={0}
                max={50}
                value={bulkBuffer}
                disabled={busy}
                onChange={(e) => setBulkBuffer(e.target.value)}
                placeholder="Buffer %"
                className="min-h-11 tabular-nums"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || bulkEligibleCodes.length === 0}
                className="min-h-11 gap-1.5"
                onClick={handleBulkApply}
              >
                <Calculator className="size-4" aria-hidden="true" />
                Terapkan ({bulkEligibleCodes.length})
              </Button>
            </div>
            <div className="mt-2.5 flex items-center gap-2 text-xs text-muted-foreground">
              <Switch
                id="df-bulk-activate"
                checked={bulkActivate}
                onCheckedChange={setBulkActivate}
                disabled={busy}
              />
              <Label htmlFor="df-bulk-activate" className="text-xs font-normal text-muted-foreground">
                Langsung aktifkan untuk etalase {control.storefront_path}
              </Label>
            </div>
          </DetailCard>
        </div>
      </div>

      {/* Info ringkas SKU baru yang belum ditayangkan */}
      {counts.unpublished > 0 && filter !== "unpublished" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/35 bg-accent/10 px-4 py-2.5 text-xs text-foreground">
          <span>
            Ada <strong className="tabular-nums">{counts.unpublished} SKU siap jual</strong> dari
            Digiflazz yang belum diaktifkan di etalase <code>{control.storefront_path}</code>.
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            onClick={() => {
              setFilter("unpublished");
              setPage(1);
            }}
          >
            Lihat SKU Belum Tayang
          </Button>
        </div>
      ) : null}

      {/* Filter & Pencarian */}
      <div className="space-y-3">
        <StatusTabs
          label="Filter status SKU Digiflazz"
          value={filter}
          onChange={(v) => {
            setFilter(v as CatalogFilter);
            setPage(1);
          }}
          options={[
            { value: "all", label: "Semua", count: counts.all },
            { value: "active_offer", label: `Aktif ${control.storefront_path}`, count: counts.activeOffer },
            { value: "unpublished", label: "Belum Tayang", count: counts.unpublished },
            { value: "available", label: "Stok Siap", count: counts.available },
            { value: "cutoff", label: "Sedang Cut-Off", count: counts.cutoff },
            { value: "buyer_off", label: "Nonaktif Digiflazz", count: counts.buyerOff },
            { value: "unavailable", label: "Gangguan Seller / Stok", count: counts.unavailable },
          ]}
        />

        <div className="grid gap-3 sm:grid-cols-12">
          <SearchField
            id="df-catalog-search"
            label="Cari kode SKU, nama produk, atau brand"
            placeholder="Cari SKU (mis. xld10, pln20), nama produk, atau operator..."
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            className="sm:col-span-6"
          />
          <div className="sm:col-span-3">
            <select
              aria-label="Filter kategori Digiflazz"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setBrand("ALL");
                setPage(1);
              }}
              className={DIGIFLAZZ_SELECT_CLASS}
            >
              <option value="ALL">Semua Kategori ({categories.length})</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <select
              aria-label="Filter brand operator"
              value={brand}
              onChange={(e) => {
                setBrand(e.target.value);
                setPage(1);
              }}
              className={DIGIFLAZZ_SELECT_CLASS}
            >
              <option value="ALL">Semua Brand ({brands.length})</option>
              {brands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Tabel SKU Responsif */}
      <ResponsiveTableWrap label="Daftar SKU Prabayar Digiflazz">
        <table className="w-full min-w-[880px] border-collapse text-left text-sm">
          <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3">SKU & Produk</th>
              <th scope="col" className="px-3 py-3">Kategori / Brand</th>
              <th scope="col" className="px-3 py-3 text-right">Modal Digiflazz</th>
              <th scope="col" className="px-3 py-3 text-right">Harga Jual</th>
              <th scope="col" className="px-3 py-3 text-right">Laba / Max Cost</th>
              <th scope="col" className="px-3 py-3">Status & Cut-Off</th>
              <th scope="col" className="px-4 py-3 text-right">Kurasi {control.storefront_path}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {pageItems.length === 0 ? (
              <AdminTableEmptyRow
                colSpan={7}
                message={
                  catalog.length === 0
                    ? "Cache katalog masih kosong. Hubungkan kredensial lalu klik Sinkron Katalog."
                    : "Tidak ada SKU yang cocok dengan filter pencarian."
                }
              />
            ) : (
              pageItems.map((sku) => {
                const cost = parseIntSafe(sku.price_idr, 0);
                const sell = sku.offering_selling_price_idr
                  ? parseIntSafe(sku.offering_selling_price_idr, 0)
                  : null;
                const maxCost = sku.offering_max_cost_idr
                  ? parseIntSafe(sku.offering_max_cost_idr, 0)
                  : null;
                const profit = sell !== null ? sell - cost : null;
                const isLoss = profit !== null && profit < 0;
                const health = getSkuHealth(sku, minProfitIdr);
                const inCutoff = isWithinDigiflazzCutOff(sku.start_cut_off, sku.end_cut_off);
                const healthBadgeClass =
                  health.code === "ready"
                    ? "border-success/35 bg-success/10 text-success"
                    : health.code === "buyer_off" ||
                        health.code === "cost_exceeds_max" ||
                        health.code === "below_min_profit"
                      ? "border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning"
                      : "border-destructive/35 bg-destructive/10 text-destructive";

                return (
                  <tr key={sku.buyer_sku_code} className="transition-colors hover:bg-muted/25">
                    <td className="px-4 py-3 align-top">
                      <div className="flex items-center gap-1.5">
                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold text-foreground">
                          {sku.buyer_sku_code}
                        </code>
                        <CopyInlineControl
                          value={sku.buyer_sku_code}
                          label={`Salin kode SKU ${sku.buyer_sku_code}`}
                        />
                      </div>
                      <p className="mt-1 font-medium text-foreground">
                        {sku.offering_display_name || sku.product_name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {sku.type} {sku.multi ? "· Multi OK" : "· 1x/hari/nomor"}
                      </p>
                    </td>
                    <td className="px-3 py-3 align-top text-xs">
                      <p className="font-medium text-foreground">{sku.brand}</p>
                      <p className="text-muted-foreground">{sku.category}</p>
                    </td>
                    <td className="px-3 py-3 text-right align-top font-mono text-xs font-semibold tabular-nums text-foreground">
                      {formatRupiah(cost)}
                    </td>
                    <td className="px-3 py-3 text-right align-top font-mono text-xs font-semibold tabular-nums">
                      {sell !== null ? (
                        <span className="text-foreground">{formatRupiah(sell)}</span>
                      ) : (
                        <span className="text-muted-foreground">Belum diatur</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right align-top font-mono text-xs tabular-nums">
                      {profit !== null ? (
                        <>
                          <p className={isLoss ? "font-semibold text-destructive" : "font-semibold text-success"}>
                            {profit >= 0 ? `+${formatRupiah(profit)}` : formatRupiah(profit)}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Max {formatRupiah(maxCost)}
                          </p>
                        </>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant="outline" className={healthBadgeClass}>
                          {health.label}
                        </Badge>
                        {inCutoff ? (
                          <Badge
                            variant="outline"
                            className="border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning"
                          >
                            Cut-Off WIB
                          </Badge>
                        ) : null}
                      </div>
                      {health.detail ? (
                        <p className="mt-1 text-[11px] text-muted-foreground">{health.detail}</p>
                      ) : null}
                      {sku.start_cut_off && sku.end_cut_off ? (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Clock className="size-3" aria-hidden="true" />
                          {sku.start_cut_off} s/d {sku.end_cut_off} WIB
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right align-top">
                      <div className="inline-flex items-center justify-end gap-2">
                        <Switch
                          aria-label={`Aktifkan ${sku.buyer_sku_code} di ${control.storefront_path}`}
                          checked={Boolean(sku.offering_active && sku.buyer_product_status)}
                          disabled={busy || cost <= 0 || (!sku.buyer_product_status && !sku.offering_active)}
                          onCheckedChange={(checked) => handleQuickToggle(sku, checked)}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          className="min-h-9 gap-1"
                          onClick={() => openEdit(sku)}
                        >
                          <Edit3 className="size-3.5" aria-hidden="true" />
                          Atur
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </ResponsiveTableWrap>

      {filtered.length > PAGE_SIZE ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-muted-foreground">
            Menampilkan {(safePage - 1) * PAGE_SIZE + 1} sampai{" "}
            {Math.min(safePage * PAGE_SIZE, filtered.length)} dari {filtered.length} SKU
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Sebelumnya
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Berikutnya
            </Button>
          </div>
        </div>
      ) : null}

      {/* Dialog Edit Harga & Kurasi SKU */}
      <Dialog open={Boolean(editDraft)} onOpenChange={(open) => !open && setEditDraft(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              Atur Harga SKU {editDraft?.sku.buyer_sku_code}
            </DialogTitle>
            <DialogDescription>
              Modal Digiflazz saat ini: {formatRupiah(editDraft?.sku.price_idr)}. Batas{" "}
              <code>max_price</code> dikirim ke Digiflazz agar transaksi rugi ditolak otomatis.
            </DialogDescription>
          </DialogHeader>
          {editDraft && editPreview ? (
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="df-edit-name">Nama Tampil di {control.storefront_path}</Label>
                <Input
                  id="df-edit-name"
                  value={editDraft.displayName}
                  onChange={(e) => setEditDraft({ ...editDraft, displayName: e.target.value })}
                  required
                  className="min-h-11"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="df-edit-mode">Mode Margin</Label>
                  <select
                    id="df-edit-mode"
                    value={editDraft.marginMode}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, marginMode: e.target.value as MarginMode })
                    }
                    className={DIGIFLAZZ_SELECT_CLASS}
                  >
                    <option value="fixed">Nominal Tetap (+Rp)</option>
                    <option value="percent">Persentase (+%)</option>
                    <option value="custom">Harga Jual Kustom</option>
                  </select>
                </div>

                {editDraft.marginMode === "custom" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="df-edit-custom">Harga Jual (Rp)</Label>
                    <Input
                      id="df-edit-custom"
                      type="number"
                      min={1}
                      value={editDraft.customSell}
                      onChange={(e) => setEditDraft({ ...editDraft, customSell: e.target.value })}
                      className="min-h-11 tabular-nums"
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="df-edit-val">
                      {editDraft.marginMode === "fixed" ? "Margin (Rp)" : "Margin (%)"}
                    </Label>
                    <Input
                      id="df-edit-val"
                      type="number"
                      min={0}
                      step={editDraft.marginMode === "percent" ? "0.1" : "100"}
                      value={editDraft.marginValue}
                      onChange={(e) => setEditDraft({ ...editDraft, marginValue: e.target.value })}
                      className="min-h-11 tabular-nums"
                    />
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="df-edit-round">Pembulatan</Label>
                  <select
                    id="df-edit-round"
                    value={editDraft.roundTo}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, roundTo: Number(e.target.value) as RoundStep })
                    }
                    className={DIGIFLAZZ_SELECT_CLASS}
                  >
                    <option value={1}>Tanpa pembulatan</option>
                    <option value={100}>Ke atas Rp100</option>
                    <option value={500}>Ke atas Rp500</option>
                    <option value={1000}>Ke atas Rp1.000</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="df-edit-maxcost">Batas max_price (Rp)</Label>
                  <Input
                    id="df-edit-maxcost"
                    type="number"
                    min={1}
                    value={editDraft.maxCost}
                    onChange={(e) => setEditDraft({ ...editDraft, maxCost: e.target.value })}
                    className="min-h-11 tabular-nums"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Estimasi Harga Jual</span>
                  <span className="font-mono font-semibold text-foreground">
                    {formatRupiah(editPreview.sellingPrice)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-muted-foreground">Estimasi Laba Kotor</span>
                  <span
                    className={
                      editPreview.isLoss
                        ? "font-mono font-semibold text-destructive"
                        : "font-mono font-semibold text-success"
                    }
                  >
                    {formatRupiah(editPreview.grossProfit)} ({editPreview.markupPercent.toFixed(1)}%)
                  </span>
                </div>
              </div>

              {parseIntSafe(editDraft.sku.price_idr, 0) > parseIntSafe(editDraft.maxCost, 0) ? (
                <p className="rounded-lg border border-warning/40 bg-warning/15 px-3 py-2 text-xs text-warning-foreground dark:text-warning">
                  Modal Digiflazz saat ini ({formatRupiah(editDraft.sku.price_idr)}) melebihi batas{" "}
                  <code>max_price</code> ({formatRupiah(editDraft.maxCost)}). Naikkan{" "}
                  <code>max_price</code> agar produk tidak tampil Gangguan di{" "}
                  <code>{control.storefront_path}</code>.
                </p>
              ) : null}

              <div className="flex items-center justify-between rounded-lg border border-border px-3.5 py-2.5">
                <Label htmlFor="df-edit-active" className="text-sm font-medium">
                  Tayangkan di {control.storefront_path}
                </Label>
                <Switch
                  id="df-edit-active"
                  checked={editDraft.active}
                  onCheckedChange={(checked) => setEditDraft({ ...editDraft, active: checked })}
                />
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditDraft(null)}>
                  Batal
                </Button>
                <Button type="submit" disabled={busy || editPreview.isLoss}>
                  Simpan SKU
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
