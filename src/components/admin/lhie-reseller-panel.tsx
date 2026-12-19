import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ExternalLink,
  ImageIcon,
  Layers,
  RefreshCw,
  Send,
  ShieldCheck,
  ShieldOff,
  Store,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  EmptyRow,
  SearchField,
  StatStrip,
  useCan,
} from "@/components/admin/admin-ui";
import {
  AiProductImageAction,
  BulkAiImageDialog,
} from "@/components/admin/ai-product-image-control";
import {
  AdminPushToMarketplaceDialog,
  ResellerListingsTab,
  ResellerOrdersAndMetricsTab,
  type AdminPushPayload,
} from "@/components/admin/reseller-marketplace-ops";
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
import { Textarea } from "@/components/ui/textarea";
import { setStoreReseller } from "@/lib/admin-seller.functions";
import { formatRupiah } from "@/lib/format";
import { updateLhieAdmin } from "@/lib/lhie-admin.functions";
import {
  adminNotifyResellerPriceImpact,
  adminPushResellerProductsToStores,
  adminSetResellerListingStatus,
  bulkOpenResellerCatalog,
  listResellerAdminStores,
  loadResellerAdmin,
  loadResellerMarketplaceOverview,
  saveResellerAutoSync,
  saveResellerCatalogItem,
  type AdminResellerStoreRow,
  type ResellerAdminItem,
  type ResellerAdminState,
  type ResellerAutoSyncConfig,
  type ResellerMarketplaceListing,
} from "@/lib/lhie-reseller.functions";
import {
  computeAutoResellerPricing,
  computeSellerAutoPrice,
  parseIdr,
  sanitizeResellerName,
} from "@/lib/reseller-pricing";
import { cn, toSafeUiErrorMessage } from "@/lib/utils";

type ResellerTab = "catalog" | "listings" | "orders" | "autosync" | "stores";
type CatalogFilter = "all" | "active" | "unset";
type StoreFilter = "all" | "enabled" | "disabled";

const RESELLER_TABS: { id: ResellerTab; label: string }[] = [
  { id: "catalog", label: "Katalog & Harga" },
  { id: "listings", label: "Listing Marketplace" },
  { id: "orders", label: "Pesanan & Laba" },
  { id: "autosync", label: "Auto-Tambah & Formula" },
  { id: "stores", label: "Toko Reseller & Izin" },
];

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

function formatDateShort(value: string | null | undefined): string {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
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
  const loadStores = useServerFn(listResellerAdminStores);
  const loadMarketplace = useServerFn(loadResellerMarketplaceOverview);
  const save = useServerFn(saveResellerCatalogItem);
  const bulkOpen = useServerFn(bulkOpenResellerCatalog);
  const saveAutoSync = useServerFn(saveResellerAutoSync);
  const syncSupplier = useServerFn(updateLhieAdmin);
  const toggleStorePermission = useServerFn(setStoreReseller);
  const pushToStores = useServerFn(adminPushResellerProductsToStores);
  const setListingStatus = useServerFn(adminSetResellerListingStatus);
  const notifyPriceImpact = useServerFn(adminNotifyResellerPriceImpact);

  const canViewSellers = useCan("sellers.view");
  const canManageSellers = useCan("sellers.manage");

  const [activeTab, setActiveTab] = useState<ResellerTab>("catalog");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const [filter, setFilter] = useState<CatalogFilter>("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<ResellerAdminItem | null>(null);
  const [bulkOpenDialog, setBulkOpenDialog] = useState(false);
  const [bulkAiOpen, setBulkAiOpen] = useState(false);
  const [pushPreset, setPushPreset] = useState<{
    storeIds?: string[];
    catalogIds?: string[];
  } | null>(null);
  const [notifyingCatalogId, setNotifyingCatalogId] = useState<string | null>(null);

  const [storeFilter, setStoreFilter] = useState<StoreFilter>("all");
  const [storeSearch, setStoreSearch] = useState("");
  const [permissionTarget, setPermissionTarget] = useState<{
    store: AdminResellerStoreRow;
    nextEnabled: boolean;
  } | null>(null);

  const query = useQuery({
    queryKey: ["lhie-reseller-admin"],
    queryFn: () => load(),
  });

  const storesQuery = useQuery({
    queryKey: ["lhie-reseller-admin-stores"],
    enabled: canViewSellers,
    queryFn: () => loadStores(),
  });

  const marketplaceQuery = useQuery({
    queryKey: ["lhie-reseller-marketplace"],
    queryFn: () => loadMarketplace({ data: { ordersLimit: 80 } }),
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

  const allStores: AdminResellerStoreRow[] = useMemo(() => {
    if (canViewSellers && storesQuery.data?.ok) {
      return storesQuery.data.stores;
    }
    return (state?.stores ?? []).map((s) => ({
      id: s.id,
      name: s.name,
      slug: s.slug,
      status: s.status,
      reseller_enabled: true,
      reseller_enabled_at: s.reseller_enabled_at,
      reseller_products: s.reseller_products,
    }));
  }, [canViewSellers, storesQuery.data, state?.stores]);

  const storeCounts = useMemo(() => {
    const enabledCount = allStores.filter((s) => s.reseller_enabled).length;
    return {
      all: allStores.length,
      enabled: enabledCount,
      disabled: allStores.length - enabledCount,
    };
  }, [allStores]);

  const filteredStores = useMemo(() => {
    const term = storeSearch.trim().toLowerCase();
    return allStores.filter((s) => {
      if (storeFilter === "enabled" && !s.reseller_enabled) return false;
      if (storeFilter === "disabled" && s.reseller_enabled) return false;
      if (!term) return true;
      return s.name.toLowerCase().includes(term) || s.slug.toLowerCase().includes(term);
    });
  }, [allStores, storeFilter, storeSearch]);

  const topAdoptedItems = useMemo(() => {
    return [...(state?.items ?? [])]
      .filter((i) => i.configured && i.reseller_products > 0)
      .sort((a, b) => b.reseller_products - a.reseller_products)
      .slice(0, 10);
  }, [state?.items]);

  const mutation = useMutation({
    mutationFn: async (payload: SavePayload & { notifyAffected?: boolean }) => {
      const { notifyAffected, ...rest } = payload;
      const res = await save({ data: rest });
      return { res, notifyAffected: Boolean(notifyAffected) };
    },
    onSuccess: async ({ res, notifyAffected }) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Katalog reseller disimpan.");
      setEditing(null);
      if (notifyAffected && res.result.catalog_id) {
        const notifyRes = await notifyPriceImpact({
          data: { catalogId: res.result.catalog_id },
        });
        if (notifyRes.ok && notifyRes.result.notified > 0) {
          toast.info(
            `Notifikasi penyesuaian harga terkirim ke ${notifyRes.result.notified} listing reseller terdampak.`,
          );
        }
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["lhie-reseller-admin"] }),
        qc.invalidateQueries({ queryKey: ["lhie-reseller-marketplace"] }),
      ]);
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

  const syncCatalogMutation = useMutation({
    mutationFn: () => syncSupplier({ data: { action: "fetch_catalog" } }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error ?? "Gagal mengambil katalog supplier terbaru.");
        return;
      }
      const count = "count" in res && typeof res.count === "number" ? res.count : null;
      toast.success(
        count !== null
          ? `Katalog supplier diperbarui (${count} SKU).`
          : "Katalog supplier diperbarui.",
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["lhie-reseller-admin"] }),
        qc.invalidateQueries({ queryKey: ["admin-lhie"] }),
      ]);
    },
    onError: () => toast.error("Gagal menyinkronkan katalog supplier."),
  });

  const storePermissionMutation = useMutation({
    mutationFn: (payload: { storeId: string; enabled: boolean; reason: string }) =>
      toggleStorePermission({ data: payload }),
    onSuccess: async (res) => {
      if ("forbidden" in res) {
        toast.error("Anda tidak memiliki izin mengubah status reseller toko.");
        return;
      }
      if (!res.ok) {
        toast.error(res.error ?? "Status izin reseller toko gagal diperbarui.");
        return;
      }
      toast.success(
        permissionTarget?.nextEnabled
          ? `Izin reseller untuk ${permissionTarget.store.name} diaktifkan.`
          : `Izin reseller untuk ${permissionTarget?.store.name ?? "toko"} dicabut.`,
      );
      setPermissionTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["lhie-reseller-admin"] }),
        qc.invalidateQueries({ queryKey: ["lhie-reseller-admin-stores"] }),
        qc.invalidateQueries({ queryKey: ["lhie-reseller-marketplace"] }),
      ]);
    },
    onError: () => toast.error("Gagal memperbarui izin reseller toko."),
  });

  const pushMutation = useMutation({
    mutationFn: (payload: AdminPushPayload) => pushToStores({ data: payload }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.created > 0) {
        const extra: string[] = [];
        if (res.skipped > 0) extra.push(`${res.skipped} sudah ada`);
        if (res.failed > 0) extra.push(`${res.failed} gagal`);
        toast.success(
          `${res.created} listing reseller ditambahkan ke etalase toko${extra.length > 0 ? ` (${extra.join(", ")})` : ""}.`,
        );
        setPushPreset(null);
      } else if (res.failed > 0) {
        toast.error(res.lastError ?? "Produk reseller gagal ditambahkan ke toko.");
      } else {
        toast.info("Semua produk terpilih sudah ada di toko reseller tujuan.");
        setPushPreset(null);
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["lhie-reseller-admin"] }),
        qc.invalidateQueries({ queryKey: ["lhie-reseller-admin-stores"] }),
        qc.invalidateQueries({ queryKey: ["lhie-reseller-marketplace"] }),
      ]);
    },
    onError: () => toast.error("Gagal menambahkan produk reseller ke toko."),
  });

  const listingStatusMutation = useMutation({
    mutationFn: (payload: { productId: string; status: "published" | "draft"; reason: string }) =>
      setListingStatus({ data: payload }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.result.status === "published"
          ? "Listing reseller ditayangkan di marketplace."
          : "Listing reseller dijeda ke draf.",
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["lhie-reseller-marketplace"] }),
        qc.invalidateQueries({ queryKey: ["lhie-reseller-admin"] }),
      ]);
    },
    onError: () => toast.error("Status listing reseller gagal diperbarui."),
  });

  const notifyPriceMutation = useMutation({
    mutationFn: async (catalogId: string) => {
      setNotifyingCatalogId(catalogId);
      try {
        return await notifyPriceImpact({ data: { catalogId } });
      } finally {
        setNotifyingCatalogId(null);
      }
    },
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.result.notified === 0) {
        toast.info("Tidak ada listing reseller yang berada di bawah batas harga saat ini.");
      } else {
        toast.success(
          `Notifikasi penyesuaian harga terkirim ke ${res.result.notified} listing reseller.`,
        );
      }
    },
    onError: () => toast.error("Notifikasi dampak harga gagal dikirim."),
  });

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % RESELLER_TABS.length;
    else if (event.key === "ArrowLeft")
      next = (index - 1 + RESELLER_TABS.length) % RESELLER_TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = RESELLER_TABS.length - 1;
    if (next >= 0) {
      event.preventDefault();
      setActiveTab(RESELLER_TABS[next].id);
      tabRefs.current[next]?.focus();
    }
  }

  if (query.isPending) return <AdminLoading label="Memuat program reseller..." />;
  if (!result || !result.ok || !state) {
    return (
      <div className="rounded-xl border border-border bg-card p-5 text-sm">
        <p className="font-semibold text-foreground">Data program reseller belum bisa dimuat</p>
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

  const platformRevenue = parseIdr(state.metrics.platform_revenue_idr) ?? 0;
  const supplierCostTotal = parseIdr(state.metrics.supplier_cost_idr) ?? 0;
  const platformNetProfit = platformRevenue - supplierCostTotal;
  const autoSyncActive = Boolean(state.auto_sync?.enabled);
  const marketplaceError = marketplaceQuery.error
    ? toSafeUiErrorMessage(marketplaceQuery.error, "Data listing & pesanan reseller gagal dimuat.")
    : marketplaceQuery.data && !marketplaceQuery.data.ok
      ? marketplaceQuery.data.error
      : null;
  const storesError = canViewSellers
    ? storesQuery.error
      ? toSafeUiErrorMessage(storesQuery.error, "Daftar toko seller gagal dimuat.")
      : storesQuery.data && !storesQuery.data.ok
        ? storesQuery.data.error
        : null
    : null;

  const marketplaceListings =
    marketplaceQuery.data && marketplaceQuery.data.ok ? marketplaceQuery.data.listings : [];
  const marketplaceOrders =
    marketplaceQuery.data && marketplaceQuery.data.ok ? marketplaceQuery.data.orders : [];
  const marketplaceMigrationReady =
    marketplaceQuery.data ? marketplaceQuery.data.migrationReady : true;
  const priceIssueCount = marketplaceListings.filter(
    (l) => l.below_cost || l.below_minimum,
  ).length;
  const readyListingsCount = marketplaceListings.filter((l) => l.checkout_ready).length;
  const canPushToMarketplace =
    canManageSellers && state.stores.some((s) => s.status === "active") && counts.active > 0;

  return (
    <div className="space-y-6">
      <StatStrip
        items={[
          {
            label: "SKU Reseller Aktif",
            value: `${counts.active} / ${counts.all}`,
            tone: counts.active > 0 ? "success" : "neutral",
            hint:
              counts.eligibleUnsetAvailable > 0
                ? `${counts.eligibleUnsetAvailable} SKU siap dibuka`
                : "Semua SKU tersedia sudah diatur",
          },
          {
            label: "Listing di Marketplace",
            value: marketplaceError ? "-" : marketplaceListings.length,
            tone: marketplaceError
              ? "warning"
              : priceIssueCount > 0
                ? "danger"
                : readyListingsCount > 0
                  ? "success"
                  : "neutral",
            hint: marketplaceError
              ? "Gagal memuat data listing"
              : priceIssueCount > 0
                ? `${priceIssueCount} harga di bawah modal/min`
                : `${readyListingsCount} listing siap checkout`,
          },
          {
            label: "Toko Mitra Reseller",
            value: state.stores.length,
            tone: state.stores.length > 0 ? "accent" : "neutral",
            hint: autoSyncActive ? "Auto-masuk SKU baru aktif" : "Auto-masuk SKU baru nonaktif",
          },
          {
            label: "Laba Bersih Platform",
            value: formatRupiah(platformNetProfit),
            tone: platformNetProfit > 0 ? "success" : platformNetProfit < 0 ? "danger" : "neutral",
            hint: `${state.metrics.orders} order · omzet ${idr(state.metrics.gross_sales_idr)}`,
          },
        ]}
      />

      <div
        role="tablist"
        aria-label="Bagian Program Reseller"
        className="flex flex-nowrap overflow-x-auto border-b border-border"
      >
        {RESELLER_TABS.map((tab, index) => {
          const selected = activeTab === tab.id;
          const badge =
            tab.id === "catalog"
              ? counts.active
              : tab.id === "listings"
                ? marketplaceListings.length
                : tab.id === "orders"
                  ? state.metrics.orders
                  : tab.id === "stores"
                    ? state.stores.length
                    : null;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              id={`reseller-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => onTabKeyDown(e, index)}
              className={cn(
                "relative inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                selected
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <span>{tab.label}</span>
              {badge !== null ? (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] tabular-nums",
                    tab.id === "listings" && priceIssueCount > 0
                      ? "bg-destructive/15 font-semibold text-destructive"
                      : selected
                        ? "bg-primary/12 font-semibold text-primary"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {badge}
                </span>
              ) : null}
              {tab.id === "autosync" && autoSyncActive ? (
                <span className="size-2 rounded-full bg-success" aria-label="Aktif" />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* TAB 1: KATALOG & HARGA */}
      <section
        id="reseller-panel-catalog"
        role="tabpanel"
        aria-labelledby="reseller-tab-catalog"
        hidden={activeTab !== "catalog"}
        className="space-y-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-foreground">
              Katalog White-Label untuk Mitra Reseller
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Seller hanya menerima nama white-label, deskripsi, gambar, dan modal reseller. Nama
              supplier, SKU asli, dan harga modal supplier tidak pernah dikirim ke seller.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManageSellers ? (
              <Button
                type="button"
                className="min-h-11"
                onClick={() => setPushPreset({})}
                disabled={!canPushToMarketplace}
              >
                <Send className="mr-1.5 size-4" aria-hidden="true" />
                Tambahkan ke Toko Reseller
              </Button>
            ) : null}
            <Button
              type="button"
              variant={canManageSellers ? "outline" : "default"}
              className="min-h-11"
              onClick={() => setBulkOpenDialog(true)}
              disabled={state.items.length === 0}
            >
              <Layers className="mr-1.5 size-4" aria-hidden="true" />
              {counts.eligibleUnsetAvailable > 0
                ? `Buka massal (${counts.eligibleUnsetAvailable})`
                : "Buka massal / hitung ulang"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => setBulkAiOpen(true)}
              disabled={counts.active === 0}
            >
              <ImageIcon className="mr-1.5 size-4" aria-hidden="true" />
              Gambar AI Massal
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => syncCatalogMutation.mutate()}
              disabled={syncCatalogMutation.isPending}
            >
              <RefreshCw
                className={cn("mr-1.5 size-4", syncCatalogMutation.isPending && "animate-spin")}
                aria-hidden="true"
              />
              {syncCatalogMutation.isPending ? "Menyinkronkan..." : "Tarik katalog supplier"}
            </Button>
          </div>
        </div>

        <search className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="group"
            aria-label="Filter status katalog reseller"
            className="flex flex-wrap gap-1.5"
          >
            {(
              [
                { key: "all", label: "Semua", count: counts.all },
                { key: "active", label: "Dibuka ke seller", count: counts.active },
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
            label="Cari produk reseller"
            value={search}
            onChange={setSearch}
            placeholder="Cari nama produk atau SKU..."
            className="sm:w-72"
          />
        </search>

        {items.length === 0 ? (
          <EmptyRow
            message={
              state.items.length === 0
                ? "Snapshot katalog supplier masih kosong. Klik 'Tarik katalog supplier' untuk mengambil produk terbaru."
                : "Tidak ada produk yang cocok dengan filter ini."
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
                  className="flex flex-col gap-3 px-4 py-3.5 lg:flex-row lg:items-center lg:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {item.default_name ?? item.supplier_name ?? `SKU ${item.lhie_product_id}`}
                      </p>
                      {item.configured ? (
                        <Badge
                          variant={item.enabled ? "default" : "secondary"}
                          className={cn(
                            "text-[11px]",
                            item.enabled
                              ? "border-transparent bg-success/15 text-success hover:bg-success/15"
                              : "",
                          )}
                        >
                          {item.enabled ? "Dibuka" : "Ditutup"}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[11px] text-muted-foreground">
                          Belum diatur
                        </Badge>
                      )}
                      {!item.supplier_available ? (
                        <Badge
                          variant="outline"
                          className="border-warning/40 bg-warning/15 text-[11px] text-warning-foreground dark:text-warning"
                        >
                          Stok supplier kosong
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      Internal supplier: {item.supplier_name ?? "-"}
                      {item.plan_label ? ` · ${item.plan_label}` : ""} · SKU{" "}
                      <span className="font-mono">#{item.lhie_product_id}</span>
                      {item.stock_available !== null ? ` · Stok ${item.stock_available}` : ""}
                    </p>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4 lg:w-[440px] lg:text-right">
                    <div>
                      <dt className="text-muted-foreground">Modal supplier</dt>
                      <dd className="font-semibold tabular-nums">{idr(item.supplier_cost_idr)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Modal reseller</dt>
                      <dd className="font-semibold tabular-nums">{idr(item.reseller_cost_idr)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Min. jual seller</dt>
                      <dd className="font-semibold tabular-nums">
                        {idr(item.min_selling_price_idr)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Margin platform</dt>
                      <dd
                        className={cn(
                          "font-semibold tabular-nums",
                          margin !== null && margin < 0
                            ? "text-destructive"
                            : margin !== null && margin > 0
                              ? "text-success"
                              : "",
                        )}
                      >
                        {margin === null ? "-" : formatRupiah(margin)}
                      </dd>
                    </div>
                  </dl>

                  <div className="flex flex-wrap items-center justify-between gap-2 lg:w-[235px] lg:justify-end">
                    {item.configured ? (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {item.reseller_products} toko
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground lg:hidden">Belum dibuka</span>
                    )}
                    {canPushToMarketplace && item.configured && item.enabled && item.catalog_id ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-h-10 text-xs"
                        onClick={() => setPushPreset({ catalogIds: [item.catalog_id!] })}
                      >
                        <Send className="mr-1 size-3.5" aria-hidden="true" />
                        Push ke toko
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant={item.configured ? "outline" : "default"}
                      className="min-h-10"
                      onClick={() => setEditing(item)}
                    >
                      {item.configured ? "Atur" : "Buka reseller"}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* TAB 2: LISTING MARKETPLACE */}
      <section
        id="reseller-panel-listings"
        role="tabpanel"
        aria-labelledby="reseller-tab-listings"
        hidden={activeTab !== "listings"}
      >
        <ResellerListingsTab
          listings={marketplaceListings}
          migrationReady={marketplaceMigrationReady}
          loading={marketplaceQuery.isPending}
          fetching={marketplaceQuery.isFetching}
          error={marketplaceError}
          canManageSellers={canManageSellers}
          canPush={canPushToMarketplace}
          notifyingCatalogId={notifyingCatalogId}
          savingStatus={listingStatusMutation.isPending}
          onRefetch={() => void marketplaceQuery.refetch()}
          onOpenPush={() => setPushPreset({})}
          onNotifyPriceImpact={(catalogId) => notifyPriceMutation.mutate(catalogId)}
          onChangeListingStatus={async (payload) => {
            try {
              const res = await listingStatusMutation.mutateAsync(payload);
              return Boolean(res?.ok);
            } catch {
              return false;
            }
          }}
        />
      </section>

      {/* TAB 3: PESANAN & LABA */}
      <section
        id="reseller-panel-orders"
        role="tabpanel"
        aria-labelledby="reseller-tab-orders"
        hidden={activeTab !== "orders"}
      >
        <ResellerOrdersAndMetricsTab
          state={state}
          orders={marketplaceOrders}
          migrationReady={marketplaceMigrationReady}
          loading={marketplaceQuery.isPending}
          fetching={marketplaceQuery.isFetching}
          error={marketplaceError}
          topAdoptedItems={topAdoptedItems}
          onRefetch={() => {
            void query.refetch();
            void marketplaceQuery.refetch();
          }}
        />
      </section>

      {/* TAB 4: AUTO-TAMBAH & FORMULA */}
      <section
        id="reseller-panel-autosync"
        role="tabpanel"
        aria-labelledby="reseller-tab-autosync"
        hidden={activeTab !== "autosync"}
      >
        <AutoSyncWorkspace
          key={JSON.stringify(state.auto_sync ?? null)}
          config={state.auto_sync}
          categories={state.categories}
          eligibleUnsetAvailable={counts.eligibleUnsetAvailable}
          sampleItem={sampleItem}
          saving={autoSyncMutation.isPending}
          onSave={(payload) => autoSyncMutation.mutate(payload)}
          onOpenBulkDialog={() => setBulkOpenDialog(true)}
        />
      </section>

      {/* TAB 3: TOKO RESELLER & IZIN */}
      <section
        id="reseller-panel-stores"
        role="tabpanel"
        aria-labelledby="reseller-tab-stores"
        hidden={activeTab !== "stores"}
        className="space-y-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-foreground">
              Manajemen Izin Toko Mitra Reseller
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Aktifkan atau cabut izin reseller per toko seller. Setiap perubahan dicatat di audit
              log dan mewajibkan alasan operasional.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="min-h-10"
            onClick={() => {
              void query.refetch();
              if (canViewSellers) void storesQuery.refetch();
            }}
            disabled={query.isFetching || storesQuery.isFetching}
          >
            <RefreshCw
              className={cn(
                "mr-1.5 size-4",
                (query.isFetching || storesQuery.isFetching) && "animate-spin",
              )}
              aria-hidden="true"
            />
            Muat ulang daftar toko
          </Button>
        </div>

        <search className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div role="group" aria-label="Filter toko reseller" className="flex flex-wrap gap-1.5">
            {(
              [
                { key: "all", label: "Semua toko", count: storeCounts.all },
                { key: "enabled", label: "Reseller aktif", count: storeCounts.enabled },
                { key: "disabled", label: "Belum diizinkan", count: storeCounts.disabled },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={storeFilter === f.key}
                onClick={() => setStoreFilter(f.key)}
                className={cn(
                  "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  storeFilter === f.key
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
            id="reseller-store-search"
            label="Cari toko seller"
            value={storeSearch}
            onChange={setStoreSearch}
            placeholder="Cari nama toko atau slug..."
            className="sm:w-72"
          />
        </search>

        {canViewSellers && storesQuery.isPending ? (
          <AdminLoading label="Memuat daftar toko seller..." />
        ) : storesError ? (
          <AdminError message={storesError} />
        ) : filteredStores.length === 0 ? (
          <EmptyRow
            message={
              allStores.length === 0
                ? "Belum ada toko seller aktif di marketplace."
                : "Tidak ada toko yang cocok dengan filter ini."
            }
          />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {filteredStores.map((store) => {
              const isSuspended = store.status !== "active";
              return (
                <li
                  key={store.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Store className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <p className="truncate text-sm font-semibold text-foreground">{store.name}</p>
                      {store.reseller_enabled ? (
                        <Badge
                          variant="default"
                          className="border-transparent bg-success/15 text-[11px] text-success hover:bg-success/15"
                        >
                          Izin Reseller Aktif
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="text-[11px]">
                          Belum Diizinkan
                        </Badge>
                      )}
                      {isSuspended ? (
                        <Badge variant="destructive" className="text-[11px]">
                          Toko Ditangguhkan
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      /toko/{store.slug} ·{" "}
                      <span className="tabular-nums">{store.reseller_products}</span> produk
                      reseller
                      {store.reseller_enabled && store.reseller_enabled_at
                        ? ` · Aktif sejak ${formatDateShort(store.reseller_enabled_at)}`
                        : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild variant="ghost" className="min-h-10 text-xs">
                      <Link to="/admin/seller/$id" params={{ id: store.id }}>
                        Detail toko
                        <ExternalLink className="ml-1.5 size-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
                    {canManageSellers && store.reseller_enabled && !isSuspended && counts.active > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-10 text-xs"
                        onClick={() => setPushPreset({ storeIds: [store.id] })}
                      >
                        <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                        Tambah produk
                      </Button>
                    ) : null}
                    {canManageSellers ? (
                      store.reseller_enabled ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-10 text-destructive hover:text-destructive"
                          onClick={() =>
                            setPermissionTarget({ store, nextEnabled: false })
                          }
                        >
                          <ShieldOff className="mr-1.5 size-4" aria-hidden="true" />
                          Cabut izin
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          className="min-h-10"
                          disabled={isSuspended}
                          onClick={() =>
                            setPermissionTarget({ store, nextEnabled: true })
                          }
                        >
                          <ShieldCheck className="mr-1.5 size-4" aria-hidden="true" />
                          Aktifkan reseller
                        </Button>
                      )
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {editing ? (
        <ResellerItemDialog
          key={editing.lhie_product_id}
          item={editing}
          autoSync={state.auto_sync}
          categories={state.categories}
          existingListings={marketplaceListings.filter((l) => l.catalog_id === editing.catalog_id)}
          saving={mutation.isPending}
          onClose={() => setEditing(null)}
          onSubmit={(payload) => mutation.mutate(payload)}
        />
      ) : null}

      {pushPreset ? (
        <AdminPushToMarketplaceDialog
          enabledItems={state.items}
          activeResellerStores={state.stores}
          initialStoreIds={pushPreset.storeIds}
          initialCatalogIds={pushPreset.catalogIds}
          saving={pushMutation.isPending}
          onClose={() => setPushPreset(null)}
          onSubmit={(payload) => pushMutation.mutate(payload)}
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

      <BulkAiImageDialog
        scope="reseller"
        open={bulkAiOpen}
        onOpenChange={setBulkAiOpen}
        onCompleted={() => {
          void qc.invalidateQueries({ queryKey: ["lhie-reseller-admin"] });
          void qc.invalidateQueries({ queryKey: ["lhie-reseller-marketplace"] });
        }}
      />

      {permissionTarget ? (
        <StoreResellerPermissionDialog
          store={permissionTarget.store}
          nextEnabled={permissionTarget.nextEnabled}
          saving={storePermissionMutation.isPending}
          onClose={() => setPermissionTarget(null)}
          onSubmit={(reason) =>
            storePermissionMutation.mutate({
              storeId: permissionTarget.store.id,
              enabled: permissionTarget.nextEnabled,
              reason,
            })
          }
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

function AutoSyncWorkspace({
  config,
  categories,
  eligibleUnsetAvailable,
  sampleItem,
  saving,
  onSave,
  onOpenBulkDialog,
}: {
  config?: ResellerAutoSyncConfig;
  categories: ResellerAdminState["categories"];
  eligibleUnsetAvailable: number;
  sampleItem: ResellerAdminItem | null;
  saving: boolean;
  onSave: (payload: AutoSyncPayload) => void;
  onOpenBulkDialog: () => void;
}) {
  const [enabled, setEnabled] = useState(config?.enabled ?? false);
  const [bufferPct, setBufferPct] = useState(bpsToPercentStr(config?.buffer_bps ?? 500));
  const [markupPct, setMarkupPct] = useState(bpsToPercentStr(config?.markup_bps ?? 1500));
  const [minMarginPct, setMinMarginPct] = useState(bpsToPercentStr(config?.min_margin_bps));
  const [categoryId, setCategoryId] = useState(config?.default_category_id ?? "");
  const [syncNow, setSyncNow] = useState(eligibleUnsetAvailable > 0);
  const [error, setError] = useState<string | null>(null);

  const defaultSampleCost = parseIdr(sampleItem?.supplier_cost_idr) ?? 25000;
  const [simSupplierInput, setSimSupplierInput] = useState(String(defaultSampleCost));
  const [simSellerMarkupPct, setSimSellerMarkupPct] = useState("20");

  const bufferRef = useRef<HTMLInputElement>(null);
  const markupRef = useRef<HTMLInputElement>(null);
  const minMarginRef = useRef<HTMLInputElement>(null);

  const simCost = Math.max(0, Number(simSupplierInput || 0));
  const preview = computeAutoResellerPricing(simCost, {
    bufferBps: percentToBps(bufferPct) ?? 0,
    markupBps: percentToBps(markupPct) ?? 0,
    minMarginBps: minMarginPct.trim() === "" ? null : percentToBps(minMarginPct),
  });
  const sellerSim = computeSellerAutoPrice(preview.resellerCostIdr, preview.minSellingPriceIdr, {
    mode: "percent",
    value: Number(simSellerMarkupPct || 0),
    roundTo: 500,
  });
  const platformNet = preview.resellerCostIdr - simCost;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const bufferBps = percentToBps(bufferPct);
    const markupBps = percentToBps(markupPct);
    const minMarginBps = minMarginPct.trim() === "" ? null : percentToBps(minMarginPct);
    if (bufferBps === null || bufferBps > 10000) {
      setError("Buffer batas modal harus antara 0% sampai 100%.");
      bufferRef.current?.focus();
      return;
    }
    if (markupBps === null || markupBps > 50000) {
      setError("Margin platform harus antara 0% sampai 500%.");
      markupRef.current?.focus();
      return;
    }
    if (minMarginPct.trim() !== "" && (minMarginBps === null || minMarginBps > 50000)) {
      setError("Margin minimum seller harus antara 0% sampai 500%.");
      minMarginRef.current?.focus();
      return;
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
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section
        aria-labelledby="reseller-autosync-heading"
        className="rounded-xl border border-border bg-card p-5"
      >
        <form className="space-y-5" onSubmit={handleSubmit} noValidate>
          <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
            <div>
              <h2 id="reseller-autosync-heading" className="text-base font-bold text-foreground">
                Aturan Auto-Masuk Katalog Reseller
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Saat aktif, setiap SKU baru dari supplier yang tersedia otomatis ditambahkan ke
                Katalog Reseller dengan nama white-label dan formula harga di bawah ini, tanpa
                menimpa produk reseller yang sudah Anda atur manual.
              </p>
            </div>
            <Switch
              id="reseller-autosync-switch"
              aria-label="Aktifkan auto-masuk katalog reseller saat sinkron"
              checked={enabled}
              onCheckedChange={setEnabled}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="auto-buffer">Buffer batas modal (%)</Label>
              <Input
                ref={bufferRef}
                id="auto-buffer"
                name="buffer_pct"
                value={bufferPct}
                onChange={(e) => setBufferPct(onlyPercent(e.target.value))}
                inputMode="decimal"
                className="min-h-11 tabular-nums"
              />
              <p className="text-[11px] text-muted-foreground">
                Batas atas proteksi bila harga supplier naik.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="auto-markup">Margin platform (%)</Label>
              <Input
                ref={markupRef}
                id="auto-markup"
                name="markup_pct"
                value={markupPct}
                onChange={(e) => setMarkupPct(onlyPercent(e.target.value))}
                inputMode="decimal"
                className="min-h-11 tabular-nums"
              />
              <p className="text-[11px] text-muted-foreground">
                Tambahan di atas batas modal menjadi modal reseller.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="auto-min-margin">Min. margin seller (%)</Label>
              <Input
                ref={minMarginRef}
                id="auto-min-margin"
                name="min_margin_pct"
                value={minMarginPct}
                onChange={(e) => setMinMarginPct(onlyPercent(e.target.value))}
                inputMode="decimal"
                placeholder="Opsional"
                className="min-h-11 tabular-nums"
              />
              <p className="text-[11px] text-muted-foreground">
                Menjaga agar seller tidak banting harga terlalu rendah.
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="auto-category">Kategori bawaan produk reseller</Label>
            <select
              id="auto-category"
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

          {enabled && eligibleUnsetAvailable > 0 ? (
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface px-3.5 text-sm text-foreground">
              <input
                type="checkbox"
                name="sync_now"
                checked={syncNow}
                onChange={(e) => setSyncNow(e.target.checked)}
                className="size-4 accent-[var(--color-primary)]"
              />
              <span>
                Sekaligus buka{" "}
                <strong className="tabular-nums">{eligibleUnsetAvailable} SKU</strong> yang belum
                diatur sekarang juga
              </span>
            </label>
          ) : null}

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button type="submit" className="min-h-11" disabled={saving}>
              {saving ? "Menyimpan..." : "Simpan aturan auto-masuk"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={onOpenBulkDialog}
            >
              Jalankan buka massal / hitung ulang harga
            </Button>
          </div>
        </form>
      </section>

      <aside
        aria-labelledby="reseller-sim-heading"
        className="rounded-xl border border-border bg-card p-5"
      >
        <h3 id="reseller-sim-heading" className="text-sm font-bold text-foreground">
          Simulasi Rantai Harga Reseller
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Uji formula Anda sebelum diterapkan ke katalog reseller.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="sim-supplier-cost" className="text-xs">
              Contoh modal supplier (Rp)
            </Label>
            <Input
              id="sim-supplier-cost"
              value={simSupplierInput}
              onChange={(e) => setSimSupplierInput(onlyDigits(e.target.value))}
              inputMode="numeric"
              className="min-h-10 tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sim-seller-markup" className="text-xs">
              Asumsi markup seller (%)
            </Label>
            <Input
              id="sim-seller-markup"
              value={simSellerMarkupPct}
              onChange={(e) => setSimSellerMarkupPct(onlyPercent(e.target.value))}
              inputMode="decimal"
              className="min-h-10 tabular-nums"
            />
          </div>
        </div>

        <dl className="mt-4 divide-y divide-border/80 rounded-lg border border-border bg-surface px-3.5 text-xs">
          <div className="flex items-center justify-between py-2.5">
            <dt className="text-muted-foreground">1. Modal supplier</dt>
            <dd className="font-medium tabular-nums text-foreground">{formatRupiah(simCost)}</dd>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <dt className="text-muted-foreground">2. Batas modal proteksi</dt>
            <dd className="font-medium tabular-nums text-foreground">
              {formatRupiah(preview.maxSupplierCostIdr)}
            </dd>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <dt className="font-medium text-foreground">3. Modal reseller (ke seller)</dt>
            <dd className="font-bold tabular-nums text-foreground">
              {formatRupiah(preview.resellerCostIdr)}
            </dd>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <dt className="text-muted-foreground">Est. laba platform / unit</dt>
            <dd
              className={cn(
                "font-semibold tabular-nums",
                platformNet >= 0 ? "text-success" : "text-destructive",
              )}
            >
              {formatRupiah(platformNet)}
            </dd>
          </div>
          {preview.minSellingPriceIdr !== null ? (
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-muted-foreground">4. Harga minimum seller</dt>
              <dd className="font-medium tabular-nums text-foreground">
                {formatRupiah(preview.minSellingPriceIdr)}
              </dd>
            </div>
          ) : null}
          <div className="flex items-center justify-between py-2.5">
            <dt className="font-medium text-foreground">5. Simulasi harga di toko seller</dt>
            <dd className="font-bold tabular-nums text-foreground">
              {formatRupiah(sellerSim.price)}
            </dd>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <dt className="text-muted-foreground">Est. profit seller / unit</dt>
            <dd className="font-semibold tabular-nums text-primary">
              {formatRupiah(sellerSim.profit)} ({sellerSim.marginPercent}%)
            </dd>
          </div>
        </dl>
      </aside>
    </div>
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

  const bufferRef = useRef<HTMLInputElement>(null);
  const markupRef = useRef<HTMLInputElement>(null);
  const minMarginRef = useRef<HTMLInputElement>(null);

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
      setError("Buffer batas modal harus antara 0% sampai 100%.");
      bufferRef.current?.focus();
      return;
    }
    if (markupBps === null || markupBps > 50000) {
      setError("Margin platform harus antara 0% sampai 500%.");
      markupRef.current?.focus();
      return;
    }
    if (minMarginPct.trim() !== "" && (minMarginBps === null || minMarginBps > 50000)) {
      setError("Margin minimum seller harus antara 0% sampai 500%.");
      minMarginRef.current?.focus();
      return;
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
                ref={bufferRef}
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
                ref={markupRef}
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
                ref={minMarginRef}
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
  existingListings,
  saving,
  onClose,
  onSubmit,
}: {
  item: ResellerAdminItem;
  autoSync?: ResellerAutoSyncConfig;
  categories: ResellerAdminState["categories"];
  existingListings: ResellerMarketplaceListing[];
  saving: boolean;
  onClose: () => void;
  onSubmit: (payload: SavePayload & { notifyAffected?: boolean }) => void;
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
  const [notifyAffected, setNotifyAffected] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const maxCostRef = useRef<HTMLInputElement>(null);
  const resellerCostRef = useRef<HTMLInputElement>(null);
  const minPriceRef = useRef<HTMLInputElement>(null);

  const supplierCost = parseIdr(item.supplier_cost_idr);
  const maxCostNum = Number(maxCost || 0);
  const resellerCostNum = Number(resellerCost || 0);
  const minPriceNum = minPrice ? Number(minPrice) : null;
  const platformMargin =
    supplierCost !== null && resellerCostNum > 0 ? resellerCostNum - supplierCost : null;
  const nextFloor = Math.max(resellerCostNum, minPriceNum ?? 0);
  const impactedListings = useMemo(() => {
    if (nextFloor <= 0) return [];
    return existingListings.filter((l) => (parseIdr(l.effective_price_idr) ?? 0) < nextFloor);
  }, [existingListings, nextFloor]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length < 3) {
      setError("Nama untuk reseller minimal 3 karakter.");
      nameRef.current?.focus();
      return;
    }
    if (/lhie/i.test(`${name} ${shortDescription} ${description}`)) {
      setError("Nama dan deskripsi untuk reseller tidak boleh menyebut nama supplier.");
      nameRef.current?.focus();
      return;
    }
    if (maxCostNum <= 0) {
      setError("Isi batas modal supplier.");
      maxCostRef.current?.focus();
      return;
    }
    if (supplierCost !== null && maxCostNum < supplierCost) {
      setError(
        "Batas modal supplier di bawah harga supplier saat ini, produk akan tampil kosong.",
      );
      maxCostRef.current?.focus();
      return;
    }
    if (resellerCostNum < maxCostNum) {
      setError("Modal reseller harus sama atau lebih besar dari batas modal supplier.");
      resellerCostRef.current?.focus();
      return;
    }
    if (minPriceNum !== null && minPriceNum < resellerCostNum) {
      setError("Harga jual minimum tidak boleh di bawah modal reseller.");
      minPriceRef.current?.focus();
      return;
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
      notifyAffected: impactedListings.length > 0 && notifyAffected,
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
            <Label htmlFor="reseller-name">Nama untuk reseller (white-label)</Label>
            <Input
              ref={nameRef}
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
                placeholder="https://... atau /api/public/catalog-image/..."
                className="min-h-11"
              />
            </div>
          </div>

          {thumbnailUrl.trim() ? (
            <div className="flex items-center gap-3 rounded-lg border border-border bg-surface p-2.5">
              <img
                src={thumbnailUrl.trim()}
                alt="Pratinjau gambar reseller"
                className="h-14 w-20 shrink-0 rounded-md object-cover"
                loading="lazy"
              />
              <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                Gambar bawaan terpasang untuk katalog reseller ini.
              </p>
            </div>
          ) : null}

          <AiProductImageAction
            mode="reseller"
            name={name}
            categoryName={categories.find((c) => c.id === categoryId)?.name ?? null}
            shortDescription={shortDescription}
            description={description}
            planLabel={item.plan_label}
            hasExistingImage={Boolean(thumbnailUrl.trim())}
            disabled={saving}
            onGenerated={(url) => setThumbnailUrl(url)}
          />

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
                  ref={maxCostRef}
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
                  ref={resellerCostRef}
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
                  ref={minPriceRef}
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
            {impactedListings.length > 0 ? (
              <div
                role="status"
                className="space-y-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-xs text-foreground"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="mt-0.5 size-4 shrink-0 text-warning-foreground dark:text-warning"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold">
                      Dampak ke marketplace: {impactedListings.length} listing toko reseller menjual
                      di bawah {formatRupiah(nextFloor)}
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      Toko terdampak ({impactedListings.slice(0, 3).map((l) => l.store_name).join(", ")}
                      {impactedListings.length > 3 ? `, +${impactedListings.length - 3} lainnya` : ""})
                      akan otomatis terkunci dari checkout pembeli sampai harga jualnya dinaikkan.
                    </p>
                  </div>
                </div>
                <label className="flex min-h-8 cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={notifyAffected}
                    onChange={(e) => setNotifyAffected(e.target.checked)}
                    className="size-4 accent-[var(--color-primary)]"
                  />
                  Kirim notifikasi penyesuaian harga ke pemilik toko terdampak setelah simpan
                </label>
              </div>
            ) : null}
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

function StoreResellerPermissionDialog({
  store,
  nextEnabled,
  saving,
  onClose,
  onSubmit,
}: {
  store: AdminResellerStoreRow;
  nextEnabled: boolean;
  saving: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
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
            {nextEnabled ? "Aktifkan izin reseller" : "Cabut izin reseller"}
          </DialogTitle>
          <DialogDescription>
            Toko <strong className="text-foreground">{store.name}</strong> (/toko/{store.slug}).{" "}
            {nextEnabled
              ? "Toko ini akan dapat menambahkan produk dari katalog reseller dan menjualnya otomatis."
              : "Toko ini tidak dapat menambahkan produk reseller baru dan produk resellernya akan dinonaktifkan dari checkout."}
          </DialogDescription>
        </DialogHeader>

        <form id="store-reseller-perm-form" className="space-y-3" onSubmit={handleSubmit} noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="store-reseller-reason">Alasan perubahan (wajib untuk audit)</Label>
            <Textarea
              ref={reasonRef}
              id="store-reseller-reason"
              name="reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder={
                nextEnabled
                  ? "Contoh: Mitra terverifikasi dengan riwayat transaksi baik."
                  : "Contoh: Permintaan penonaktifan dari pemilik toko."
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
            form="store-reseller-perm-form"
            variant={nextEnabled ? "default" : "destructive"}
            className="min-h-11"
            disabled={saving}
          >
            {saving
              ? "Menyimpan..."
              : nextEnabled
                ? "Aktifkan izin reseller"
                : "Cabut izin reseller"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
