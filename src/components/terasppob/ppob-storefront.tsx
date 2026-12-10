import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Gamepad2,
  Loader2,
  Search,
  ShieldCheck,
  Smartphone,
  Tag,
  Wallet,
  Wifi,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSession } from "@/hooks/use-session";
import { formatRupiah } from "@/lib/format";
import { getMyCredit } from "@/lib/orders.functions";
import {
  detectIndonesianCarrier,
  matchesDetectedCarrier,
  normalizePpobTargetInput,
  PPOB_GROUP_BY_KEY,
  PPOB_GROUPS,
  resolvePpobGroup,
  validatePpobCustomerNo,
  type PpobCatalogItem,
  type PpobGroupKey,
} from "@/lib/terasppob";
import {
  createPpobOrder,
  getPublicPpobCatalog,
  inquirePlnCustomerForPpob,
} from "@/lib/terasppob.functions";
import { cn } from "@/lib/utils";

const GROUP_ICONS: Record<PpobGroupKey, typeof Smartphone> = {
  pulsa: Smartphone,
  data: Wifi,
  pln: Zap,
  ewallet: Wallet,
  games: Gamepad2,
  lainnya: Tag,
};

function generateClientIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `ppob-${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
  }
  return `ppob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

interface PlnVerifiedInfo {
  customerNo: string;
  name: string;
  segmentPower: string;
}

export function PpobStorefront({
  initialGroup = "pulsa",
}: {
  initialGroup?: PpobGroupKey;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useSession();

  const fetchCatalog = useServerFn(getPublicPpobCatalog);
  const fetchCredit = useServerFn(getMyCredit);
  const runPlnInquiry = useServerFn(inquirePlnCustomerForPpob);
  const runCreateOrder = useServerFn(createPpobOrder);

  const catalogQ = useQuery({
    queryKey: ["terasppob-catalog"],
    queryFn: () => fetchCatalog(),
    staleTime: 30_000,
  });

  const creditQ = useQuery({
    queryKey: ["my-credit"],
    queryFn: () => fetchCredit({}),
    enabled: Boolean(user),
    staleTime: 15_000,
  });

  const [activeGroup, setActiveGroup] = useState<PpobGroupKey>(initialGroup);
  const [targetInput, setTargetInput] = useState("");
  const [targetTouched, setTargetTouched] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [brandFilter, setBrandFilter] = useState<string>("AUTO");
  const [skuSearch, setSkuSearch] = useState("");
  const [selectedSkuCode, setSelectedSkuCode] = useState<string | null>(null);

  const [plnChecking, setPlnChecking] = useState(false);
  const [plnInfo, setPlnInfo] = useState<PlnVerifiedInfo | null>(null);
  const [plnError, setPlnError] = useState<string | null>(null);

  const [submittingMode, setSubmittingMode] = useState<"credit" | "gateway" | null>(null);
  const idempotencyKeyRef = useRef<string>(generateClientIdempotencyKey());
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const targetInputRef = useRef<HTMLInputElement | null>(null);

  const targetInputId = useId();
  const targetHintId = useId();
  const targetErrorId = useId();
  const searchInputId = useId();

  const items = catalogQ.data?.items ?? [];
  const serviceActive = catalogQ.data?.serviceActive ?? false;
  const spec = PPOB_GROUP_BY_KEY[activeGroup];

  // Jumlah item per grup kategori
  const groupCounts = useMemo(() => {
    const map: Record<PpobGroupKey, number> = {
      pulsa: 0,
      data: 0,
      pln: 0,
      ewallet: 0,
      games: 0,
      lainnya: 0,
    };
    for (const item of items) {
      map[resolvePpobGroup(item.category, item.brand)] += 1;
    }
    return map;
  }, [items]);

  const groupItems = useMemo(
    () => items.filter((item) => resolvePpobGroup(item.category, item.brand) === activeGroup),
    [items, activeGroup],
  );

  const detectedCarrier = useMemo(
    () => (spec.usesPhoneCarrier ? detectIndonesianCarrier(targetInput) : null),
    [spec.usesPhoneCarrier, targetInput],
  );

  const availableBrands = useMemo(
    () => Array.from(new Set(groupItems.map((it) => it.brand))).sort((a, b) => a.localeCompare(b)),
    [groupItems],
  );

  const visibleItems = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    return groupItems.filter((item) => {
      if (brandFilter === "AUTO") {
        if (detectedCarrier && !matchesDetectedCarrier(item.brand, detectedCarrier)) {
          return false;
        }
      } else if (brandFilter !== "ALL" && item.brand !== brandFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.display_name.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.buyer_sku_code.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [groupItems, brandFilter, detectedCarrier, skuSearch]);

  const selectedSku: PpobCatalogItem | null = useMemo(() => {
    if (!selectedSkuCode) return null;
    return visibleItems.find((item) => item.buyer_sku_code === selectedSkuCode) ?? null;
  }, [visibleItems, selectedSkuCode]);

  // Reset idempotency key bila pilihan SKU atau nomor tujuan berubah
  useEffect(() => {
    idempotencyKeyRef.current = generateClientIdempotencyKey();
  }, [selectedSkuCode, targetInput, activeGroup]);

  // Bersihkan hasil inquiry PLN bila nomor meter berubah
  useEffect(() => {
    if (plnInfo && normalizePpobTargetInput("pln", targetInput) !== plnInfo.customerNo) {
      setPlnInfo(null);
    }
  }, [targetInput, plnInfo]);

  useEffect(() => {
    const el = tabRefs.current[activeGroup];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [activeGroup]);

  const selectGroup = (next: PpobGroupKey) => {
    setActiveGroup(next);
    setBrandFilter("AUTO");
    setSkuSearch("");
    setSelectedSkuCode(null);
    setTargetTouched(false);
    setTargetError(null);
    setPlnInfo(null);
    setPlnError(null);
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    let nextIdx = currentIdx;
    if (e.key === "ArrowRight") nextIdx = (currentIdx + 1) % PPOB_GROUPS.length;
    else if (e.key === "ArrowLeft")
      nextIdx = (currentIdx - 1 + PPOB_GROUPS.length) % PPOB_GROUPS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = PPOB_GROUPS.length - 1;
    else return;

    e.preventDefault();
    const nextKey = PPOB_GROUPS[nextIdx].key;
    selectGroup(nextKey);
    tabRefs.current[nextKey]?.focus();
  };

  const handleTargetChange = (raw: string) => {
    const nextVal =
      activeGroup === "pln"
        ? raw.replace(/[^0-9]/g, "").slice(0, 13)
        : activeGroup === "pulsa" || activeGroup === "data" || activeGroup === "ewallet"
          ? raw.replace(/[^0-9+\s-]/g, "").slice(0, 18)
          : raw.replace(/\s+/g, "").slice(0, 64);

    setTargetInput(nextVal);
    // Hapus error segera saat pengguna memperbaiki input (modern-web-guidance: validate-input-after-interaction)
    if (targetError) {
      const check = validatePpobCustomerNo(activeGroup, nextVal);
      if (check.ok) setTargetError(null);
    }
  };

  const handleTargetBlur = () => {
    if (!targetInput.trim()) return;
    setTargetTouched(true);
    const check = validatePpobCustomerNo(activeGroup, targetInput);
    setTargetError(check.ok ? null : check.error);
  };

  const handlePlnInquiry = async () => {
    const check = validatePpobCustomerNo("pln", targetInput);
    if (!check.ok) {
      setTargetTouched(true);
      setTargetError(check.error);
      targetInputRef.current?.focus();
      return;
    }
    setPlnChecking(true);
    setPlnError(null);
    setPlnInfo(null);
    try {
      const res = await runPlnInquiry({ data: { customerNo: check.normalized } });
      if (!res.ok) {
        setPlnError(res.error);
      } else {
        setPlnInfo({
          customerNo: res.customerNo,
          name: res.name,
          segmentPower: res.segmentPower,
        });
      }
    } catch {
      setPlnError("Gagal memeriksa ID Pelanggan PLN saat ini.");
    } finally {
      setPlnChecking(false);
    }
  };

  const executeCheckout = async (payWithCredit: boolean) => {
    const check = validatePpobCustomerNo(activeGroup, targetInput);
    if (!check.ok) {
      setTargetTouched(true);
      setTargetError(check.error);
      targetInputRef.current?.focus();
      return;
    }
    if (!selectedSku) {
      toast.error("Pilih nominal produk terlebih dahulu.");
      return;
    }
    if (!selectedSku.provider_ready || selectedSku.in_cutoff) {
      toast.error("Produk yang dipilih sedang tidak tersedia atau dalam jam cut-off.");
      return;
    }
    if (!user) {
      void navigate({ to: "/auth", search: { next: "/terasppob" } as never });
      return;
    }

    setSubmittingMode(payWithCredit ? "credit" : "gateway");
    try {
      const res = await runCreateOrder({
        data: {
          buyerSkuCode: selectedSku.buyer_sku_code,
          customerNo: check.normalized,
          categoryHint: selectedSku.category,
          customerLabel:
            plnInfo && plnInfo.customerNo === check.normalized
              ? `${plnInfo.name}${plnInfo.segmentPower ? ` (${plnInfo.segmentPower})` : ""}`
              : undefined,
          idempotencyKey: idempotencyKeyRef.current,
          payWithCredit,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        idempotencyKeyRef.current = generateClientIdempotencyKey();
        return;
      }

      await queryClient.invalidateQueries({ queryKey: ["my-orders"] });
      await queryClient.invalidateQueries({ queryKey: ["my-credit"] });

      if (res.settledWithCredit) {
        toast.success(`Pembayaran lunas pakai saldo. Memproses ${selectedSku.display_name}...`);
      } else {
        toast.success(`Pesanan ${res.orderNumber} dibuat. Selesaikan pembayaran untuk memproses.`);
      }

      void navigate({
        to: "/dashboard/pesanan/$id",
        params: { id: res.orderId },
      });
    } catch {
      toast.error("Gagal membuat pesanan TerasPPOB. Coba lagi.");
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    const canAutoSaldo =
      Boolean(user) &&
      Boolean(selectedSku) &&
      (creditQ.data?.balance ?? 0) >= (selectedSku?.selling_price_idr ?? Infinity);
    void executeCheckout(canAutoSaldo);
  };

  const userBalance = creditQ.data?.balance ?? 0;
  const canPayFullCredit =
    Boolean(user) && Boolean(selectedSku) && userBalance >= (selectedSku?.selling_price_idr ?? Infinity);

  const normalizedTarget = normalizePpobTargetInput(activeGroup, targetInput);
  const describedByIds = [targetHintId, targetTouched && targetError ? targetErrorId : null]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 sm:px-6 lg:pb-14 lg:pt-8">
      {/* Header Editorial TerasPPOB */}
      <header className="border-b border-border/80 pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">
              TerasPPOB · Ebrystore
            </p>
            <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Pulsa, Paket Data, Token PLN &amp; E-Wallet
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              Pengisian otomatis langsung ke nomor tujuan dengan Serial Number / Token resmi di
              Struk Digital dan WhatsApp.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {catalogQ.isPending ? null : serviceActive ? (
              <Badge
                variant="outline"
                className="gap-1.5 border-success/35 bg-success/10 px-3 py-1 text-xs font-medium text-success"
              >
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                Sistem Aktif Otomatis
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="gap-1.5 border-warning/40 bg-warning/15 px-3 py-1 text-xs font-medium text-warning-foreground dark:text-warning"
              >
                <AlertTriangle className="size-3.5" aria-hidden="true" />
                Sedang Pemeliharaan
              </Badge>
            )}
          </div>
        </div>

        {/* Single-row scrollable accessible category tablist (modern-web-guidance: tabs) */}
        <div className="mt-5 -mb-5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div role="tablist" aria-label="Kategori layanan TerasPPOB" className="flex gap-1">
            {PPOB_GROUPS.map((group, idx) => {
              const selected = activeGroup === group.key;
              const Icon = GROUP_ICONS[group.key];
              const count = groupCounts[group.key];

              return (
                <button
                  key={group.key}
                  ref={(el) => {
                    tabRefs.current[group.key] = el;
                  }}
                  id={`ppob-tab-${group.key}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => selectGroup(group.key)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={cn(
                    "inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  <span>{group.shortLabel}</span>
                  {count > 0 ? (
                    <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground">
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {!catalogQ.isPending && !serviceActive ? (
        <div
          role="status"
          className="mt-6 flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/15 p-4 text-sm text-warning-foreground dark:text-warning"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Layanan TerasPPOB sedang dijeda sementara</p>
            <p className="mt-0.5 text-xs">
              Anda tetap dapat meninjau daftar layanan yang tersedia. Transaksi akan dibuka kembali
              begitu koneksi supplier diaktifkan oleh admin.
            </p>
          </div>
        </div>
      ) : null}

      <form
        onSubmit={handleFormSubmit}
        noValidate
        aria-label="Formulir pembelian TerasPPOB"
        className="mt-6 grid gap-6 lg:grid-cols-12 lg:items-start"
      >
        {/* Kolom Kiri (7 col): Input Target + Pilih Nominal */}
        <div
          role="tabpanel"
          aria-labelledby={`ppob-tab-${activeGroup}`}
          className="space-y-6 lg:col-span-7"
        >
          {/* Kartu Langkah 1: Nomor Tujuan */}
          <section className="rounded-2xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor={targetInputId} className="text-sm font-semibold text-foreground">
                1. {spec.targetLabel} <span aria-hidden="true" className="text-destructive">*</span>
              </Label>
              {detectedCarrier ? (
                <Badge
                  variant="outline"
                  className="border-primary/35 bg-primary/10 text-xs font-semibold text-primary"
                >
                  Operator terdeteksi: {detectedCarrier.label}
                </Badge>
              ) : null}
            </div>

            {/* Petunjuk format diletakkan DI ATAS input agar tidak tertutup keyboard mobile / autofill */}
            <p id={targetHintId} className="mt-1 text-xs text-muted-foreground">
              {spec.targetHint}
            </p>

            <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
              <div className="min-w-0 flex-1">
                <Input
                  ref={targetInputRef}
                  id={targetInputId}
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
                  aria-invalid={targetTouched && Boolean(targetError) ? "true" : "false"}
                  aria-describedby={describedByIds}
                  onChange={(e) => handleTargetChange(e.target.value)}
                  onBlur={handleTargetBlur}
                  placeholder={spec.targetPlaceholder}
                  className={cn(
                    "min-h-[48px] font-mono text-base tracking-wide",
                    targetTouched && targetError && "border-destructive bg-destructive/5",
                  )}
                />
              </div>

              {spec.supportsPlnInquiry ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={plnChecking || !serviceActive || normalizedTarget.length < 11}
                  onClick={() => void handlePlnInquiry()}
                  className="min-h-[48px] shrink-0 gap-2 px-4"
                >
                  {plnChecking ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Zap className="size-4" aria-hidden="true" />
                  )}
                  Cek ID Pelanggan
                </Button>
              ) : null}
            </div>

            {targetTouched && targetError ? (
              <p
                id={targetErrorId}
                className="mt-2 flex items-center gap-1.5 text-xs font-medium text-destructive"
              >
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{targetError}</span>
              </p>
            ) : null}

            {plnInfo ? (
              <div
                role="status"
                className="mt-3 flex items-start gap-2.5 rounded-xl border border-success/30 bg-success/5 p-3 text-xs"
              >
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-foreground">{plnInfo.name}</p>
                  <p className="text-muted-foreground">
                    ID Meter {plnInfo.customerNo}
                    {plnInfo.segmentPower ? ` · Daya ${plnInfo.segmentPower}` : ""}
                  </p>
                </div>
              </div>
            ) : null}

            {plnError ? (
              <p
                role="status"
                className="mt-3 rounded-xl border border-warning/40 bg-warning/15 px-3 py-2 text-xs text-warning-foreground dark:text-warning"
              >
                {plnError}
              </p>
            ) : null}
          </section>

          {/* Kartu Langkah 2: Pilih Nominal */}
          <section className="rounded-2xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  2. Pilih Nominal {spec.label}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Harga sudah final tanpa biaya admin tambahan tersembunyi.
                </p>
              </div>
              {groupItems.length > 6 ? (
                <search className="relative w-full sm:w-56">
                  <label htmlFor={searchInputId} className="sr-only">
                    Cari nominal produk
                  </label>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    id={searchInputId}
                    type="search"
                    value={skuSearch}
                    onChange={(e) => setSkuSearch(e.target.value)}
                    placeholder="Cari nominal..."
                    className="min-h-10 pl-9 text-sm"
                  />
                </search>
              ) : null}
            </div>

            {/* Filter Brand */}
            {availableBrands.length > 1 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {detectedCarrier ? (
                  <button
                    type="button"
                    onClick={() => setBrandFilter(brandFilter === "AUTO" ? "ALL" : "AUTO")}
                    className={cn(
                      "min-h-9 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      brandFilter === "AUTO"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-surface text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Sesuai Nomor ({detectedCarrier.label})
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setBrandFilter("ALL")}
                  className={cn(
                    "min-h-9 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    brandFilter === "ALL" || (brandFilter === "AUTO" && !detectedCarrier)
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-surface text-muted-foreground hover:text-foreground",
                  )}
                >
                  Semua Brand
                </button>
                {availableBrands.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBrandFilter(b)}
                    className={cn(
                      "min-h-9 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      brandFilter === b
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-surface text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {b}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Grid Nominal */}
            {catalogQ.isPending ? (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div
                    key={n}
                    className="h-24 animate-pulse rounded-xl border border-border bg-muted/40"
                  />
                ))}
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-border bg-surface/50 px-4 py-8 text-center text-sm text-muted-foreground">
                {groupItems.length === 0
                  ? `Belum ada produk ${spec.label} yang diaktifkan oleh admin.`
                  : "Tidak ada nominal yang cocok dengan nomor atau filter pencarian Anda."}
                {brandFilter === "AUTO" && detectedCarrier ? (
                  <div className="mt-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setBrandFilter("ALL")}
                    >
                      Tampilkan Semua Operator
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div
                role="radiogroup"
                aria-label={`Pilihan nominal ${spec.label}`}
                className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3"
              >
                {visibleItems.map((item) => {
                  const unavailable = !item.provider_ready || item.in_cutoff;
                  const selected = selectedSkuCode === item.buyer_sku_code;
                  return (
                    <button
                      key={item.buyer_sku_code}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={unavailable}
                      onClick={() => setSelectedSkuCode(item.buyer_sku_code)}
                      className={cn(
                        "group relative flex min-h-[96px] flex-col justify-between rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-55",
                        selected
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : "border-border bg-card hover:border-foreground/40",
                      )}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                            {item.brand}
                          </span>
                          {selected ? (
                            <CheckCircle2
                              className="size-4 shrink-0 text-primary"
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>
                        <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                          {item.display_name}
                        </p>
                      </div>

                      <div className="mt-2.5 flex items-end justify-between gap-2">
                        <span className="font-display text-base font-bold tabular-nums text-primary">
                          {formatRupiah(item.selling_price_idr)}
                        </span>
                        {item.in_cutoff ? (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-warning-foreground dark:text-warning">
                            <Clock className="size-3" aria-hidden="true" />
                            Cut-Off
                          </span>
                        ) : !item.provider_ready ? (
                          <span className="text-[10px] font-semibold text-destructive">
                            Gangguan
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Kolom Kanan (5 col): Ringkasan Pembayaran Sticky */}
        <aside className="space-y-4 lg:sticky lg:top-20 lg:col-span-5">
          <div className="rounded-2xl border border-border bg-card p-5">
            <h2 className="font-display text-base font-semibold text-foreground">
              Ringkasan Transaksi
            </h2>

            <dl className="mt-4 space-y-2.5 border-y border-border/70 py-3.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Layanan</dt>
                <dd className="font-medium text-foreground">{spec.label}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Nomor Tujuan</dt>
                <dd className="font-mono font-semibold text-foreground">
                  {normalizedTarget || "-"}
                </dd>
              </div>
              {plnInfo && plnInfo.customerNo === normalizedTarget ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Pelanggan PLN</dt>
                  <dd className="truncate text-right font-medium text-foreground">
                    {plnInfo.name}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">Produk</dt>
                <dd className="text-right font-medium text-foreground">
                  {selectedSku ? selectedSku.display_name : "Belum dipilih"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 pt-1">
                <dt className="font-semibold text-foreground">Total Bayar</dt>
                <dd className="font-display text-xl font-bold tabular-nums text-primary">
                  {selectedSku ? formatRupiah(selectedSku.selling_price_idr) : "Rp0"}
                </dd>
              </div>
            </dl>

            {user ? (
              <div className="mt-3.5 flex items-center justify-between rounded-xl border border-border/80 bg-surface px-3.5 py-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Wallet className="size-3.5" aria-hidden="true" />
                  Saldo Ebrystore Anda
                </span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {formatRupiah(userBalance)}
                </span>
              </div>
            ) : null}

            <div className="mt-4 space-y-2.5">
              {!user ? (
                <Button asChild className="min-h-[48px] w-full">
                  <Link to="/auth" search={{ next: "/terasppob" } as never}>
                    {selectedSku
                      ? `Masuk untuk Membeli ${formatRupiah(selectedSku.selling_price_idr)}`
                      : "Masuk untuk Melanjutkan Pembelian"}
                  </Link>
                </Button>
              ) : canPayFullCredit && selectedSku ? (
                <>
                  <Button
                    type="submit"
                    disabled={!serviceActive || submittingMode !== null}
                    className="min-h-[48px] w-full gap-2"
                  >
                    {submittingMode === "credit" ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Wallet className="size-4" aria-hidden="true" />
                    )}
                    Bayar {formatRupiah(selectedSku.selling_price_idr)} Pakai Saldo
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!serviceActive || submittingMode !== null}
                    onClick={() => void executeCheckout(false)}
                    className="min-h-[46px] w-full"
                  >
                    {submittingMode === "gateway" ? "Membuat Tagihan..." : "Bayar via QRIS / Transfer"}
                  </Button>
                </>
              ) : (
                <Button
                  type="submit"
                  disabled={!serviceActive || submittingMode !== null}
                  className="min-h-[48px] w-full gap-2"
                >
                  {submittingMode !== null ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : null}
                  {selectedSku
                    ? `Lanjut Bayar ${formatRupiah(selectedSku.selling_price_idr)}`
                    : "Pilih Nominal untuk Melanjutkan"}
                </Button>
              )}
            </div>

            <div className="mt-4 flex items-start gap-2 rounded-xl bg-muted/40 p-3 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <p>
                Jika pengisian gagal permanen dari operator, dana otomatis dikembalikan penuh ke
                Saldo Ebrystore Anda.
              </p>
            </div>
          </div>
        </aside>
      </form>

      {/* Bar Sticky Mobile saat nominal sudah dipilih */}
      {selectedSku ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 px-4 py-3 backdrop-blur-md lg:hidden">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-xs text-muted-foreground">{selectedSku.display_name}</p>
              <p className="font-display text-lg font-bold tabular-nums text-primary">
                {formatRupiah(selectedSku.selling_price_idr)}
              </p>
            </div>
            {user ? (
              <Button
                type="button"
                disabled={!serviceActive || submittingMode !== null}
                onClick={() => void executeCheckout(canPayFullCredit)}
                className="min-h-[46px] shrink-0 px-5"
              >
                {submittingMode !== null
                  ? "Memproses..."
                  : canPayFullCredit
                    ? "Bayar Saldo"
                    : "Lanjut Bayar"}
              </Button>
            ) : (
              <Button asChild className="min-h-[46px] shrink-0 px-5">
                <Link to="/auth" search={{ next: "/terasppob" } as never}>
                  Masuk &amp; Beli
                </Link>
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
