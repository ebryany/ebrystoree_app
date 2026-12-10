import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";

import { useSession } from "@/hooks/use-session";
import { getMyCredit } from "@/lib/orders.functions";
import {
  detectIndonesianCarrier,
  matchesDetectedCarrier,
  normalizePpobTargetInput,
  PPOB_GROUP_BY_KEY,
  PPOB_GROUPS,
  readRecentPpobTargets,
  resolvePpobGroup,
  saveRecentPpobTarget,
  validatePpobCustomerNo,
  type PpobCatalogItem,
  type PpobGroupKey,
} from "@/lib/terasppob";
import {
  createPpobOrder,
  getPpobCatalogForBuyer,
  getPublicPpobCatalog,
  inquirePlnCustomerForPpob,
} from "@/lib/terasppob.functions";
import { PpobCheckoutTicket, type PpobPaymentMode } from "./ppob-checkout-ticket";
import { PpobHeroStrip } from "./ppob-hero-strip";
import { PpobNominalGrid } from "./ppob-nominal-grid";
import { PpobTargetCard, type PlnVerifiedInfo } from "./ppob-target-card";

function generateClientIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `ppob-${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
  }
  return `ppob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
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
  const fetchBuyerCatalog = useServerFn(getPpobCatalogForBuyer);
  const fetchCredit = useServerFn(getMyCredit);
  const runPlnInquiry = useServerFn(inquirePlnCustomerForPpob);
  const runCreateOrder = useServerFn(createPpobOrder);

  const catalogQ = useQuery({
    queryKey: ["terasppob-catalog", user?.id ?? "guest"],
    queryFn: () => (user ? fetchBuyerCatalog() : fetchCatalog()),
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
  const [paymentMode, setPaymentMode] = useState<PpobPaymentMode>("credit");

  const [recentTargets, setRecentTargets] = useState<string[]>([]);
  const [plnChecking, setPlnChecking] = useState(false);
  const [plnInfo, setPlnInfo] = useState<PlnVerifiedInfo | null>(null);
  const [plnError, setPlnError] = useState<string | null>(null);

  const [submittingMode, setSubmittingMode] = useState<PpobPaymentMode | null>(null);
  const idempotencyKeyRef = useRef<string>(generateClientIdempotencyKey());
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const targetInputRef = useRef<HTMLInputElement | null>(null);

  const targetInputId = useId();
  const targetHintId = useId();
  const targetErrorId = useId();

  const items = catalogQ.data?.items ?? [];
  const serviceActive = catalogQ.data?.serviceActive ?? false;
  const resellerCtx = catalogQ.data?.reseller ?? null;
  const spec = PPOB_GROUP_BY_KEY[activeGroup];
  const userBalance = creditQ.data?.balance ?? 0;

  useEffect(() => {
    if (!user?.id) {
      setRecentTargets([]);
      return;
    }
    setRecentTargets(readRecentPpobTargets(user.id, activeGroup));
  }, [user?.id, activeGroup]);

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

  useEffect(() => {
    idempotencyKeyRef.current = generateClientIdempotencyKey();
  }, [selectedSkuCode, targetInput, activeGroup]);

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

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        handleTargetChange(text);
        targetInputRef.current?.focus();
      }
    } catch {
      toast.info("Tempel nomor langsung ke kolom input dengan Ctrl+V atau tahan layar.");
      targetInputRef.current?.focus();
    }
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

      setRecentTargets(saveRecentPpobTarget(user.id, activeGroup, check.normalized));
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
    const canPayCredit =
      Boolean(user) &&
      Boolean(selectedSku) &&
      userBalance >= (selectedSku?.selling_price_idr ?? Infinity);
    void executeCheckout(paymentMode === "credit" && canPayCredit);
  };

  const validateTargetForMobile = () => {
    const check = validatePpobCustomerNo(activeGroup, targetInput);
    if (!check.ok) {
      setTargetTouched(true);
      setTargetError(check.error);
      targetInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      targetInputRef.current?.focus();
      return false;
    }
    return true;
  };

  const focusTargetInput = () => {
    targetInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    targetInputRef.current?.focus();
  };

  const normalizedTarget = normalizePpobTargetInput(activeGroup, targetInput);

  return (
    <div
      className={
        selectedSku
          ? "mx-auto w-full min-w-0 max-w-6xl overflow-x-clip px-4 pb-28 pt-3.5 sm:px-6 sm:pt-5 lg:pb-16 lg:pt-7"
          : "mx-auto w-full min-w-0 max-w-6xl overflow-x-clip px-4 pb-10 pt-3.5 sm:px-6 sm:pt-5 lg:pb-16 lg:pt-7"
      }
    >
      <PpobHeroStrip
        loading={catalogQ.isPending}
        serviceActive={serviceActive}
        isLoggedIn={Boolean(user)}
        userBalance={userBalance}
        activeGroup={activeGroup}
        groupCounts={groupCounts}
        tabRefs={tabRefs}
        onSelectGroup={selectGroup}
        onTabKeyDown={handleTabKeyDown}
      />

      {resellerCtx?.enabled ? (
        <div
          role="status"
          className="mt-3.5 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs text-foreground sm:mt-5 sm:px-4"
        >
          <span>
            Harga khusus <strong>Reseller Digiflazz ({resellerCtx.tier.toUpperCase()})</strong> aktif
            pada katalog di bawah ini.
          </span>
          {resellerCtx.daily_limit_idr > 0 ? (
            <span className="font-mono text-muted-foreground tabular-nums">
              Terpakai hari ini: Rp{resellerCtx.today_spend_idr.toLocaleString("id-ID")} / Rp
              {resellerCtx.daily_limit_idr.toLocaleString("id-ID")}
            </span>
          ) : null}
        </div>
      ) : null}

      {!catalogQ.isPending && !serviceActive ? (
        <div
          role="status"
          className="mt-3.5 flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/15 p-3.5 text-sm text-warning-foreground dark:text-warning sm:mt-5 sm:rounded-2xl sm:p-4"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Layanan TerasPPOB sedang dijeda sementara</p>
            <p className="mt-0.5 text-xs">
              Anda tetap dapat meninjau harga katalog saat ini. Pembelian akan aktif kembali begitu
              admin membuka layanan transaksi.
            </p>
          </div>
        </div>
      ) : null}

      <form
        onSubmit={handleFormSubmit}
        noValidate
        aria-label="Formulir pembelian TerasPPOB"
        className="mt-4 grid min-w-0 grid-cols-1 gap-5 sm:mt-6 lg:grid-cols-12 lg:items-start lg:gap-6"
      >
        <div
          role="tabpanel"
          aria-labelledby={`ppob-tab-${activeGroup}`}
          className="w-full min-w-0 space-y-4 sm:space-y-5 lg:col-span-7"
        >
          <PpobTargetCard
            spec={spec}
            inputId={targetInputId}
            hintId={targetHintId}
            errorId={targetErrorId}
            inputRef={targetInputRef}
            value={targetInput}
            normalizedTarget={normalizedTarget}
            touched={targetTouched}
            error={targetError}
            detectedCarrier={detectedCarrier}
            recentTargets={recentTargets}
            serviceActive={serviceActive}
            plnChecking={plnChecking}
            plnInfo={plnInfo}
            plnError={plnError}
            onChange={handleTargetChange}
            onBlur={handleTargetBlur}
            onClear={() => {
              setTargetInput("");
              setTargetError(null);
              setPlnInfo(null);
              setPlnError(null);
              targetInputRef.current?.focus();
            }}
            onPaste={() => void handlePaste()}
            onSelectRecent={(val) => {
              handleTargetChange(val);
              setTargetTouched(false);
              setTargetError(null);
            }}
            onPlnInquiry={() => void handlePlnInquiry()}
          />

          <PpobNominalGrid
            spec={spec}
            loading={catalogQ.isPending}
            groupItems={groupItems}
            visibleItems={visibleItems}
            availableBrands={availableBrands}
            brandFilter={brandFilter}
            detectedCarrier={detectedCarrier}
            search={skuSearch}
            selectedSkuCode={selectedSkuCode}
            onBrandChange={setBrandFilter}
            onSearchChange={setSkuSearch}
            onSelectSku={setSelectedSkuCode}
          />
        </div>

        <PpobCheckoutTicket
          spec={spec}
          normalizedTarget={normalizedTarget}
          detectedCarrier={detectedCarrier}
          plnInfo={plnInfo}
          selectedSku={selectedSku}
          isLoggedIn={Boolean(user)}
          userBalance={userBalance}
          serviceActive={serviceActive}
          paymentMode={paymentMode}
          submittingMode={submittingMode}
          onPaymentModeChange={setPaymentMode}
          onValidateTarget={validateTargetForMobile}
          onFocusTarget={focusTargetInput}
          onExecuteCheckout={(useCredit) => void executeCheckout(useCredit)}
        />
      </form>
    </div>
  );
}
