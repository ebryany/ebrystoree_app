import { useEffect, useMemo, useState, type RefObject } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookUser,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Info,
  Loader2,
  Search,
  SlidersHorizontal,
  X,
  Zap,
} from "@/components/icons/lucide-compat";

import {
  detectIndonesianCarrier,
  formatPpobTargetPreview,
  matchesDetectedCarrier,
  type DetectedCarrier,
  type PpobCatalogItem,
  type PpobGroupKey,
  type PpobGroupSpec,
  type PpobResellerContext,
} from "@/lib/terasppob";
import { cn } from "@/lib/utils";
import { OperatorBadge, PpobFeatureIcon } from "./ppob-icons";
import { PpobNominalTile, PpobPackageCard } from "./ppob-product-cards";

export interface PlnVerifiedInfo {
  customerNo: string;
  name: string;
  segmentPower: string;
}

type SortKey = "price_asc" | "price_desc" | "default";

const TILE_GROUPS: PpobGroupKey[] = ["pulsa", "pln"];
const PHONE_GROUPS: PpobGroupKey[] = ["pulsa", "data", "ewallet"];
const PRIMARY_LABEL: Record<PpobGroupKey, string> = {
  pulsa: "Nominal",
  data: "Paket",
  pln: "Nominal",
  ewallet: "Nominal",
  games: "Item",
  lainnya: "Produk",
};
const SIBLING: Partial<Record<PpobGroupKey, { key: PpobGroupKey; label: string }>> = {
  pulsa: { key: "data", label: "Paket data" },
  data: { key: "pulsa", label: "Eksplor pulsa" },
};

const chipBase =
  "inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]";
const chipIdle =
  "border-[var(--ppob-line)] bg-[var(--ppob-panel)] text-[var(--ppob-text)] hover:border-[var(--ppob-line-strong)]";
const chipActive =
  "border-[var(--ppob-select)] bg-[var(--ppob-select)] font-semibold text-[var(--ppob-select-ink)]";

interface PpobProductScreenProps {
  spec: PpobGroupSpec;
  loading: boolean;
  serviceActive: boolean;
  userDisplayName: string | null;
  reseller: PpobResellerContext | null;
  groupItems: PpobCatalogItem[];
  siblingAvailable: boolean;
  selectedSkuCode: string | null;
  detectedCarrier: DetectedCarrier | null;
  targetInput: string;
  normalizedTarget: string;
  inputRef: RefObject<HTMLInputElement | null>;
  inputId: string;
  errorId: string;
  error: string | null;
  touched: boolean;
  recentTargets: string[];
  contactsSupported: boolean;
  plnChecking: boolean;
  plnInfo: PlnVerifiedInfo | null;
  plnError: string | null;
  onBack: () => void;
  onSwitchGroup: (group: PpobGroupKey) => void;
  onChange: (raw: string) => void;
  onBlur: () => void;
  onClear: () => void;
  onPaste: () => void;
  onPickContact: () => void;
  onSelectRecent: (value: string) => void;
  onPlnInquiry: () => void;
  onPickSku: (item: PpobCatalogItem) => void;
}

export function PpobProductScreen({
  spec,
  loading,
  serviceActive,
  userDisplayName,
  reseller,
  groupItems,
  siblingAvailable,
  selectedSkuCode,
  detectedCarrier,
  targetInput,
  normalizedTarget,
  inputRef,
  inputId,
  errorId,
  error,
  touched,
  recentTargets,
  contactsSupported,
  plnChecking,
  plnInfo,
  plnError,
  onBack,
  onSwitchGroup,
  onChange,
  onBlur,
  onClear,
  onPaste,
  onPickContact,
  onSelectRecent,
  onPlnInquiry,
  onPickSku,
}: PpobProductScreenProps) {
  const [brandFilter, setBrandFilter] = useState<string>("AUTO");
  const [sortBy, setSortBy] = useState<SortKey>("price_asc");
  const [under50, setUnder50] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");

  const isPhoneGroup = PHONE_GROUPS.includes(spec.key);
  const isPln = spec.key === "pln";
  const tileMode = TILE_GROUPS.includes(spec.key);
  const sibling = SIBLING[spec.key];
  const showError = touched && Boolean(error);

  useEffect(() => {
    if (!detectedCarrier && brandFilter === "AUTO") return;
    if (detectedCarrier && brandFilter !== "AUTO" && brandFilter !== "ALL") {
      setBrandFilter("AUTO");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detectedCarrier?.canonicalBrand]);

  const availableBrands = useMemo(() => {
    const brands = Array.from(new Set(groupItems.map((it) => it.brand))).sort((a, b) =>
      a.localeCompare(b),
    );
    if (!detectedCarrier) return brands;
    const matched = brands.filter((b) => matchesDetectedCarrier(b, detectedCarrier));
    return [...matched, ...brands.filter((b) => !matched.includes(b))];
  }, [groupItems, detectedCarrier]);

  const hasPriceSplit = useMemo(
    () =>
      groupItems.some((it) => it.selling_price_idr < 50_000) &&
      groupItems.some((it) => it.selling_price_idr >= 50_000),
    [groupItems],
  );

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = groupItems.filter((item) => {
      if (brandFilter === "AUTO") {
        if (detectedCarrier && !matchesDetectedCarrier(item.brand, detectedCarrier)) return false;
      } else if (brandFilter !== "ALL" && item.brand !== brandFilter) {
        return false;
      }
      if (under50 && item.selling_price_idr >= 50_000) return false;
      if (!q) return true;
      return (
        item.display_name.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
    const copy = [...filtered];
    if (sortBy === "price_asc") copy.sort((a, b) => a.selling_price_idr - b.selling_price_idr);
    else if (sortBy === "price_desc") copy.sort((a, b) => b.selling_price_idr - a.selling_price_idr);
    return copy;
  }, [groupItems, brandFilter, detectedCarrier, under50, search, sortBy]);

  const readyItems = visibleItems.filter((it) => it.provider_ready && !it.in_cutoff);
  const downItems = visibleItems.filter((it) => !it.provider_ready || it.in_cutoff);
  const mixedBrands = new Set(visibleItems.map((it) => it.brand)).size > 1;

  const fieldBadgeBrand = isPln
    ? "PLN"
    : isPhoneGroup && detectedCarrier
      ? detectedCarrier.canonicalBrand
      : null;

  const renderItem = (item: PpobCatalogItem) =>
    tileMode ? (
      <PpobNominalTile
        key={item.buyer_sku_code}
        item={item}
        selected={selectedSkuCode === item.buyer_sku_code}
        showBrand={mixedBrands}
        onPick={onPickSku}
      />
    ) : (
      <PpobPackageCard
        key={item.buyer_sku_code}
        item={item}
        selected={selectedSkuCode === item.buyer_sku_code}
        primaryLabel={PRIMARY_LABEL[spec.key]}
        onPick={onPickSku}
      />
    );

  return (
    <div className="ppob-screen-enter mx-auto w-full min-w-0 max-w-3xl px-4 pb-14 pt-3 lg:max-w-none lg:px-0 lg:pt-0">
      {/* Bar atas persis GoPay */}
      <div className="flex items-center justify-between gap-2 pb-3 lg:pb-5">
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali ke menu TerasPPOB"
            className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-[var(--ppob-text)] transition-colors hover:bg-[var(--ppob-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <ArrowLeft className="size-5" aria-hidden="true" />
          </button>
          <h1 className="truncate font-display text-xl font-bold tracking-tight text-[var(--ppob-text)]">
            {isPln ? "PLN" : spec.label}
          </h1>
        </div>
        {sibling && siblingAvailable ? (
          <button
            type="button"
            onClick={() => onSwitchGroup(sibling.key)}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-panel)] py-1 pl-2 pr-3.5 text-[13px] font-semibold text-[var(--ppob-text)] transition-colors hover:border-[var(--ppob-line-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <PpobFeatureIcon kind={sibling.key} className="size-5" />
            {sibling.label}
          </button>
        ) : null}
      </div>

      {!loading && !serviceActive ? (
        <p
          role="status"
          className="mb-3 flex items-start gap-2 rounded-2xl border border-[var(--ppob-deal)]/40 bg-[var(--ppob-panel)] px-3.5 py-2.5 text-xs text-[var(--ppob-deal)]"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          Transaksi TerasPPOB sedang dijeda sementara. Harga tetap bisa dilihat.
        </p>
      ) : null}

      <div className="lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
        <div className="min-w-0 lg:sticky lg:top-[5.5rem] lg:col-span-5">
          {/* Kartu Input Nomor Tujuan (persis GoPay Screenshot 4 & 9) */}
          <section className="ppob-surface-panel overflow-hidden rounded-[22px]">
        <div className="p-3.5 sm:p-4">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                "min-w-0 flex-1 rounded-2xl border bg-[var(--ppob-field)] px-3.5 py-2.5 transition-colors focus-within:border-[var(--ppob-select)]",
                showError ? "border-[var(--ppob-danger)]" : "border-[var(--ppob-line)]",
              )}
            >
              <label htmlFor={inputId} className="block truncate text-xs text-[var(--ppob-muted)]">
                {isPln
                  ? "ID Pelanggan / No Meter"
                  : userDisplayName && targetInput
                    ? userDisplayName
                    : detectedCarrier && isPhoneGroup
                      ? `${spec.targetLabel} · ${detectedCarrier.label}`
                      : spec.targetLabel}
              </label>
              <div className="mt-0.5 flex items-center gap-1.5">
                <input
                  ref={inputRef}
                  id={inputId}
                  name="customer_no"
                  type="text"
                  inputMode={spec.inputMode}
                  autoComplete={spec.autoComplete}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="done"
                  required
                  value={targetInput}
                  aria-invalid={showError ? "true" : "false"}
                  aria-describedby={showError ? errorId : undefined}
                  onChange={(e) => onChange(e.target.value)}
                  onBlur={onBlur}
                  placeholder={isPln ? "Masukkan ID Pelanggan / No..." : spec.targetPlaceholder}
                  className="h-9 w-full min-w-0 bg-transparent font-display text-[17px] font-bold tabular-nums text-[var(--ppob-text)] outline-none placeholder:font-normal placeholder:text-[var(--ppob-muted)]/65 [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_var(--ppob-field)] [&:-webkit-autofill]:[-webkit-text-fill-color:var(--ppob-text)] sm:text-[19px]"
                />
                {targetInput ? (
                  <button
                    type="button"
                    onClick={onClear}
                    aria-label="Hapus nomor tujuan"
                    className="grid size-8 shrink-0 place-items-center rounded-full text-[var(--ppob-muted)] transition-colors hover:bg-[var(--ppob-hover)] hover:text-[var(--ppob-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                ) : null}
                {fieldBadgeBrand ? (
                  <OperatorBadge brand={fieldBadgeBrand} size={34} shape="square" />
                ) : null}
              </div>
            </div>

            {/* Tombol Kontak / Tempel terpisah persis GoPay */}
            {!isPln ? (
              <button
                type="button"
                onClick={contactsSupported && isPhoneGroup ? onPickContact : onPaste}
                className="group flex shrink-0 flex-col items-center gap-1.5 focus-visible:outline-none"
              >
                <span className="grid size-11 place-items-center rounded-2xl bg-[var(--ppob-go)] text-[var(--ppob-go-ink)] shadow-[var(--ppob-shadow-cta)] transition-transform duration-150 group-active:scale-95 group-focus-visible:ring-2 group-focus-visible:ring-[var(--ppob-select)]">
                  {contactsSupported && isPhoneGroup ? (
                    <BookUser className="size-5" aria-hidden="true" />
                  ) : (
                    <ClipboardPaste className="size-5" aria-hidden="true" />
                  )}
                </span>
                <span className="text-[11px] font-medium text-[var(--ppob-muted)]">
                  {contactsSupported && isPhoneGroup ? "Kontak" : "Tempel"}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onPaste}
                className="grid size-11 shrink-0 place-items-center rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] text-[var(--ppob-muted)] transition-colors hover:text-[var(--ppob-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                aria-label="Tempel ID Pelanggan PLN"
              >
                <ClipboardPaste className="size-5" aria-hidden="true" />
              </button>
            )}
          </div>

          {showError ? (
            <p
              id={errorId}
              className="mt-2.5 flex items-center gap-1.5 px-0.5 text-xs font-medium text-[var(--ppob-danger)]"
            >
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
              {error}
            </p>
          ) : isPln && !targetInput ? (
            <p className="mt-2 px-0.5 text-xs font-medium text-[var(--ppob-danger)]/90">
              Masukkan 11-13 digit ID Pelanggan / No Meter
            </p>
          ) : null}

          {/* Baris Radio Token PLN + tombol Cek Nama (persis GoPay Screenshot 9) */}
          {spec.supportsPlnInquiry ? (
            <div className="mt-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-sm font-medium text-[var(--ppob-text)]">
                  <span
                    aria-hidden="true"
                    className="grid size-5 place-items-center rounded-full border-2 border-[var(--ppob-select)]"
                  >
                    <span className="size-2.5 rounded-full bg-[var(--ppob-select)]" />
                  </span>
                  <span>Token Prabayar</span>
                </div>
                <button
                  type="button"
                  onClick={onPlnInquiry}
                  disabled={plnChecking || !serviceActive || normalizedTarget.length < 11}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--ppob-line-strong)] bg-[var(--ppob-field)] px-3.5 text-xs font-semibold text-[var(--ppob-text)] transition-colors hover:bg-[var(--ppob-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {plnChecking ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Zap className="size-3.5 text-[var(--ppob-deal)]" aria-hidden="true" />
                  )}
                  Cek nama PLN
                </button>
              </div>

              {plnInfo ? (
                <div
                  role="status"
                  className="flex items-center gap-3 rounded-2xl border border-[var(--ppob-select)]/40 bg-[var(--ppob-green-tint)] px-3.5 py-2.5"
                >
                  <CheckCircle2 className="size-5 shrink-0 text-[var(--ppob-go-text)]" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[var(--ppob-text)]">{plnInfo.name}</p>
                    <p className="font-mono text-xs text-[var(--ppob-muted)]">
                      {formatPpobTargetPreview("pln", plnInfo.customerNo)}
                      {plnInfo.segmentPower ? ` · ${plnInfo.segmentPower}` : ""}
                    </p>
                  </div>
                </div>
              ) : null}
              {plnError ? (
                <p
                  role="status"
                  className="rounded-xl bg-[var(--ppob-field)] px-3.5 py-2.5 text-xs text-[var(--ppob-deal)]"
                >
                  {plnError}
                </p>
              ) : null}
            </div>
          ) : (
            /* Strip info hijau halus di dalam kartu input (persis GoPay Screenshot 4) */
            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-[var(--ppob-green-tint)] px-3 py-2 text-xs text-[var(--ppob-go-text)]">
              <span className="flex min-w-0 items-center gap-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[var(--ppob-select)] text-[var(--ppob-select-ink)]">
                  <Info className="size-3" aria-hidden="true" />
                </span>
                <span className="truncate font-medium">
                  {reseller?.enabled
                    ? `Harga khusus Reseller ${reseller.tier.toUpperCase()} aktif`
                    : "Biaya admin Rp0 · Deteksi operator otomatis"}
                </span>
              </span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </div>
          )}

          {/* Nomor yang sering dipakai (logo putih bulat persis GoPay Screenshot 4) */}
          {recentTargets.length > 0 ? (
            <div className="mt-3.5">
              <p className="text-[13px] font-bold text-[var(--ppob-text)]">
                Nomor yang sering dipakai
              </p>
              <div className="mt-2 flex w-full min-w-0 gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {recentTargets.map((value) => {
                  const brand = isPln
                    ? "PLN"
                    : isPhoneGroup
                      ? (detectIndonesianCarrier(value)?.canonicalBrand ?? spec.shortLabel)
                      : spec.shortLabel;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => onSelectRecent(value)}
                      className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-card)] py-1 pl-1.5 pr-3.5 font-mono text-[13px] text-[var(--ppob-text)] transition-colors hover:border-[var(--ppob-line-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                    >
                      <OperatorBadge brand={brand} size={28} />
                      {value}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        {/* Strip bawah biru-es menyatu di dasar kartu input (persis GoPay Screenshot 4) */}
        {!isPln ? (
          <div className="flex items-center gap-2 bg-[var(--ppob-info-strip)] px-4 py-2.5 text-xs font-semibold text-[var(--ppob-info-strip-fg)]">
            <PpobFeatureIcon kind={spec.key} className="size-4" />
            <span className="truncate">
              SN &amp; struk resmi terkirim otomatis ke WA
            </span>
          </div>
        ) : null}
      </section>
        </div>

        <div className="min-w-0 lg:col-span-7">
      {/* Filter pills (persis GoPay Screenshot 4 & 5) */}
      <div className="mt-3.5 space-y-2 lg:mt-0">
        <div className="flex w-full min-w-0 gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <label className={cn(chipBase, chipIdle, "relative pr-8")}>
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            <span className="sr-only">Urutkan harga</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="cursor-pointer appearance-none bg-transparent text-[13px] font-medium text-[var(--ppob-text)] outline-none"
            >
              <option value="price_asc">Termurah</option>
              <option value="price_desc">Termahal</option>
              <option value="default">Urutan toko</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 size-3.5" aria-hidden="true" />
          </label>
          {hasPriceSplit ? (
            <button
              type="button"
              aria-pressed={under50}
              onClick={() => setUnder50((v) => !v)}
              className={cn(chipBase, under50 ? chipActive : chipIdle)}
            >
              &lt; Rp50.000
            </button>
          ) : null}
          {groupItems.length > 6 ? (
            <button
              type="button"
              aria-expanded={searchOpen}
              aria-controls="ppob-product-search"
              onClick={() => setSearchOpen((v) => !v)}
              className={cn(chipBase, searchOpen ? chipActive : chipIdle)}
            >
              <Search className="size-3.5" aria-hidden="true" />
              Cari
            </button>
          ) : null}
        </div>

        {searchOpen ? (
          <search id="ppob-product-search" className="relative block">
            <label htmlFor="ppob-product-search-input" className="sr-only">
              Cari produk {spec.label}
            </label>
            <Search
              className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--ppob-muted)]"
              aria-hidden="true"
            />
            <input
              id="ppob-product-search-input"
              type="search"
              value={search}
              autoFocus
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Cari ${spec.shortLabel.toLowerCase()}...`}
              className="h-11 w-full rounded-full border border-[var(--ppob-line-strong)] bg-[var(--ppob-field)] pl-10 pr-4 text-sm text-[var(--ppob-text)] outline-none placeholder:text-[var(--ppob-muted)] focus:border-[var(--ppob-select)]"
            />
          </search>
        ) : null}

        {availableBrands.length > 1 ? (
          <div className="flex w-full min-w-0 gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button
              type="button"
              aria-pressed={brandFilter === "ALL" || (brandFilter === "AUTO" && !detectedCarrier)}
              onClick={() => setBrandFilter("ALL")}
              className={cn(
                chipBase,
                brandFilter === "ALL" || (brandFilter === "AUTO" && !detectedCarrier)
                  ? chipActive
                  : chipIdle,
              )}
            >
              Semua
            </button>
            {availableBrands.map((b) => {
              const active =
                brandFilter === b ||
                (brandFilter === "AUTO" &&
                  Boolean(detectedCarrier && matchesDetectedCarrier(b, detectedCarrier)));
              return (
                <button
                  key={b}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setBrandFilter(b)}
                  className={cn(chipBase, "pl-1.5", active ? chipActive : chipIdle)}
                >
                  <OperatorBadge brand={b} size={24} />
                  {b}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Daftar Produk */}
      <section aria-label={`Pilihan ${spec.label}`} className="mt-3">
        {loading ? (
          <div
            className={cn(
              "grid gap-3 pt-2",
              tileMode ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-1",
            )}
          >
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div
                key={n}
                className="h-[6.5rem] animate-pulse rounded-[18px] border border-[var(--ppob-line)] bg-[var(--ppob-card)]"
              />
            ))}
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="ppob-surface-panel mt-3 rounded-[22px] border-dashed px-5 py-10 text-center">
            <PpobFeatureIcon kind={spec.key} className="mx-auto size-14 opacity-95" />
            <p className="mt-3 font-display text-sm font-bold text-[var(--ppob-text)]">
              {groupItems.length === 0
                ? `Katalog ${spec.label} belum diaktifkan.`
                : "Tidak ada produk yang cocok dengan filter."}
            </p>
            {groupItems.length === 0 ? (
              <>
                <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--ppob-muted)]">
                  Admin belum mengaktifkan produk {spec.label} di katalog supplier saat ini. Pilih
                  layanan lain yang sudah aktif di bawah ini.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  {(
                    [
                      { key: "pulsa", label: "Pulsa" },
                      { key: "data", label: "Paket Data" },
                      { key: "pln", label: "Token PLN" },
                      { key: "ewallet", label: "E-Wallet" },
                    ] as Array<{ key: PpobGroupKey; label: string }>
                  )
                    .filter((item) => item.key !== spec.key)
                    .map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => onSwitchGroup(item.key)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--ppob-line-strong)] bg-[var(--ppob-card)] px-3.5 text-xs font-semibold text-[var(--ppob-text)] transition-colors hover:border-[var(--ppob-select)]/60 hover:bg-[var(--ppob-hover-strong)]"
                      >
                        <PpobFeatureIcon kind={item.key} className="size-4" />
                        {item.label}
                      </button>
                    ))}
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setBrandFilter("ALL");
                  setUnder50(false);
                  setSearch("");
                }}
                className="mt-3 inline-flex min-h-10 items-center rounded-full border border-[var(--ppob-line-strong)] px-4 text-sm font-medium text-[var(--ppob-text)] hover:bg-[var(--ppob-hover)]"
              >
                Tampilkan semua produk
              </button>
            )}
          </div>
        ) : (
          <>
            {readyItems.length > 0 ? (
              tileMode ? (
                /* Panel pembungkus gelap untuk grid 2-kolom Pulsa & PLN (persis GoPay Screenshot 9) */
                <div className="ppob-surface-panel rounded-[22px] p-3 sm:p-4">
                  <div className="grid grid-cols-2 gap-x-2.5 gap-y-2 sm:grid-cols-3 sm:gap-3">
                    {readyItems.map(renderItem)}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">{readyItems.map(renderItem)}</div>
              )
            ) : null}

            {downItems.length > 0 ? (
              <details
                className="group mt-3.5 rounded-[20px] border border-[var(--ppob-line)] bg-[var(--ppob-panel)]"
                open={readyItems.length === 0}
              >
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 text-[13px] font-medium text-[var(--ppob-muted)] hover:text-[var(--ppob-text)] [&::-webkit-details-marker]:hidden">
                  <span>{downItems.length} produk sedang gangguan atau cut-off</span>
                  <ChevronDown
                    className="size-4 shrink-0 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div
                  className={cn(
                    "grid gap-x-2.5 gap-y-2 border-t border-[var(--ppob-line)] p-3",
                    tileMode ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-1",
                  )}
                >
                  {downItems.map(renderItem)}
                </div>
              </details>
            ) : null}
          </>
        )}
      </section>
        </div>
      </div>
    </div>
  );
}
