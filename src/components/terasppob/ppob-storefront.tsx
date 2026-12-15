import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { useSession } from "@/hooks/use-session";
import { getMyCredit } from "@/lib/orders.functions";
import {
  detectIndonesianCarrier,
  normalizePpobTargetInput,
  PPOB_GROUP_BY_KEY,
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
  listMyPpobHistory,
} from "@/lib/terasppob.functions";
import { PpobAllFeatures } from "./ppob-all-features";
import { PpobBottomNav } from "./ppob-bottom-nav";
import { PpobConfirmSheet, type PpobPaymentMode } from "./ppob-confirm-sheet";
import { PpobDesktopBar, type PpobDesktopNavKey } from "./ppob-desktop-bar";
import { PpobHelpSheet } from "./ppob-help-sheet";
import { PpobHistoryView } from "./ppob-history-view";
import { PpobHub, type PpobRecentShortcut } from "./ppob-hub";
import { PpobLoadingOverlay } from "./ppob-loading";
import { PpobSpringStage } from "./ppob-motion";
import { PpobOrderView } from "./ppob-order-view";
import { computePpobPricing } from "./ppob-product-cards";
import { PpobProductScreen, type PlnVerifiedInfo } from "./ppob-product-screen";
import { PpobTopupSheet } from "./ppob-topup-sheet";

const PHONE_GROUPS: PpobGroupKey[] = ["pulsa", "data", "ewallet"];
const EMPTY_COUNTS: Record<PpobGroupKey, number> = {
  pulsa: 0,
  data: 0,
  pln: 0,
  ewallet: 0,
  games: 0,
  lainnya: 0,
};

type ContactsNavigator = Navigator & {
  contacts?: {
    select: (props: string[], opts?: { multiple?: boolean }) => Promise<Array<{ tel?: string[] }>>;
  };
};

function generateClientIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `ppob-${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
  }
  return `ppob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function PpobStorefront({
  activeGroup,
  activeView = "hub",
  activeOrderId = null,
}: {
  activeGroup: PpobGroupKey | null;
  activeView?: "hub" | "all" | "history";
  activeOrderId?: string | null;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useSession();

  const fetchCatalog = useServerFn(getPublicPpobCatalog);
  const fetchBuyerCatalog = useServerFn(getPpobCatalogForBuyer);
  const fetchCredit = useServerFn(getMyCredit);
  const fetchHistory = useServerFn(listMyPpobHistory);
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

  const hubHistoryQ = useQuery({
    queryKey: ["terasppob-history-preview", user?.id ?? "guest"],
    queryFn: () => fetchHistory({ data: { limit: 4 } }),
    enabled: Boolean(user) && !activeGroup && !activeOrderId && activeView === "hub",
    staleTime: 20_000,
  });

  const [targetInput, setTargetInput] = useState("");
  const [targetTouched, setTargetTouched] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [selectedSkuCode, setSelectedSkuCode] = useState<string | null>(null);
  const [paymentMode, setPaymentMode] = useState<PpobPaymentMode>("credit");
  const [recentTargets, setRecentTargets] = useState<string[]>([]);
  const [recentShortcuts, setRecentShortcuts] = useState<PpobRecentShortcut[]>([]);
  const [plnChecking, setPlnChecking] = useState(false);
  const [plnInfo, setPlnInfo] = useState<PlnVerifiedInfo | null>(null);
  const [plnError, setPlnError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [navLoading, setNavLoading] = useState(false);
  const [pickLoading, setPickLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [topupOpen, setTopupOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [contactsSupported, setContactsSupported] = useState(false);

  const idempotencyKeyRef = useRef<string>(generateClientIdempotencyKey());
  const targetInputRef = useRef<HTMLInputElement | null>(null);
  const prevGroupRef = useRef<PpobGroupKey | null>(activeGroup);
  const pendingPrefillRef = useRef<string | null>(null);
  const navTimerRef = useRef<number | null>(null);

  const targetInputId = useId();
  const targetErrorId = useId();

  const items = catalogQ.data?.items ?? [];
  const serviceActive = catalogQ.data?.serviceActive ?? false;
  const resellerCtx = catalogQ.data?.reseller ?? null;
  const storefrontConfig = (catalogQ.data as any)?.storefrontConfig as
    | { hiddenGroups?: PpobGroupKey[]; announcement?: string }
    | undefined;
  const hiddenGroups = storefrontConfig?.hiddenGroups ?? [];
  const announcement = storefrontConfig?.announcement?.trim() ?? "";
  const spec = activeGroup ? PPOB_GROUP_BY_KEY[activeGroup] : null;
  const userBalance = creditQ.data?.balance ?? 0;
  const userDisplayName =
    (typeof user?.user_metadata?.full_name === "string" && user.user_metadata.full_name.trim()) ||
    (typeof user?.user_metadata?.name === "string" && user.user_metadata.name.trim()) ||
    null;

  useEffect(() => {
    setContactsSupported(
      typeof navigator !== "undefined" && "contacts" in navigator && "ContactsManager" in window,
    );
    return () => {
      if (navTimerRef.current) window.clearTimeout(navTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const prev = prevGroupRef.current;
    prevGroupRef.current = activeGroup;
    setSelectedSkuCode(null);
    setConfirmOpen(false);
    setTargetTouched(false);
    setTargetError(null);
    setPlnInfo(null);
    setPlnError(null);

    const keepPhone =
      prev !== null &&
      activeGroup !== null &&
      PHONE_GROUPS.includes(prev) &&
      PHONE_GROUPS.includes(activeGroup);
    if (pendingPrefillRef.current !== null) {
      setTargetInput(pendingPrefillRef.current);
      pendingPrefillRef.current = null;
    } else if (!keepPhone && prev !== activeGroup) {
      setTargetInput("");
    }

    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  }, [activeGroup, activeView]);

  useEffect(() => {
    if (!user?.id || !activeGroup) {
      setRecentTargets([]);
      return;
    }
    setRecentTargets(readRecentPpobTargets(user.id, activeGroup));
  }, [user?.id, activeGroup]);

  useEffect(() => {
    if (!user?.id || activeGroup) return;
    const seen = new Set<string>();
    const next: PpobRecentShortcut[] = [];
    for (const group of ["pulsa", "data", "pln", "ewallet"] as PpobGroupKey[]) {
      for (const value of readRecentPpobTargets(user.id, group)) {
        const key = `${group}:${value}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const brand =
          group === "pln"
            ? "PLN"
            : (detectIndonesianCarrier(value)?.canonicalBrand ?? PPOB_GROUP_BY_KEY[group].shortLabel);
        next.push({ group, value, brand });
        if (next.length >= 8) break;
      }
    }
    setRecentShortcuts(next);
  }, [user?.id, activeGroup]);

  useEffect(() => {
    idempotencyKeyRef.current = generateClientIdempotencyKey();
  }, [selectedSkuCode, targetInput, activeGroup]);

  useEffect(() => {
    if (plnInfo && normalizePpobTargetInput("pln", targetInput) !== plnInfo.customerNo) {
      setPlnInfo(null);
    }
  }, [targetInput, plnInfo]);

  const { groupCounts, groupDeals, featuredDeals } = useMemo(() => {
    const counts: Record<PpobGroupKey, number> = { ...EMPTY_COUNTS };
    const deals: Record<PpobGroupKey, boolean> = {
      pulsa: false,
      data: false,
      pln: false,
      ewallet: false,
      games: false,
      lainnya: false,
    };
    const dealList: Array<{ item: PpobCatalogItem; savings: number }> = [];
    for (const item of items) {
      const group = resolvePpobGroup(item.category, item.brand);
      counts[group] += 1;
      if (item.provider_ready && !item.in_cutoff) {
        const p = computePpobPricing(item);
        if (p.isDeal) {
          deals[group] = true;
          dealList.push({ item, savings: p.savings });
        }
      }
    }
    dealList.sort((a, b) => b.savings - a.savings);
    return {
      groupCounts: counts,
      groupDeals: deals,
      featuredDeals: dealList.slice(0, 6).map((d) => d.item),
    };
  }, [items]);

  const groupItems = useMemo(
    () =>
      activeGroup
        ? items.filter((item) => resolvePpobGroup(item.category, item.brand) === activeGroup)
        : [],
    [items, activeGroup],
  );

  const detectedCarrier = useMemo(
    () => (spec?.usesPhoneCarrier ? detectIndonesianCarrier(targetInput) : null),
    [spec?.usesPhoneCarrier, targetInput],
  );

  const selectedSku: PpobCatalogItem | null = useMemo(
    () => groupItems.find((item) => item.buyer_sku_code === selectedSkuCode) ?? null,
    [groupItems, selectedSkuCode],
  );

  const normalizedTarget = activeGroup ? normalizePpobTargetInput(activeGroup, targetInput) : "";

  const openGroup = (group: PpobGroupKey, prefill?: string) => {
    if (navLoading) return;
    if (prefill) pendingPrefillRef.current = prefill;
    setNavLoading(true);
    navTimerRef.current = window.setTimeout(
      () => {
        void navigate({ to: "/terasppob", search: { kategori: group } as never });
        setNavLoading(false);
      },
      prefersReducedMotion() ? 100 : 280,
    );
  };

  const openAllFeatures = () => {
    void navigate({ to: "/terasppob", search: { layar: "semua" } as never });
  };

  const openHistory = () => {
    void navigate({ to: "/terasppob", search: { layar: "riwayat" } as never });
  };

  const openOrder = (orderId: string) => {
    void navigate({ to: "/terasppob", search: { pesanan: orderId } as never });
  };

  const goBackToHub = () => {
    void navigate({ to: "/terasppob", search: {} as never });
  };

  const openTopup = () => {
    if (!user) {
      void navigate({ to: "/auth", search: { next: "/terasppob" } as never });
      return;
    }
    setTopupOpen(true);
  };

  const handleTargetChange = (raw: string) => {
    if (!activeGroup) return;
    const nextVal =
      activeGroup === "pln"
        ? raw.replace(/[^0-9]/g, "").slice(0, 13)
        : PHONE_GROUPS.includes(activeGroup)
          ? raw.replace(/[^0-9+\s-]/g, "").slice(0, 18)
          : raw.replace(/\s+/g, "").slice(0, 64);
    setTargetInput(nextVal);
    if (targetError && validatePpobCustomerNo(activeGroup, nextVal).ok) setTargetError(null);
  };

  const handleTargetBlur = () => {
    if (!activeGroup || !targetInput.trim()) return;
    setTargetTouched(true);
    const check = validatePpobCustomerNo(activeGroup, targetInput);
    setTargetError(check.ok ? null : check.error);
  };

  const focusTarget = () => {
    const el = targetInputRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
    el.focus({ preventScroll: true });
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        handleTargetChange(text);
        setTargetTouched(false);
        setTargetError(null);
      }
    } catch {
      toast.info("Tempel nomor langsung ke kolom dengan tahan layar atau Ctrl+V.");
    }
    targetInputRef.current?.focus();
  };

  const handlePickContact = async () => {
    try {
      const res = await (navigator as ContactsNavigator).contacts?.select(["tel"], {
        multiple: false,
      });
      const tel = res?.[0]?.tel?.[0];
      if (tel) {
        handleTargetChange(tel);
        setTargetTouched(false);
        setTargetError(null);
      }
    } catch {
      toast.info("Pilih kontak dibatalkan.");
    }
  };

  const handlePlnInquiry = async () => {
    const check = validatePpobCustomerNo("pln", targetInput);
    if (!check.ok) {
      setTargetTouched(true);
      setTargetError(check.error);
      focusTarget();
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

  const handlePickSku = async (item: PpobCatalogItem) => {
    if (!activeGroup || pickLoading) return;
    if (!item.provider_ready || item.in_cutoff) return;
    setSelectedSkuCode(item.buyer_sku_code);

    const check = validatePpobCustomerNo(activeGroup, targetInput);
    if (!check.ok) {
      setTargetTouched(true);
      setTargetError(check.error);
      focusTarget();
      return;
    }

    setPickLoading(true);
    try {
      await Promise.all([
        user ? creditQ.refetch() : Promise.resolve(),
        wait(prefersReducedMotion() ? 140 : 380),
      ]);
    } finally {
      setPickLoading(false);
    }
    setConfirmOpen(true);
  };

  const executeCheckout = async (payWithCredit: boolean) => {
    if (!activeGroup || !selectedSku) return;
    const check = validatePpobCustomerNo(activeGroup, targetInput);
    if (!check.ok) {
      setConfirmOpen(false);
      setTargetTouched(true);
      setTargetError(check.error);
      focusTarget();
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

    setSubmitting(true);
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
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["my-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["my-credit"] }),
        queryClient.invalidateQueries({ queryKey: ["terasppob-history"] }),
        queryClient.invalidateQueries({ queryKey: ["terasppob-history-preview"] }),
      ]);

      if (res.settledWithCredit) {
        toast.success(`Lunas pakai saldo. Memproses ${selectedSku.display_name}...`);
      } else {
        toast.success(
          `Pesanan ${res.orderNumber} dibuat. Selesaikan pembayaran QRIS untuk memproses.`,
        );
      }
      setConfirmOpen(false);
      openOrder(res.orderId);
    } catch {
      toast.error("Gagal membuat pesanan TerasPPOB. Coba lagi.");
    } finally {
      setSubmitting(false);
    }
  };

  const desktopActive: PpobDesktopNavKey = activeOrderId
    ? "order"
    : spec
      ? "product"
      : activeView === "all"
        ? "all"
        : activeView === "history"
          ? "history"
          : "hub";

  return (
    <div className="min-h-[calc(100dvh-3.5rem)] w-full min-w-0 overflow-x-clip lg:mx-auto lg:min-h-[calc(100dvh-4rem)] lg:max-w-[1220px] lg:px-6 lg:pb-10 lg:pt-5">
      <PpobDesktopBar
        active={desktopActive}
        isLoggedIn={Boolean(user)}
        userBalance={userBalance}
        balanceLoading={Boolean(user) && creditQ.isPending}
        onGoHub={goBackToHub}
        onGoAll={openAllFeatures}
        onGoHistory={openHistory}
        onOpenTopup={openTopup}
      />

      {activeOrderId ? (
          <>
            <PpobSpringStage stageKey={`order:${activeOrderId}`} direction="forward">
              <PpobOrderView
                orderId={activeOrderId}
                isLoggedIn={Boolean(user)}
                onBackHub={goBackToHub}
                onGoHistory={openHistory}
                onRepeatOrder={(group, target) => openGroup(group, target)}
              />
            </PpobSpringStage>
            <PpobBottomNav
              active="history"
              isLoggedIn={Boolean(user)}
              onGoHub={goBackToHub}
              onGoAll={openAllFeatures}
              onGoHistory={openHistory}
              onOpenTopup={openTopup}
            />
          </>
        ) : spec ? (
          <>
            <PpobSpringStage stageKey={`product:${spec.key}`} direction="forward">
              <PpobProductScreen
                key={spec.key}
                spec={spec}
                loading={catalogQ.isPending}
                serviceActive={serviceActive}
                userDisplayName={userDisplayName}
                reseller={resellerCtx}
                groupItems={groupItems}
                siblingAvailable={
                  spec.key === "pulsa"
                    ? groupCounts.data > 0
                    : spec.key === "data"
                      ? groupCounts.pulsa > 0
                      : false
                }
                selectedSkuCode={selectedSkuCode}
                detectedCarrier={detectedCarrier}
                targetInput={targetInput}
                normalizedTarget={normalizedTarget}
                inputRef={targetInputRef}
                inputId={targetInputId}
                errorId={targetErrorId}
                error={targetError}
                touched={targetTouched}
                recentTargets={recentTargets}
                contactsSupported={contactsSupported}
                plnChecking={plnChecking}
                plnInfo={plnInfo}
                plnError={plnError}
                onBack={goBackToHub}
                onSwitchGroup={(group) => openGroup(group)}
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
                onPickContact={() => void handlePickContact()}
                onSelectRecent={(value) => {
                  handleTargetChange(value);
                  setTargetTouched(false);
                  setTargetError(null);
                }}
                onPlnInquiry={() => void handlePlnInquiry()}
                onPickSku={(item) => void handlePickSku(item)}
              />
            </PpobSpringStage>
            <PpobConfirmSheet
              open={confirmOpen}
              spec={spec}
              sku={selectedSku}
              normalizedTarget={normalizedTarget}
              detectedCarrier={detectedCarrier}
              plnInfo={plnInfo}
              isLoggedIn={Boolean(user)}
              userBalance={userBalance}
              serviceActive={serviceActive}
              paymentMode={paymentMode}
              submitting={submitting}
              onPaymentModeChange={setPaymentMode}
              onClose={() => setConfirmOpen(false)}
              onOpenTopup={openTopup}
              onPay={(payWithCredit) => void executeCheckout(payWithCredit)}
            />
          </>
        ) : activeView === "history" ? (
          <>
            <PpobSpringStage stageKey="history" direction="forward">
              <PpobHistoryView
                isLoggedIn={Boolean(user)}
                onBack={goBackToHub}
                onOpenOrder={openOrder}
                onRepeatOrder={(group, target) => openGroup(group, target)}
                onOpenTopup={openTopup}
              />
            </PpobSpringStage>
            <PpobBottomNav
              active="history"
              isLoggedIn={Boolean(user)}
              onGoHub={goBackToHub}
              onGoAll={openAllFeatures}
              onGoHistory={openHistory}
              onOpenTopup={openTopup}
            />
          </>
        ) : activeView === "all" ? (
          <>
            <PpobSpringStage stageKey="all" direction="forward">
              <PpobAllFeatures
                loading={catalogQ.isPending}
                groupCounts={groupCounts}
                groupDeals={groupDeals}
                hiddenGroups={hiddenGroups}
                onBack={goBackToHub}
                onOpenGroup={(group) => openGroup(group)}
                onOpenTopup={openTopup}
                onOpenHistory={openHistory}
              />
            </PpobSpringStage>
            <PpobBottomNav
              active="all"
              isLoggedIn={Boolean(user)}
              onGoHub={goBackToHub}
              onGoAll={openAllFeatures}
              onGoHistory={openHistory}
              onOpenTopup={openTopup}
            />
          </>
        ) : (
          <>
            <PpobSpringStage stageKey="hub" direction="back">
              <PpobHub
                loading={catalogQ.isPending}
                serviceActive={serviceActive}
                isLoggedIn={Boolean(user)}
                userBalance={userBalance}
                balanceLoading={Boolean(user) && creditQ.isPending}
                groupCounts={groupCounts}
                groupDeals={groupDeals}
                hiddenGroups={hiddenGroups}
                announcement={announcement}
                reseller={resellerCtx}
                recentShortcuts={recentShortcuts}
                recentOrders={hubHistoryQ.data?.orders ?? []}
                featuredDeals={featuredDeals}
                onOpenGroup={openGroup}
                onOpenAllFeatures={openAllFeatures}
                onOpenHistory={openHistory}
                onOpenOrder={openOrder}
                onOpenTopup={openTopup}
                onOpenHelp={() => setHelpOpen(true)}
              />
            </PpobSpringStage>
            <PpobBottomNav
              active="hub"
              isLoggedIn={Boolean(user)}
              onGoHub={goBackToHub}
              onGoAll={openAllFeatures}
              onGoHistory={openHistory}
              onOpenTopup={openTopup}
            />
          </>
        )}

        {user ? (
          <PpobTopupSheet
            open={topupOpen}
            onOpenChange={setTopupOpen}
            balance={userBalance}
            onPaid={async () => {
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["my-credit"] }),
                queryClient.invalidateQueries({ queryKey: ["terasppob-history"] }),
              ]);
            }}
          />
        ) : null}

        <PpobHelpSheet open={helpOpen} onClose={() => setHelpOpen(false)} />

        <PpobLoadingOverlay
          show={navLoading || pickLoading}
          label={pickLoading ? "Menyiapkan konfirmasi pembayaran" : "Membuka layanan"}
        />
    </div>
  );
}
