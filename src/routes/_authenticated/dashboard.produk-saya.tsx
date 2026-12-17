import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  MetaArrowUpRightIcon,
  MetaCalendarIcon,
  MetaCloseIcon,
  MetaDownloadIcon,
  MetaFileArchiveIcon,
  MetaHourglassIcon,
  MetaKeyIcon,
  MetaReceiptIcon,
  MetaSearchIcon,
  MetaShieldSlashIcon,
  MetaSpinnerIcon,
} from "@/components/icons/meta-icons";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import { InlineEmpty } from "@/components/ebry/cards";
import { StockCodeAccess } from "@/components/ebry/stock-code-access";
import { Button } from "@/components/ui/button";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { downloadEntitlement, listMyEntitlements } from "@/lib/orders.functions";
import { cn, optimizedMediaUrl } from "@/lib/utils";

type LibraryFilterKey = "all" | "active" | "file" | "code" | "inactive";

type EnrichedEntitlement = {
  raw: any;
  remaining: number;
  expired: boolean;
  revoked: boolean;
  usedPct: number;
  left: number | null;
  product: any;
  isCode: boolean;
  quotaExhausted: boolean;
  locked: boolean;
};

function daysLeft(iso: string | null): number | null {
  if (!iso) return null;
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

export const Route = createFileRoute("/_authenticated/dashboard/produk-saya")({
  head: () => ({
    meta: [
      { title: "Produk Saya | Ebrystore" },
      {
        name: "description",
        content: "Pustaka produk digital Anda beserta sisa kuota unduhan dan masa berlaku.",
      },
      { property: "og:title", content: "Produk Saya | Ebrystore" },
      { property: "og:description", content: "Unduh produk digital yang sudah Anda beli." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProdukSaya,
});

function ProdukSaya() {
  const queryClient = useQueryClient();
  const fetchItems = useServerFn(listMyEntitlements);
  const download = useServerFn(downloadEntitlement);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<LibraryFilterKey>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const { data, isPending, error } = useQuery({
    queryKey: ["my-entitlements"],
    queryFn: () => fetchItems({}),
  });

  useRealtimeRefresh({
    channel: "my-entitlements",
    tables: ["digital_entitlements", "download_logs"],
    keys: [["my-entitlements"]],
  });

  async function handleDownload(id: string) {
    setBusyId(id);
    try {
      const result = await download({ data: { entitlementId: id } });
      if (!result.ok) return toast.error(result.error);
      toast.success(`Tautan unduhan tersedia. Sisa kuota: ${result.remaining}`);
      window.location.href = result.url;
      await queryClient.invalidateQueries({ queryKey: ["my-entitlements"] });
    } catch {
      toast.error("Unduhan gagal disiapkan. Muat ulang pustaka sebelum mencoba kembali.");
    } finally {
      setBusyId(null);
    }
  }

  const rawItems = data?.items ?? [];

  const enriched = useMemo<EnrichedEntitlement[]>(() => {
    const now = Date.now();
    return (rawItems as any[]).map((e: any) => {
      const remaining = Number(e.download_limit) - Number(e.download_count);
      const expired = e.valid_until ? new Date(e.valid_until).getTime() < now : false;
      const revoked = Boolean(e.revoked_at);
      const limit = Math.max(1, Number(e.download_limit));
      const usedPct = Math.min(100, Math.round((Number(e.download_count) / limit) * 100));
      const left = daysLeft(e.valid_until);
      const product = e.digital_products ?? {};
      const isCode = product.delivery_mode === "code";
      const quotaExhausted = !isCode && remaining <= 0;
      const locked = revoked || expired || quotaExhausted;
      return {
        raw: e,
        remaining,
        expired,
        revoked,
        usedPct,
        left,
        product,
        isCode,
        quotaExhausted,
        locked,
      };
    });
  }, [rawItems]);

  const counts = useMemo(() => {
    let active = 0;
    let file = 0;
    let code = 0;
    let inactive = 0;
    for (const item of enriched) {
      if (item.locked) inactive += 1;
      else active += 1;
      if (item.isCode) code += 1;
      else file += 1;
    }
    return { all: enriched.length, active, file, code, inactive };
  }, [enriched]);

  const filterTabs = useMemo(() => {
    const base: Array<{ key: LibraryFilterKey; label: string; count: number }> = [
      { key: "all", label: "Semua", count: counts.all },
      { key: "active", label: "Aktif", count: counts.active },
      { key: "file", label: "Berkas", count: counts.file },
      { key: "code", label: "Kode & Akun", count: counts.code },
    ];
    if (counts.inactive > 0) {
      base.push({ key: "inactive", label: "Tidak aktif", count: counts.inactive });
    }
    return base;
  }, [counts]);

  const normalizedQuery = searchTerm.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    return enriched.filter((item) => {
      if (filter === "active" && item.locked) return false;
      if (filter === "inactive" && !item.locked) return false;
      if (filter === "file" && item.isCode) return false;
      if (filter === "code" && !item.isCode) return false;
      if (normalizedQuery) {
        const name = String(item.product.name ?? "").toLowerCase();
        if (!name.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [enriched, filter, normalizedQuery]);

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % filterTabs.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + filterTabs.length) % filterTabs.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = filterTabs.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const btn = tabRefs.current[nextIdx];
    btn?.focus();
    btn?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  return (
    <section className="space-y-5">
      {/* Header halaman operasional bersih */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold tracking-[-0.025em] text-foreground sm:text-2xl [text-wrap:balance]">
            Produk saya
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground [text-wrap:pretty]">
            Pustaka berkas digital, akun, dan kode pembelian Anda. Periksa akses sebelum
            mengonfirmasi penerimaan pesanan.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            asChild
            variant="outline"
            size="sm"
            className="min-h-11 rounded-full border-border/80 bg-card px-4 text-xs font-semibold sm:min-h-9"
          >
            <Link to="/dashboard/pesanan" search={{ filter: "all" }}>
              <MetaReceiptIcon className="size-4" aria-hidden="true" />
              <span>Pesanan saya</span>
            </Link>
          </Button>
          <Button
            asChild
            variant="outline"
            size="sm"
            className="hidden min-h-9 rounded-full border-border/80 bg-card px-4 text-xs font-semibold sm:inline-flex"
          >
            <Link to="/produk">
              <span>Katalog</span>
              <MetaArrowUpRightIcon className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </header>

      {/* Ringkasan Pustaka 3-segmen hairline untuk mode Desktop (md+) */}
      {!isPending && !error && !data?.error && enriched.length > 0 ? (
        <div className="hidden overflow-hidden rounded-xl border border-border/80 bg-card md:grid md:grid-cols-3 md:divide-x md:divide-border/70">
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
              Total aset tersimpan
            </p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground">
              {counts.all}
            </p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
              Siap diakses
            </p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#3B6300] dark:text-[#C6F432]">
              {counts.active}
            </p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
              Komposisi pustaka
            </p>
            <p className="mt-1 font-display text-sm font-semibold tabular-nums text-foreground">
              {counts.file} berkas · {counts.code} kode &amp; akun
            </p>
          </div>
        </div>
      ) : null}

      {isPending ? (
        <AdminLoading label="Memuat pustaka..." />
      ) : error ? (
        <AdminError />
      ) : data.error ? (
        <AdminError message={data.error} />
      ) : enriched.length === 0 ? (
        <div className="rounded-xl border border-border/80 bg-card px-6 py-10">
          <InlineEmpty
            icon={MetaFileArchiveIcon}
            text="Belum ada produk digital yang bisa diunduh."
            actionLabel="Ke katalog"
            to="/dashboard/produk"
          />
        </div>
      ) : (
        <div className="space-y-4">
          {/* Unified Control Bar: sejajar 1 baris di Desktop (lg+), stack rapi di Mobile */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:border-b lg:border-border/75">
            <div
              role="tablist"
              aria-label="Filter pustaka produk saya"
              className="flex min-w-0 flex-nowrap items-stretch gap-1 overflow-x-auto border-b border-border/75 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:border-b-0"
            >
              {filterTabs.map((tab, idx) => {
                const selected = filter === tab.key;
                return (
                  <button
                    key={tab.key}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    id={`library-tab-${tab.key}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setFilter(tab.key)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    className={cn(
                      "teras-tab-btn inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      selected ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 ? (
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums",
                          selected
                            ? "bg-foreground/10 text-foreground"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {tab.count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="relative shrink-0 lg:w-72 lg:pb-2">
              <label htmlFor="my-products-search" className="sr-only">
                Cari nama produk di pustaka Anda
              </label>
              <MetaSearchIcon
                className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground lg:top-[calc(50%-4px)]"
                aria-hidden="true"
              />
              <input
                id="my-products-search"
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari produk di pustaka..."
                autoComplete="off"
                className="min-h-11 w-full rounded-full border border-border/80 bg-card pl-10 pr-10 text-base text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm lg:min-h-9 [&::-webkit-search-cancel-button]:appearance-none"
              />
              {searchTerm ? (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  aria-label="Hapus pencarian"
                  className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:top-[calc(50%-4px)]"
                >
                  <MetaCloseIcon className="size-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Panel Daftar Aset */}
          <div role="tabpanel" aria-labelledby={`library-tab-${filter}`}>
            {filteredItems.length === 0 ? (
              <div className="rounded-xl border border-border/80 bg-card px-6 py-12 text-center">
                <p className="text-sm font-semibold text-foreground">
                  Tidak ada produk yang cocok
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Coba ubah filter atau kata kunci pencarian pustaka Anda.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4 min-h-10 rounded-full border-border/80 px-4 text-xs font-semibold"
                  onClick={() => {
                    setFilter("all");
                    setSearchTerm("");
                  }}
                >
                  Tampilkan semua aset
                </Button>
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border/80 bg-card">
                {/* Header Kolom Desktop (lg+) */}
                <div
                  aria-hidden="true"
                  className="hidden border-b border-border/70 bg-surface/60 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(230px,1fr)_minmax(220px,auto)] lg:items-center lg:gap-5"
                >
                  <span>Produk &amp; masa berlaku</span>
                  <span>Akses &amp; kuota</span>
                  <span className="text-right">Tindakan</span>
                </div>

                <ul className="divide-y divide-border/70">
                  {filteredItems.map((item, index) => {
                    const {
                      raw: e,
                      remaining,
                      expired,
                      revoked,
                      usedPct,
                      left,
                      product,
                      isCode,
                      quotaExhausted,
                      locked,
                    } = item;

                    return (
                      <li
                        key={e.id}
                        className={cn(
                          "@container/entitlement px-4 py-4 transition-colors hover:bg-surface/40 sm:px-5 lg:py-4",
                          index >= 4 && "cv-card",
                        )}
                      >
                        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(230px,1fr)_minmax(220px,auto)] lg:items-center lg:gap-5">
                          {/* Kolom 1: Thumbnail + Identitas + Status */}
                          <div className="flex min-w-0 items-start gap-3.5">
                            <span className="grid size-13 shrink-0 place-items-center overflow-hidden rounded-xl border border-border/70 bg-surface text-muted-foreground sm:size-14">
                              {product.thumbnail_url ? (
                                <img
                                  src={optimizedMediaUrl(product.thumbnail_url, 128)}
                                  alt=""
                                  width={56}
                                  height={56}
                                  loading="lazy"
                                  decoding="async"
                                  aria-hidden="true"
                                  className="size-full object-cover"
                                />
                              ) : isCode ? (
                                <MetaKeyIcon className="size-5" aria-hidden="true" />
                              ) : (
                                <MetaFileArchiveIcon className="size-5" aria-hidden="true" />
                              )}
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h2 className="font-display text-[15px] font-semibold leading-snug text-foreground">
                                  {product.name ?? "Produk"}
                                </h2>
                                <span
                                  className={cn(
                                    "inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold",
                                    revoked
                                      ? "bg-destructive/10 text-destructive"
                                      : expired || quotaExhausted
                                        ? "bg-muted text-muted-foreground"
                                        : "bg-[#EDF8C8] text-[#3B6300] dark:bg-[#192211] dark:text-[#C6F432]",
                                  )}
                                >
                                  {revoked ? (
                                    <>
                                      <MetaShieldSlashIcon className="size-3" aria-hidden="true" /> Dicabut
                                    </>
                                  ) : expired ? (
                                    <>
                                      <MetaHourglassIcon className="size-3" aria-hidden="true" /> Kedaluwarsa
                                    </>
                                  ) : quotaExhausted ? (
                                    "Kuota habis"
                                  ) : (
                                    "Aktif"
                                  )}
                                </span>
                              </div>

                              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                <span>{isCode ? "Kode / Akun" : "Berkas unduhan"}</span>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <MetaCalendarIcon className="size-3.5 shrink-0" aria-hidden="true" />
                                  {e.valid_until
                                    ? `Berlaku s/d ${new Date(e.valid_until).toLocaleDateString("id-ID", { dateStyle: "medium" })}`
                                    : "Tanpa batas waktu"}
                                  {left !== null && left > 0 && left <= 30
                                    ? ` · ${left} hari lagi`
                                    : ""}
                                </span>
                              </p>
                            </div>
                          </div>

                          {/* Kolom 2: Kuota unduhan atau Akses Kode/Akun */}
                          <div className="min-w-0">
                            {!isCode ? (
                              <div className="max-w-sm lg:max-w-none">
                                <div className="flex items-baseline justify-between gap-2 text-xs">
                                  <span className="font-medium text-foreground tabular-nums">
                                    Sisa {Math.max(0, remaining)} dari {e.download_limit} unduhan
                                  </span>
                                  <span className="tabular-nums text-muted-foreground">
                                    {usedPct}%
                                  </span>
                                </div>
                                <div
                                  className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted"
                                  role="progressbar"
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  aria-valuenow={usedPct}
                                  aria-label="Kuota unduhan terpakai"
                                >
                                  <div
                                    className={cn(
                                      "h-full rounded-full transition-all duration-500 motion-reduce:transition-none",
                                      remaining <= 0
                                        ? "bg-destructive"
                                        : remaining <= 1
                                          ? "bg-warning"
                                          : "bg-[#0A0A0B] dark:bg-[#C6F432]",
                                    )}
                                    style={{ width: `${usedPct}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <StockCodeAccess entitlementId={e.id} locked={locked} />
                            )}
                          </div>

                          {/* Kolom 3: Tindakan sejajar kanan di Desktop */}
                          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border/50 pt-3 lg:justify-end lg:border-t-0 lg:pt-0">
                            {!isCode ? (
                              <Button
                                size="sm"
                                className="min-h-11 gap-1.5 rounded-full bg-[#C6F432] px-4 font-semibold text-[#08090A] hover:bg-[#B8E622] lg:min-h-9"
                                disabled={busyId === e.id || locked}
                                onClick={() => handleDownload(e.id)}
                              >
                                {busyId === e.id ? (
                                  <>
                                    <MetaSpinnerIcon className="size-4 animate-spin" aria-hidden="true" />
                                    <span>Menyiapkan...</span>
                                  </>
                                ) : (
                                  <>
                                    <MetaDownloadIcon className="size-4" aria-hidden="true" />
                                    <span>Unduh</span>
                                  </>
                                )}
                              </Button>
                            ) : null}
                            <Button
                              asChild
                              variant="outline"
                              size="sm"
                              className="min-h-11 rounded-full border-border/80 px-3.5 text-xs font-semibold lg:min-h-9"
                            >
                              <Link to="/dashboard/pesanan/$id" params={{ id: e.order_id }}>
                                Pesanan
                              </Link>
                            </Button>
                            {product.slug ? (
                              <Button
                                asChild
                                variant="ghost"
                                size="sm"
                                className="min-h-11 shrink-0 rounded-full px-3 text-xs font-semibold lg:min-h-9"
                              >
                                <Link to="/produk/$slug" params={{ slug: product.slug }}>
                                  Detail
                                </Link>
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
