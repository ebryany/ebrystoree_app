import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Check,
  ImageOff,
  PackagePlus,
  Repeat,
  Search,
  SlidersHorizontal,
  X,
} from "@/components/icons/lucide-compat";

import { MetaInstantIcon } from "@/components/icons/meta-icons";

import {
  SellerAlertBanner,
  SellerField,
  SellerPageHeader,
  SellerSectionCard,
} from "@/components/seller/seller-ui";
import { CardSkeleton, EmptyState } from "@/components/ebry/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatRupiah } from "@/lib/format";
import {
  bulkCreateResellerProducts,
  createResellerProduct,
  getResellerCatalog,
  type ResellerCatalogItem,
} from "@/lib/lhie-reseller.functions";
import {
  checkResellerPrice,
  computeSellerAutoPrice,
  parseIdr,
  suggestResellerPrice,
  type SellerMarkupMode,
  type SellerRoundStep,
} from "@/lib/reseller-pricing";
import { listProductCategories } from "@/lib/seller.functions";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/seller/produk/reseller")({
  head: () => ({
    meta: [
      { title: "Produk Reseller Otomatis | Ebrystore" },
      {
        name: "description",
        content:
          "Tambahkan produk reseller secara otomatis massal atau atur custom produk satuan untuk dijual di toko Anda.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResellerProductPage,
});

type SellerResellerTab = "auto" | "custom";
type AutoListFilter = "addable" | "all";

const SELLER_TABS: { id: SellerResellerTab; label: string }[] = [
  { id: "auto", label: "Tambah Otomatis (Massal)" },
  { id: "custom", label: "Custom Produk Satuan" },
];

const ROUND_OPTIONS: { value: SellerRoundStep; label: string }[] = [
  { value: 100, label: "Rp100" },
  { value: 500, label: "Rp500" },
  { value: 1000, label: "Rp1.000" },
  { value: 1, label: "Tanpa pembulatan" },
];

const MAX_BULK_ITEMS = 25;

const ribuan = (digits: string) =>
  digits ? new Intl.NumberFormat("id-ID").format(Number(digits)) : "";
const onlyDigits = (value: string) => value.replace(/\D/g, "").slice(0, 10);
const onlyDecimal = (value: string) =>
  value
    .replace(",", ".")
    .replace(/[^0-9.]/g, "")
    .replace(/^(\d*\.\d*).*$/, "$1")
    .slice(0, 6);

const PRICE_REASON: Record<string, string> = {
  empty: "Isi harga jual.",
  below_cost: "Harga jual tidak boleh di bawah modal.",
  below_minimum: "Harga jual di bawah harga minimum yang ditetapkan admin.",
  too_high: "Harga jual terlalu besar.",
};

const EMPTY_ITEMS: ResellerCatalogItem[] = [];

function ResellerProductPage() {
  const qc = useQueryClient();
  const fetchCatalog = useServerFn(getResellerCatalog);
  const bulkCreate = useServerFn(bulkCreateResellerProducts);

  const [activeTab, setActiveTab] = useState<SellerResellerTab>("auto");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // State tab Tambah Otomatis (Massal)
  const [autoQuery, setAutoQuery] = useState("");
  const [autoFilter, setAutoFilter] = useState<AutoListFilter>("addable");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [markupMode, setMarkupMode] = useState<SellerMarkupMode>("percent");
  const [markupInput, setMarkupInput] = useState("20");
  const [roundTo, setRoundTo] = useState<SellerRoundStep>(500);
  const [autoPublish, setAutoPublish] = useState(true);
  const [autoError, setAutoError] = useState<string | null>(null);
  const markupRef = useRef<HTMLInputElement>(null);

  // State tab Custom Produk Satuan
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const formRef = useRef<HTMLDivElement>(null);

  const catalogQ = useQuery({
    queryKey: ["reseller-catalog"],
    queryFn: () => fetchCatalog({}),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const catalog = catalogQ.data?.catalog;
  const items = catalog?.items ?? EMPTY_ITEMS;

  const addableItems = useMemo(() => items.filter((item) => !item.my_product_id), [items]);
  const ownedCount = items.length - addableItems.length;

  const autoVisible = useMemo(() => {
    const term = autoQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (autoFilter === "addable" && item.my_product_id) return false;
      if (!term) return true;
      return [item.name, item.short_description, item.category_name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term));
    });
  }, [items, autoFilter, autoQuery]);

  const customVisible = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return items;
    return items.filter((item) =>
      [item.name, item.short_description, item.category_name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term)),
    );
  }, [items, q]);

  const parsedMarkup = useMemo(() => {
    const raw = markupInput.trim();
    if (raw === "") return 0;
    const num = Number(raw);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }, [markupInput]);

  const activeSelectedIds = useMemo(() => {
    const validAddable = new Set(addableItems.map((i) => i.id));
    return selectedIds.filter((id) => validAddable.has(id));
  }, [addableItems, selectedIds]);

  const selectedSet = useMemo(() => new Set(activeSelectedIds), [activeSelectedIds]);

  const selectedSummary = useMemo(() => {
    let totalCost = 0;
    let totalPrice = 0;
    let totalProfit = 0;
    for (const item of addableItems) {
      if (!selectedSet.has(item.id)) continue;
      const cost = parseIdr(item.reseller_cost_idr) ?? 0;
      const min = parseIdr(item.min_selling_price_idr);
      const calc = computeSellerAutoPrice(cost, min, {
        mode: markupMode,
        value: parsedMarkup,
        roundTo,
      });
      totalCost += cost;
      totalPrice += calc.price;
      totalProfit += calc.profit;
    }
    return {
      count: activeSelectedIds.length,
      totalCost,
      totalPrice,
      totalProfit,
    };
  }, [addableItems, selectedSet, activeSelectedIds.length, markupMode, parsedMarkup, roundTo]);

  const bulkMutation = useMutation({
    mutationFn: () =>
      bulkCreate({
        data: {
          catalogIds: activeSelectedIds,
          markupMode,
          markupValue: parsedMarkup,
          roundTo,
          publish: autoPublish,
        },
      }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.created > 0) {
        const extra: string[] = [];
        if (res.skipped > 0) extra.push(`${res.skipped} dilewati`);
        if (res.failed > 0) extra.push(`${res.failed} gagal`);
        toast.success(
          `${res.created} produk berhasil ditambahkan ke toko Anda${extra.length > 0 ? ` (${extra.join(", ")})` : ""}.`,
        );
        setSelectedIds([]);
      } else if (res.failed > 0) {
        toast.error(res.lastError ?? "Produk reseller gagal ditambahkan.");
      } else {
        toast.info("Semua produk terpilih sudah ada di toko Anda.");
        setSelectedIds([]);
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["my-store-products"] }),
        qc.invalidateQueries({ queryKey: ["reseller-catalog"] }),
      ]);
    },
    onError: () => toast.error("Gagal menambahkan produk reseller secara massal."),
  });

  const selected = items.find((item) => item.id === selectedId) ?? null;

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % SELLER_TABS.length;
    else if (event.key === "ArrowLeft")
      next = (index - 1 + SELLER_TABS.length) % SELLER_TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = SELLER_TABS.length - 1;
    if (next >= 0) {
      event.preventDefault();
      setActiveTab(SELLER_TABS[next].id);
      tabRefs.current[next]?.focus();
    }
  }

  function toggleItemSelection(id: string) {
    setAutoError(null);
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= MAX_BULK_ITEMS) {
        toast.info(`Maksimal ${MAX_BULK_ITEMS} produk dalam sekali tambah otomatis.`);
        return prev;
      }
      return [...prev, id];
    });
  }

  function selectAllVisible() {
    setAutoError(null);
    const candidates = autoVisible.filter((item) => !item.my_product_id).map((item) => item.id);
    const picked = candidates.slice(0, MAX_BULK_ITEMS);
    setSelectedIds(picked);
    if (candidates.length > MAX_BULK_ITEMS) {
      toast.info(`Memilih ${MAX_BULK_ITEMS} produk pertama (batas per batch).`);
    }
  }

  function handleMarkupModeChange(nextMode: SellerMarkupMode) {
    setMarkupMode(nextMode);
    setAutoError(null);
    setMarkupInput(nextMode === "percent" ? "20" : "5000");
  }

  function handleBulkSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activeSelectedIds.length === 0) {
      setAutoError("Pilih minimal 1 produk dari katalog di sebelah kiri.");
      return;
    }
    if (markupInput.trim() === "" || !Number.isFinite(Number(markupInput))) {
      setAutoError("Isi nilai markup (boleh 0 bila ingin mengikuti harga minimum).");
      markupRef.current?.focus();
      return;
    }
    if (markupMode === "percent" && parsedMarkup > 500) {
      setAutoError("Markup persen maksimal 500%.");
      markupRef.current?.focus();
      return;
    }
    setAutoError(null);
    bulkMutation.mutate();
  }

  function chooseForCustom(item: ResellerCatalogItem) {
    setActiveTab("custom");
    setSelectedId(item.id);
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    });
  }

  return (
    <div className="min-w-0 space-y-6">
      <SellerPageHeader
        title="Produk Reseller Otomatis"
        description="Tambahkan produk katalog Ebrystore secara massal dengan aturan markup otomatis, atau custom nama, deskripsi, dan harga jual satuan sesuai target toko Anda."
        backTo="/seller/produk"
        backLabel="Kembali ke daftar produk"
      />

      {catalogQ.isPending ? (
        <CardSkeleton rows={2} />
      ) : catalogQ.data?.error ? (
        <SellerAlertBanner tone="danger" title="Katalog reseller tidak dapat dimuat">
          {catalogQ.data.error}
        </SellerAlertBanner>
      ) : !catalog?.enabled ? (
        <EmptyState
          icon={X}
          title="Toko Anda belum diizinkan menjadi reseller"
          description={
            catalog?.store_active === false
              ? "Fitur ini hanya untuk toko aktif yang dipilih admin Ebrystore."
              : "Hubungi admin Ebrystore bila Anda ingin mengikuti program reseller otomatis."
          }
          action={
            <Button asChild variant="outline" className="min-h-11 rounded-lg">
              <Link to="/seller/produk">Kembali ke produk</Link>
            </Button>
          }
        />
      ) : (
        <>
          <nav
            aria-label="Metode tambah produk"
            className="grid grid-cols-1 gap-2 rounded-2xl border border-border/80 bg-surface/60 p-1.5 sm:grid-cols-2"
          >
            <Link
              to="/seller/produk/baru"
              className="group flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors hover:bg-background/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-background text-muted-foreground ring-1 ring-border/70 transition-colors group-hover:text-foreground">
                <PackagePlus className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold leading-tight text-foreground">
                  Tambah Manual
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Unggah berkas atau stok kode sendiri
                </span>
              </span>
            </Link>
            <span
              aria-current="page"
              className="flex min-h-11 items-center gap-3 rounded-xl bg-background px-3.5 py-2.5 text-left shadow-xs ring-1 ring-border/70"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
                <Repeat className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold leading-tight text-foreground">
                  <span>Tambah Produk Otomatis</span>
                  <span className="rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Reseller
                  </span>
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Impor katalog reseller dengan pengiriman otomatis
                </span>
              </span>
            </span>
          </nav>

          <details className="group rounded-xl border border-border/80 bg-surface/50 px-4 py-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-foreground marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
              <span>Cara kerja produk reseller di toko Anda (tanpa deposit &amp; beli langsung)</span>
              <span className="text-xs font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                <span className="group-open:hidden">Lihat panduan</span>
                <span className="hidden group-open:inline">Tutup panduan</span>
              </span>
            </summary>
            <ol className="mt-3 grid gap-3 border-t border-border/70 pt-3 text-sm text-muted-foreground sm:grid-cols-2">
              <li>
                <strong className="font-medium text-foreground">
                  1. Jual otomatis di toko Anda (tanpa deposit):
                </strong>{" "}
                pilih produk secara massal atau custom satuan, pembeli bayar ke Ebrystore, kode
                terkirim otomatis, dan selisih profit masuk ke saldo toko setelah pesanan selesai.
              </li>
              <li>
                <strong className="font-medium text-foreground">
                  2. Beli langsung pakai Saldo Ebrystore (jual manual WA/IG):
                </strong>{" "}
                klik <span className="font-medium text-foreground">Beli langsung</span> untuk
                checkout dengan harga modal reseller dan kirim kodenya ke pembeli Anda.
              </li>
            </ol>
          </details>

          {!catalog.supplier_ready ? (
            <SellerAlertBanner tone="warning" title="Pengiriman otomatis sedang dijeda">
              Produk tetap bisa ditambahkan, tetapi pembeli baru bisa checkout setelah pengiriman
              otomatis aktif kembali.
            </SellerAlertBanner>
          ) : null}

          <div
            role="tablist"
            aria-label="Mode penambahan produk reseller"
            className="flex flex-nowrap overflow-x-auto border-b border-border"
          >
            {SELLER_TABS.map((tab, index) => {
              const selectedTab = activeTab === tab.id;
              const badge =
                tab.id === "auto" ? addableItems.length : items.length;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  id={`seller-reseller-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selectedTab}
                  tabIndex={selectedTab ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => onTabKeyDown(e, index)}
                  className={cn(
                    "inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    selectedTab
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.id === "auto" ? (
                    <MetaInstantIcon active={selectedTab} className="size-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <SlidersHorizontal className="size-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] tabular-nums",
                      selectedTab
                        ? "bg-[var(--precision-lime-soft)] font-semibold text-[var(--precision-lime-text)]"
                        : "bg-surface text-muted-foreground",
                    )}
                  >
                    {badge}
                  </span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: TAMBAH OTOMATIS (MASSAL) */}
          <section
            id="seller-reseller-panel-auto"
            role="tabpanel"
            aria-labelledby="seller-reseller-tab-auto"
            hidden={activeTab !== "auto"}
            className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_360px]"
          >
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    Pilih produk untuk ditambahkan otomatis
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Centang hingga {MAX_BULK_ITEMS} produk sekaligus. Harga jual dan estimasi profit
                    otomatis dihitung dari aturan markup di panel kanan.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-9"
                    onClick={selectAllVisible}
                    disabled={addableItems.length === 0}
                  >
                    Pilih semua ({Math.min(autoVisible.filter((i) => !i.my_product_id).length, MAX_BULK_ITEMS)})
                  </Button>
                  {activeSelectedIds.length > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-9"
                      onClick={() => setSelectedIds([])}
                    >
                      Kosongkan ({activeSelectedIds.length})
                    </Button>
                  ) : null}
                </div>
              </div>

              <search className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div role="group" aria-label="Filter produk katalog" className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { key: "addable", label: "Belum di toko", count: addableItems.length },
                      { key: "all", label: "Semua katalog", count: items.length },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={autoFilter === opt.key}
                      onClick={() => setAutoFilter(opt.key)}
                      className={cn(
                        "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        autoFilter === opt.key
                          ? "border-transparent bg-foreground text-background"
                          : "border-border bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {opt.label}
                      <span className="tabular-nums opacity-75">{opt.count}</span>
                    </button>
                  ))}
                </div>
                <label className="relative block sm:w-64">
                  <span className="sr-only">Cari produk untuk tambah otomatis</span>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    name="auto_q"
                    value={autoQuery}
                    onChange={(e) => setAutoQuery(e.target.value)}
                    placeholder="Cari produk..."
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="min-h-11 rounded-lg pl-9"
                  />
                </label>
              </search>

              {autoVisible.length === 0 ? (
                <EmptyState
                  icon={Search}
                  className="border-0"
                  title={
                    items.length === 0
                      ? "Katalog belum tersedia"
                      : autoFilter === "addable" && ownedCount > 0 && autoQuery.trim() === ""
                        ? "Semua produk katalog sudah ada di toko Anda"
                        : "Produk tidak ditemukan"
                  }
                  description={
                    items.length === 0
                      ? "Admin belum membuka produk untuk reseller. Coba lagi nanti."
                      : autoFilter === "addable" && ownedCount > 0 && autoQuery.trim() === ""
                        ? "Anda dapat mengelola harga atau deskripsinya langsung dari Daftar Produk."
                        : "Coba kata kunci atau filter lain."
                  }
                />
              ) : (
                <ul className="divide-y divide-border/80 border-y border-border/80">
                  {autoVisible.map((item) => {
                    const cost = parseIdr(item.reseller_cost_idr) ?? 0;
                    const minimum = parseIdr(item.min_selling_price_idr);
                    const owned = Boolean(item.my_product_id);
                    const checked = selectedSet.has(item.id);
                    const preview = computeSellerAutoPrice(cost, minimum, {
                      mode: markupMode,
                      value: parsedMarkup,
                      roundTo,
                    });

                    return (
                      <li
                        key={item.id}
                        className={cn(
                          "flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center",
                          checked && "bg-primary/5 px-2.5 -mx-2.5 rounded-lg",
                        )}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          {owned ? (
                            <span
                              className="grid size-5 shrink-0 place-items-center rounded border border-success/40 bg-success/10 text-success"
                              aria-label="Sudah ada di toko"
                            >
                              <Check className="size-3.5" aria-hidden="true" />
                            </span>
                          ) : (
                            <input
                              type="checkbox"
                              aria-label={`Pilih ${item.name}`}
                              checked={checked}
                              onChange={() => toggleItemSelection(item.id)}
                              className="size-5 shrink-0 cursor-pointer accent-[var(--color-primary)]"
                            />
                          )}

                          <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-border/70 bg-surface">
                            {item.thumbnail_url && isRenderableImageUrl(item.thumbnail_url) ? (
                              <img
                                src={optimizedMediaUrl(item.thumbnail_url, 240)}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                className="size-full object-cover"
                              />
                            ) : (
                              <ImageOff
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                            )}
                          </span>

                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-foreground">
                              {item.name}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">
                              Modal{" "}
                              <span className="font-medium tabular-nums text-foreground">
                                {formatRupiah(cost)}
                              </span>
                              {item.category_name ? ` · ${item.category_name}` : ""}
                              {item.available
                                ? item.stock !== null
                                  ? ` · Stok ${item.stock}`
                                  : " · Tersedia"
                                : " · Stok kosong"}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                          {!owned ? (
                            <div className="text-left text-xs sm:text-right">
                              <p className="font-semibold tabular-nums text-foreground">
                                Jual {formatRupiah(preview.price)}
                              </p>
                              <p className="tabular-nums text-success">
                                Profit +{formatRupiah(preview.profit)} ({preview.marginPercent}%)
                                {preview.flooredByMinimum ? " · min." : ""}
                              </p>
                            </div>
                          ) : null}

                          <div className="flex items-center gap-1.5">
                            {item.platform_product_slug && item.available ? (
                              <Button
                                asChild
                                variant="ghost"
                                className="min-h-9 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground"
                              >
                                <Link
                                  to="/checkout/produk/$slug"
                                  params={{ slug: item.platform_product_slug }}
                                >
                                  Beli langsung
                                </Link>
                              </Button>
                            ) : null}

                            {owned ? (
                              <Button asChild variant="ghost" className="min-h-9 rounded-lg text-xs">
                                <Link
                                  to="/seller/produk/$id"
                                  params={{ id: item.my_product_id! }}
                                >
                                  <Check className="mr-1 size-3.5" aria-hidden="true" />
                                  Sudah di toko
                                </Link>
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                className="min-h-9 rounded-lg px-2.5 text-xs"
                                onClick={() => chooseForCustom(item)}
                              >
                                Custom
                              </Button>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="min-w-0 lg:sticky lg:top-24 lg:self-start">
              <form onSubmit={handleBulkSubmit} noValidate aria-labelledby="auto-add-heading">
                <SellerSectionCard
                  title="Aturan Tambah Otomatis"
                  headingId="auto-add-heading"
                  description="Tentukan margin sekali untuk seluruh produk yang Anda centang."
                  footer={
                    <Button
                      type="submit"
                      className="min-h-11 w-full rounded-lg"
                      disabled={bulkMutation.isPending || activeSelectedIds.length === 0}
                    >
                      {bulkMutation.isPending
                        ? "Menambahkan produk..."
                        : activeSelectedIds.length > 0
                          ? `Tambahkan ${activeSelectedIds.length} produk ke toko`
                          : "Pilih produk terlebih dahulu"}
                    </Button>
                  }
                >
                  <div className="space-y-4">
                    <fieldset className="space-y-2">
                      <legend className="text-sm font-medium text-foreground">
                        Skema markup harga jual
                      </legend>
                      <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
                        <input
                          type="radio"
                          name="auto-markup-mode"
                          checked={markupMode === "percent"}
                          onChange={() => handleMarkupModeChange("percent")}
                          className="size-4 accent-[var(--color-primary)]"
                        />
                        Tambah persentase dari modal (%)
                      </label>
                      <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
                        <input
                          type="radio"
                          name="auto-markup-mode"
                          checked={markupMode === "fixed"}
                          onChange={() => handleMarkupModeChange("fixed")}
                          className="size-4 accent-[var(--color-primary)]"
                        />
                        Tambah nominal tetap (Rp)
                      </label>
                    </fieldset>

                    <SellerField
                      id="auto-markup-value"
                      label={markupMode === "percent" ? "Persentase markup (%)" : "Nominal markup (Rp)"}
                      required
                      hint={
                        markupMode === "percent"
                          ? "Contoh: 20 berarti harga jual 20% di atas modal."
                          : "Contoh: 5000 berarti profit Rp5.000 per unit di atas modal."
                      }
                    >
                      <Input
                        ref={markupRef}
                        id="auto-markup-value"
                        name="markup_value"
                        value={
                          markupMode === "fixed" ? ribuan(onlyDigits(markupInput)) : markupInput
                        }
                        onChange={(e) =>
                          setMarkupInput(
                            markupMode === "fixed"
                              ? onlyDigits(e.target.value)
                              : onlyDecimal(e.target.value),
                          )
                        }
                        inputMode={markupMode === "fixed" ? "numeric" : "decimal"}
                        className="min-h-11 tabular-nums"
                      />
                    </SellerField>

                    <fieldset className="space-y-2">
                      <legend className="text-sm font-medium text-foreground">
                        Pembulatan harga jual ke atas
                      </legend>
                      <div className="grid grid-cols-2 gap-2">
                        {ROUND_OPTIONS.map((opt) => (
                          <label
                            key={opt.value}
                            className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border px-2.5 text-xs font-medium text-foreground"
                          >
                            <input
                              type="radio"
                              name="auto-round"
                              checked={roundTo === opt.value}
                              onChange={() => setRoundTo(opt.value)}
                              className="size-4 accent-[var(--color-primary)]"
                            />
                            {opt.label}
                          </label>
                        ))}
                      </div>
                    </fieldset>

                    <fieldset className="space-y-2">
                      <legend className="text-sm font-medium text-foreground">
                        Setelah ditambahkan
                      </legend>
                      <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
                        <input
                          type="radio"
                          name="auto-publish"
                          checked={autoPublish}
                          onChange={() => setAutoPublish(true)}
                          className="size-4 accent-[var(--color-primary)]"
                        />
                        Langsung tayang di toko
                      </label>
                      <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
                        <input
                          type="radio"
                          name="auto-publish"
                          checked={!autoPublish}
                          onChange={() => setAutoPublish(false)}
                          className="size-4 accent-[var(--color-primary)]"
                        />
                        Simpan sebagai draf
                      </label>
                    </fieldset>

                    <dl
                      aria-live="polite"
                      className="divide-y divide-border/70 border-y border-border/70 text-xs"
                    >
                      <div className="flex items-center justify-between py-2">
                        <dt className="text-muted-foreground">Produk dipilih</dt>
                        <dd className="font-semibold tabular-nums text-foreground">
                          {selectedSummary.count} / {MAX_BULK_ITEMS}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <dt className="text-muted-foreground">Total nilai jual (1 unit/produk)</dt>
                        <dd className="font-medium tabular-nums text-foreground">
                          {formatRupiah(selectedSummary.totalPrice)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <dt className="font-medium text-foreground">Est. total profit (1x jual)</dt>
                        <dd className="font-bold tabular-nums text-success">
                          +{formatRupiah(selectedSummary.totalProfit)}
                        </dd>
                      </div>
                    </dl>

                    {autoError ? (
                      <p role="alert" className="text-xs text-destructive">
                        {autoError}
                      </p>
                    ) : null}
                  </div>
                </SellerSectionCard>
              </form>
            </div>
          </section>

          {/* TAB 2: CUSTOM PRODUK SATUAN */}
          <section
            id="seller-reseller-panel-custom"
            role="tabpanel"
            aria-labelledby="seller-reseller-tab-custom"
            hidden={activeTab !== "custom"}
            className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]"
          >
            <div className="min-w-0 space-y-4">
              <search className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-base font-semibold text-foreground">
                  Pilih produk untuk diatur manual{" "}
                  <span className="font-normal tabular-nums text-muted-foreground">
                    ({items.length})
                  </span>
                </h2>
                <label className="relative block sm:w-64">
                  <span className="sr-only">Cari produk katalog</span>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    name="q"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Cari produk..."
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="min-h-11 rounded-lg pl-9"
                  />
                </label>
              </search>

              {customVisible.length === 0 ? (
                <EmptyState
                  icon={Search}
                  className="border-0"
                  title={items.length === 0 ? "Katalog belum tersedia" : "Produk tidak ditemukan"}
                  description={
                    items.length === 0
                      ? "Admin belum membuka produk untuk reseller. Coba lagi nanti."
                      : "Coba kata kunci lain."
                  }
                />
              ) : (
                <ul className="divide-y divide-border/80 border-y border-border/80">
                  {customVisible.map((item) => {
                    const cost = parseIdr(item.reseller_cost_idr) ?? 0;
                    const isSelected = item.id === selectedId;
                    const owned = Boolean(item.my_product_id);
                    return (
                      <li key={item.id} className="flex items-center gap-3 py-3">
                        <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-border/70 bg-surface">
                          {item.thumbnail_url && isRenderableImageUrl(item.thumbnail_url) ? (
                            <img
                              src={optimizedMediaUrl(item.thumbnail_url, 240)}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="size-full object-cover"
                            />
                          ) : (
                            <ImageOff className="size-5 text-muted-foreground" aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {item.name}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            Modal{" "}
                            <span className="font-medium tabular-nums text-foreground">
                              {formatRupiah(cost)}
                            </span>
                            {item.category_name ? ` · ${item.category_name}` : ""}
                            {item.available
                              ? item.stock !== null
                                ? ` · Stok ${item.stock}`
                                : " · Tersedia"
                              : " · Stok kosong"}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                          {item.platform_product_slug && item.available ? (
                            <Button
                              asChild
                              variant="ghost"
                              className="min-h-10 rounded-lg text-xs text-muted-foreground hover:text-foreground"
                            >
                              <Link
                                to="/checkout/produk/$slug"
                                params={{ slug: item.platform_product_slug }}
                              >
                                Beli langsung
                              </Link>
                            </Button>
                          ) : null}
                          {owned ? (
                            <Button asChild variant="ghost" className="min-h-10 rounded-lg">
                              <Link to="/seller/produk/$id" params={{ id: item.my_product_id! }}>
                                <Check className="size-4" aria-hidden="true" />
                                Sudah di toko
                              </Link>
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant={isSelected ? "default" : "outline"}
                              className="min-h-10 rounded-lg"
                              aria-pressed={isSelected}
                              onClick={() => chooseForCustom(item)}
                            >
                              {isSelected ? "Dipilih" : "Pilih"}
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div ref={formRef} className="min-w-0 scroll-mt-24 lg:sticky lg:top-24 lg:self-start">
              {selected ? (
                <ResellerProductForm
                  key={selected.id}
                  item={selected}
                  onCancel={() => setSelectedId(null)}
                />
              ) : (
                <div className="border-y border-border/80 py-8 text-center">
                  <p className="text-sm font-medium text-foreground">Belum ada produk dipilih</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Pilih produk dari katalog untuk custom nama, deskripsi, gambar, dan harga jual
                    satuan di toko Anda.
                  </p>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function ResellerProductForm({
  item,
  onCancel,
}: {
  item: ResellerCatalogItem;
  onCancel: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const create = useServerFn(createResellerProduct);
  const fetchCategories = useServerFn(listProductCategories);

  const cost = parseIdr(item.reseller_cost_idr) ?? 0;
  const minimum = parseIdr(item.min_selling_price_idr);

  const [name, setName] = useState(item.name);
  const [shortDescription, setShortDescription] = useState(item.short_description ?? "");
  const [description, setDescription] = useState(item.description ?? "");
  const [thumbnailUrl, setThumbnailUrl] = useState(item.thumbnail_url ?? "");
  const [categoryId, setCategoryId] = useState(item.category_id ?? "");
  const [price, setPrice] = useState(String(suggestResellerPrice(cost, minimum)));
  const [publish, setPublish] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<{ price?: boolean; name?: boolean; thumb?: boolean }>({});
  const priceRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const thumbRef = useRef<HTMLInputElement>(null);

  const categoriesQ = useQuery({
    queryKey: ["product-categories"],
    queryFn: () => fetchCategories({}),
  });

  const priceNumber = Number(price || 0);
  const check = checkResellerPrice(priceNumber, cost, minimum);
  const thumbOk = thumbnailUrl.trim() === "" || isRenderableImageUrl(thumbnailUrl.trim());
  const priceError =
    (submitted || touched.price) && !check.valid ? PRICE_REASON[check.reason] : undefined;
  const nameError =
    (submitted || touched.name) && name.trim().length < 3
      ? "Nama produk minimal 3 karakter."
      : undefined;
  const thumbError =
    (submitted || touched.thumb) && !thumbOk ? "URL gambar tidak valid." : undefined;

  const mutation = useMutation({
    mutationFn: () =>
      create({
        data: {
          catalogId: item.id,
          name: name.trim(),
          price: priceNumber,
          shortDescription: shortDescription.trim() || undefined,
          description: description.trim() || undefined,
          thumbnailUrl: thumbnailUrl.trim() || undefined,
          categoryId: categoryId || null,
          publish,
        },
      }),
    onSuccess: async (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.status === "published"
          ? "Produk reseller sudah tayang di toko Anda."
          : "Produk reseller disimpan sebagai draf.",
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["my-store-products"] }),
        qc.invalidateQueries({ queryKey: ["reseller-catalog"] }),
      ]);
      navigate({ to: "/seller/produk/$id", params: { id: res.product_id } });
    },
    onError: () => toast.error("Produk reseller gagal dibuat."),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!check.valid) {
      priceRef.current?.focus();
      return;
    }
    if (name.trim().length < 3) {
      nameRef.current?.focus();
      return;
    }
    if (!thumbOk) {
      thumbRef.current?.focus();
      return;
    }
    mutation.mutate();
  }

  return (
    <form onSubmit={submit} noValidate aria-labelledby="reseller-form-heading">
      <SellerSectionCard
        title="Custom produk di toko Anda"
        headingId="reseller-form-heading"
        description={item.name}
        footer={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" className="min-h-11 rounded-lg" disabled={mutation.isPending}>
              {mutation.isPending ? "Menyimpan..." : publish ? "Tambahkan ke toko" : "Simpan draf"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 rounded-lg"
              onClick={onCancel}
            >
              Batal
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <SellerField id="rs-price" label="Harga jual (Rp)" required error={priceError}>
              <Input
                ref={priceRef}
                id="rs-price"
                name="price"
                value={ribuan(price)}
                onChange={(e) => setPrice(onlyDigits(e.target.value))}
                onBlur={() => setTouched((prev) => ({ ...prev, price: true }))}
                inputMode="numeric"
                required
                aria-invalid={priceError ? "true" : "false"}
                aria-describedby={
                  priceError ? "rs-price-summary rs-price-error" : "rs-price-summary"
                }
                className="min-h-11 text-base tabular-nums"
              />
            </SellerField>
            <dl
              id="rs-price-summary"
              aria-live="polite"
              className="mt-3 divide-y divide-border/70 border-y border-border/70 text-sm"
            >
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">Modal produk</dt>
                <dd className="tabular-nums text-foreground">{formatRupiah(cost)}</dd>
              </div>
              {minimum !== null ? (
                <div className="flex items-center justify-between py-2">
                  <dt className="text-muted-foreground">Harga jual minimum</dt>
                  <dd className="tabular-nums text-foreground">{formatRupiah(minimum)}</dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between py-2">
                <dt className="font-medium text-foreground">Estimasi profit per penjualan</dt>
                <dd
                  className={cn(
                    "font-semibold tabular-nums",
                    check.profit < 0 ? "text-destructive" : "text-foreground",
                  )}
                >
                  {formatRupiah(check.profit)}
                  {priceNumber > 0 ? (
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      ({check.marginPercent}%)
                    </span>
                  ) : null}
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">
              Biaya admin checkout (bila ada) ditambahkan ke tagihan pembeli dan tidak mengurangi
              profit Anda.
            </p>
          </div>

          <SellerField
            id="rs-name"
            label="Nama produk"
            required
            counter={`${name.length}/160`}
            error={nameError}
          >
            <Input
              ref={nameRef}
              id="rs-name"
              name="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
              maxLength={160}
              required
              aria-invalid={nameError ? "true" : "false"}
              aria-describedby={nameError ? "rs-name-error" : undefined}
              className="min-h-11"
            />
          </SellerField>

          <SellerField id="rs-category" label="Kategori">
            <select
              id="rs-category"
              name="category_id"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Tanpa kategori</option>
              {(categoriesQ.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </SellerField>

          <SellerField
            id="rs-short"
            label="Deskripsi singkat"
            counter={`${shortDescription.length}/300`}
          >
            <Input
              id="rs-short"
              name="short_description"
              value={shortDescription}
              onChange={(e) => setShortDescription(e.target.value)}
              maxLength={300}
              className="min-h-11"
            />
          </SellerField>

          <SellerField
            id="rs-desc"
            label="Deskripsi lengkap"
            counter={`${description.length}/5000`}
          >
            <Textarea
              id="rs-desc"
              name="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              maxLength={5000}
            />
          </SellerField>

          <SellerField
            id="rs-thumb"
            label="URL gambar"
            hint="Kosongkan untuk memakai gambar bawaan katalog."
            error={thumbError}
          >
            <Input
              ref={thumbRef}
              id="rs-thumb"
              name="thumbnail_url"
              value={thumbnailUrl}
              onChange={(e) => setThumbnailUrl(e.target.value)}
              onBlur={() => setTouched((prev) => ({ ...prev, thumb: true }))}
              maxLength={500}
              placeholder="https://..."
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={thumbError ? "true" : "false"}
              aria-describedby={thumbError ? "rs-thumb-hint rs-thumb-error" : "rs-thumb-hint"}
              className="min-h-11"
            />
          </SellerField>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground">Setelah disimpan</legend>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="radio"
                name="rs-publish"
                checked={publish}
                onChange={() => setPublish(true)}
                className="size-4 accent-[var(--color-primary)]"
              />
              Langsung tayang di toko
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="radio"
                name="rs-publish"
                checked={!publish}
                onChange={() => setPublish(false)}
                className="size-4 accent-[var(--color-primary)]"
              />
              Simpan sebagai draf
            </label>
          </fieldset>
        </div>
      </SellerSectionCard>
    </form>
  );
}
