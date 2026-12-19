import { useEffect, useRef } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  LayoutDashboard,
  MessageSquareText,
  Package,
  ReceiptText,
  SlidersHorizontal,
  Wallet,
} from "@/components/icons/lucide-compat";

import {
  AdminError,
  AdminLoading,
  ForbiddenState,
  useCan,
} from "@/components/admin/admin-ui";
import { DetailCard } from "@/components/admin/tx-ui";
import {
  SellerCatalogTab,
  SellerOrdersTab,
} from "@/components/admin/seller-detail/catalog-and-orders";
import {
  SellerFinanceTab,
  SellerReviewsTab,
} from "@/components/admin/seller-detail/finance-and-reviews";
import {
  ApplicationDecisionPanel,
  SellerGovernanceTab,
} from "@/components/admin/seller-detail/governance-and-audit";
import {
  SellerCommandHeader,
  SellerKpiStrip,
  SellerOverviewTab,
} from "@/components/admin/seller-detail/header-and-overview";
import {
  normalizeSellerTab,
  type SellerTabKey,
} from "@/components/admin/seller-detail/shared";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import {
  getStoreDetailWorkbench,
  getStoreForAdmin,
  listStoreCatalogForAdmin,
  listStoreFinanceOpsForAdmin,
  listStoreLedgerForAdmin,
  listStoreOrdersForAdmin,
  listStoreReviewsAndAuditForAdmin,
} from "@/lib/admin-seller.functions";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { cn, toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/seller/$id")({
  validateSearch: (search: Record<string, unknown>): { tab?: SellerTabKey } => {
    const raw = search?.tab;
    if (typeof raw === "string" && raw.trim()) {
      return { tab: normalizeSellerTab(raw) };
    }
    return {};
  },
  head: () => ({
    meta: [
      { title: "Detail Seller | Admin Ebrystore" },
      {
        name: "description",
        content:
          "Cockpit operasional satu seller: kesiapan toko, katalog produk & jasa, pesanan, keuangan, payout, ulasan, dan tata kelola.",
      },
      { property: "og:title", content: "Detail Seller | Admin Ebrystore" },
      {
        property: "og:description",
        content: "Kelola operasional, katalog, keuangan, dan kepatuhan satu seller Ebrystore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminSellerDetail,
});

function AdminSellerDetail() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const canView = useCan("sellers.view");
  const qc = useQueryClient();

  const activeTab: SellerTabKey = normalizeSellerTab(search.tab);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const fetchSummary = useServerFn(getStoreForAdmin);
  const fetchWorkbench = useServerFn(getStoreDetailWorkbench);
  const fetchCatalog = useServerFn(listStoreCatalogForAdmin);
  const fetchOrders = useServerFn(listStoreOrdersForAdmin);
  const fetchFinanceOps = useServerFn(listStoreFinanceOpsForAdmin);
  const fetchLedger = useServerFn(listStoreLedgerForAdmin);
  const fetchReviewsAudit = useServerFn(listStoreReviewsAndAuditForAdmin);

  const summaryQ = useQuery({
    queryKey: ["admin-store", id],
    queryFn: () => fetchSummary({ data: { storeId: id } }),
    refetchOnWindowFocus: "always",
    enabled: canView,
  });

  const workbenchQ = useQuery({
    queryKey: ["admin-store-workbench", id],
    queryFn: () => fetchWorkbench({ data: { storeId: id } }),
    enabled: canView,
  });

  const catalogQ = useQuery({
    queryKey: ["admin-store-catalog", id],
    queryFn: () => fetchCatalog({ data: { storeId: id } }),
    enabled: canView && activeTab === "katalog",
  });

  const ordersQ = useQuery({
    queryKey: ["admin-store-orders", id],
    queryFn: () => fetchOrders({ data: { storeId: id, limit: 50 } }),
    enabled: canView && activeTab === "pesanan",
  });

  const financeOpsQ = useQuery({
    queryKey: ["admin-store-finance-ops", id],
    queryFn: () => fetchFinanceOps({ data: { storeId: id } }),
    enabled: canView && (activeTab === "pesanan" || activeTab === "keuangan"),
  });

  const ledgerQ = useQuery({
    queryKey: ["admin-store-ledger", id],
    queryFn: () => fetchLedger({ data: { storeId: id, limit: 50 } }),
    enabled: canView && activeTab === "keuangan",
  });

  const reviewsAuditQ = useQuery({
    queryKey: ["admin-store-reviews-audit", id],
    queryFn: () => fetchReviewsAudit({ data: { storeId: id } }),
    enabled: canView && (activeTab === "ulasan" || activeTab === "kelola"),
  });

  useRealtimeRefresh({
    channel: `admin-store-${id}`,
    tables: [
      "stores",
      "seller_ledger",
      "order_items",
      "withdrawals",
      "marketplace_services",
      "marketplace_service_orders",
    ],
    keys: [
      ["admin-store", id],
      ["admin-store-workbench", id],
      ["admin-store-catalog", id],
      ["admin-store-orders", id],
      ["admin-store-finance-ops", id],
      ["admin-store-ledger", id],
      ["admin-store-reviews-audit", id],
    ],
    enabled: canView,
  });

  useEffect(() => {
    const btn = tabRefs.current[activeTab];
    if (btn && typeof btn.scrollIntoView === "function") {
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [activeTab]);

  const setActiveTab = (next: SellerTabKey) => {
    void navigate({
      search: (prev) => ({ ...prev, tab: next === "ringkasan" ? undefined : next }),
      replace: true,
    });
  };

  const invalidateAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["admin-store", id] }),
      qc.invalidateQueries({ queryKey: ["admin-store-workbench", id] }),
      qc.invalidateQueries({ queryKey: ["admin-store-catalog", id] }),
      qc.invalidateQueries({ queryKey: ["admin-store-orders", id] }),
      qc.invalidateQueries({ queryKey: ["admin-store-finance-ops", id] }),
      qc.invalidateQueries({ queryKey: ["admin-store-ledger", id] }),
      qc.invalidateQueries({ queryKey: ["admin-store-reviews-audit", id] }),
      qc.invalidateQueries({ queryKey: ["admin-stores"] }),
      qc.invalidateQueries({ queryKey: ["admin-sidebar-badges"] }),
      qc.invalidateQueries({ queryKey: ["admin-overview"] }),
    ]);
  };

  if (!canView) return <ForbiddenState permission="sellers.view" />;

  const res: any = summaryQ.data;
  if (res?.forbidden) return <ForbiddenState permission={res.permission} />;
  if (summaryQ.isPending) return <AdminLoading label="Memuat cockpit detail seller..." />;
  if (summaryQ.error || res?.error) {
    return (
      <AdminError
        message={res?.error ?? toSafeUiErrorMessage(summaryQ.error, "Data seller gagal dimuat.")}
      />
    );
  }

  const s = res?.summary;
  if (!s?.store) return <AdminError message="Data seller tidak ditemukan." />;

  const store = s.store;
  const publicStoreUrl = getPublicWebsiteHref(`/toko/${encodeURIComponent(store.slug)}`);
  const products = s.products ?? {};
  const orders = s.orders ?? {};
  const workbench = (workbenchQ.data as any)?.workbench ?? null;

  const isPending = store.status === "pending";
  const catalogTotal = Number(products.total ?? 0) + (workbench?.serviceStats.total ?? 0);
  const openComplaints = workbench?.serviceStats.openComplaints ?? 0;
  const pendingPayouts =
    (workbench?.payoutSummary?.pendingCount ?? 0) +
    (workbench?.payoutSummary?.transferredCount ?? 0);
  const reviewsTotal = Number(s.rating?.total ?? 0) + (workbench?.serviceRating.total ?? 0);

  const tabs: Array<{
    key: SellerTabKey;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
    alert?: boolean;
  }> = [
    { key: "ringkasan", label: "Ringkasan", icon: LayoutDashboard },
    { key: "katalog", label: "Katalog", icon: Package, count: catalogTotal },
    {
      key: "pesanan",
      label: "Pesanan & Sengketa",
      icon: ReceiptText,
      count: openComplaints > 0 ? openComplaints : Number(orders.total ?? 0),
      alert: openComplaints > 0,
    },
    {
      key: "keuangan",
      label: "Keuangan & Payout",
      icon: Wallet,
      count: pendingPayouts > 0 ? pendingPayouts : undefined,
    },
    { key: "ulasan", label: "Ulasan & Interaksi", icon: MessageSquareText, count: reviewsTotal },
    {
      key: "kelola",
      label: "Tata Kelola & Audit",
      icon: SlidersHorizontal,
      count: workbench?.auditsCount ?? undefined,
    },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const focusedKey = (e.target as HTMLElement | null)?.getAttribute("data-tab-key");
    const idx = tabs.findIndex((t) => t.key === (focusedKey ?? activeTab));
    if (idx < 0) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = tabs[(idx + 1) % tabs.length];
      tabRefs.current[next.key]?.focus();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
      tabRefs.current[prev.key]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      tabRefs.current[tabs[0].key]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      tabRefs.current[tabs[tabs.length - 1].key]?.focus();
    }
  };

  const catalogData: any = catalogQ.data;
  const ordersData: any = ordersQ.data;
  const financeOpsData: any = financeOpsQ.data;
  const ledgerData: any = ledgerQ.data;
  const reviewsAuditData: any = reviewsAuditQ.data;

  return (
    <div className="min-w-0 space-y-5">
      {/* Header Komando & Strip Identitas */}
      <SellerCommandHeader
        store={store}
        publicStoreUrl={publicStoreUrl}
        workbench={workbench}
        pendingProductsCount={Number(products.pending ?? 0)}
        onJumpTab={setActiveTab}
      />

      {/* Strip 5 KPI Operasional */}
      <SellerKpiStrip summary={s} workbench={workbench} />

      {/* Panel Keputusan Verifikasi (khusus toko pending non-platform) */}
      {isPending && !store.is_platform ? (
        <DetailCard title="Keputusan verifikasi pengajuan">
          <ApplicationDecisionPanel
            storeId={id}
            storeName={store.name}
            onDone={() => void invalidateAll()}
          />
        </DetailCard>
      ) : null}

      {/* Single-Row Scrollable Tab Navigation (modern-web-guidance: tabs) */}
      <div className="space-y-4">
        <div className="border-b border-border">
          <div
            role="tablist"
            aria-label="Bagian detail seller"
            onKeyDown={handleTabKeyDown}
            className="-mb-px flex snap-x gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  ref={(el) => {
                    tabRefs.current[tab.key] = el;
                  }}
                  id={`seller-tab-${tab.key}`}
                  data-tab-key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tab.key)}
                  className={cn(
                    "relative inline-flex min-h-11 flex-none snap-start items-center gap-1.5 whitespace-nowrap px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary after:content-['']"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                  {tab.count !== undefined && tab.count > 0 ? (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums",
                        tab.alert
                          ? "bg-destructive/15 text-destructive"
                          : selected
                            ? "bg-primary/15 text-primary"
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
        </div>

        {/* Active Tab Panel */}
        <div
          role="tabpanel"
          aria-labelledby={`seller-tab-${activeTab}`}
          className="min-w-0"
        >
          {activeTab === "ringkasan" ? (
            <SellerOverviewTab summary={s} workbench={workbench} onJumpTab={setActiveTab} />
          ) : null}

          {activeTab === "katalog" ? (
            <SellerCatalogTab
              isPending={catalogQ.isPending}
              error={
                catalogData?.error ??
                (catalogQ.error
                  ? toSafeUiErrorMessage(catalogQ.error, "Katalog toko gagal dimuat.")
                  : null)
              }
              products={catalogData?.products ?? []}
              services={catalogData?.services ?? []}
            />
          ) : null}

          {activeTab === "pesanan" ? (
            <SellerOrdersTab
              ordersPending={ordersQ.isPending}
              ordersError={
                ordersData?.error ??
                (ordersQ.error
                  ? toSafeUiErrorMessage(ordersQ.error, "Daftar pesanan toko gagal dimuat.")
                  : null)
              }
              orderItems={ordersData?.items ?? []}
              financeOpsPending={financeOpsQ.isPending}
              serviceOrders={financeOpsData?.serviceOrders ?? []}
              receiptStatusByOrderId={financeOpsData?.receiptStatusByOrderId ?? {}}
            />
          ) : null}

          {activeTab === "keuangan" ? (
            <SellerFinanceTab
              summary={s}
              ledgerPending={ledgerQ.isPending}
              ledgerError={
                ledgerData?.error ??
                (ledgerQ.error
                  ? toSafeUiErrorMessage(ledgerQ.error, "Riwayat mutasi saldo gagal dimuat.")
                  : null)
              }
              ledgerItems={ledgerData?.items ?? []}
              financeOpsPending={financeOpsQ.isPending}
              withdrawals={financeOpsData?.withdrawals ?? []}
              canViewPayouts={Boolean(
                financeOpsData?.canViewPayouts ?? workbench?.canViewPayouts ?? false,
              )}
            />
          ) : null}

          {activeTab === "ulasan" ? (
            <SellerReviewsTab
              isPending={reviewsAuditQ.isPending}
              error={
                reviewsAuditData?.error ??
                (reviewsAuditQ.error
                  ? toSafeUiErrorMessage(reviewsAuditQ.error, "Ulasan toko gagal dimuat.")
                  : null)
              }
              reviews={reviewsAuditData?.reviews ?? []}
              workbench={workbench}
            />
          ) : null}

          {activeTab === "kelola" ? (
            <SellerGovernanceTab
              store={store}
              auditsPending={reviewsAuditQ.isPending}
              auditsError={
                reviewsAuditData?.error ??
                (reviewsAuditQ.error
                  ? toSafeUiErrorMessage(reviewsAuditQ.error, "Jejak audit toko gagal dimuat.")
                  : null)
              }
              canViewAudits={Boolean(
                reviewsAuditData?.canViewAudits ?? workbench?.canViewAudits ?? false,
              )}
              audits={reviewsAuditData?.audits ?? []}
              onMutated={() => void invalidateAll()}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
