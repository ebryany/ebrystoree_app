import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  FlaskConical,
  KeyRound,
  ListChecks,
  Package,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Users,
  Webhook,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  ForbiddenState,
  StatStrip,
  useCan,
} from "@/components/admin/admin-ui";
import { DigiflazzAntiBoncosTab } from "@/components/admin/digiflazz/anti-boncos-tab";
import { DigiflazzCatalogTab } from "@/components/admin/digiflazz/catalog-tab";
import { DigiflazzConnectionTab } from "@/components/admin/digiflazz/connection-tab";
import { DigiflazzQueueTab } from "@/components/admin/digiflazz/queue-tab";
import { DigiflazzResellersTab } from "@/components/admin/digiflazz/resellers-tab";
import { DigiflazzSandboxTab } from "@/components/admin/digiflazz/sandbox-tab";
import {
  DIGIFLAZZ_TAB_KEYS,
  formatRupiah,
  normalizeDigiflazzTab,
  type DigiflazzTabKey,
} from "@/components/admin/digiflazz/shared";
import { DigiflazzWebhookLogTab } from "@/components/admin/digiflazz/webhook-log-tab";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  loadDigiflazzAdmin,
  updateDigiflazzAdmin,
  type DigiflazzAdminCommand,
} from "@/lib/digiflazz-admin.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/settings/digiflazz")({
  validateSearch: (search: Record<string, unknown>): { tab?: DigiflazzTabKey } => {
    const raw = search?.tab;
    if (typeof raw === "string" && raw.trim()) {
      return { tab: normalizeDigiflazzTab(raw) };
    }
    return {};
  },
  head: () => ({
    meta: [
      { title: "Supplier Pulsa Digiflazz | Admin Ebrystore" },
      {
        name: "description",
        content:
          "Panel kendali supplier pulsa & PPOB Digiflazz: kredensial terenkripsi, katalog harga, antrean transaksi, uji Sandbox, dan audit webhook.",
      },
    ],
  }),
  component: DigiflazzSupplierPage,
});

const TAB_META: Array<{
  key: DigiflazzTabKey;
  label: string;
  icon: typeof KeyRound;
}> = [
  { key: "koneksi", label: "Koneksi & Kebijakan", icon: KeyRound },
  { key: "katalog", label: "Katalog & Margin", icon: Package },
  { key: "proteksi", label: "Proteksi Anti-Boncos", icon: ShieldCheck },
  { key: "antrean", label: "Antrean & Rekonsiliasi", icon: ListChecks },
  { key: "reseller", label: "Reseller Digiflazz", icon: Users },
  { key: "sandbox", label: "Sandbox Tester", icon: FlaskConical },
  { key: "webhook", label: "Log Webhook", icon: Webhook },
];

function DigiflazzSupplierPage() {
  const canManage = useCan("settings.manage");
  const canVerify = useCan("payments.verify");
  const allowed = canManage && canVerify;

  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const activeTab: DigiflazzTabKey = normalizeDigiflazzTab(search.tab);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const queryClient = useQueryClient();
  const loadFn = useServerFn(loadDigiflazzAdmin);
  const updateFn = useServerFn(updateDigiflazzAdmin);

  const [confirmResumeOpen, setConfirmResumeOpen] = useState(false);

  const dashboard = useQuery({
    queryKey: ["admin-digiflazz"],
    enabled: allowed,
    queryFn: () => loadFn(),
  });

  const commandMutation = useMutation({
    mutationFn: (cmd: DigiflazzAdminCommand) => updateFn({ data: cmd }),
    onSuccess: (res) => {
      if (res.ok) {
        if ("message" in res && res.message) toast.success(res.message);
        void queryClient.invalidateQueries({ queryKey: ["admin-digiflazz"] });
        void queryClient.invalidateQueries({ queryKey: ["admin-terasppob-overview"] });
        void queryClient.invalidateQueries({ queryKey: ["terasppob-catalog"] });
      } else {
        toast.error(res.error);
      }
    },
    onError: () => {
      toast.error("Permintaan ke server Digiflazz gagal diproses.");
    },
  });

  useEffect(() => {
    const el = tabRefs.current[activeTab];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [activeTab]);

  if (!allowed) {
    return <ForbiddenState permission="settings.manage" />;
  }

  const setActiveTab = (next: DigiflazzTabKey) => {
    void navigate({
      search: (prev) => ({ ...prev, tab: next === "koneksi" ? undefined : next }),
      replace: true,
    });
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    let nextIdx = currentIdx;
    if (e.key === "ArrowRight") nextIdx = (currentIdx + 1) % DIGIFLAZZ_TAB_KEYS.length;
    else if (e.key === "ArrowLeft")
      nextIdx = (currentIdx - 1 + DIGIFLAZZ_TAB_KEYS.length) % DIGIFLAZZ_TAB_KEYS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = DIGIFLAZZ_TAB_KEYS.length - 1;
    else return;

    e.preventDefault();
    const nextKey = DIGIFLAZZ_TAB_KEYS[nextIdx];
    setActiveTab(nextKey);
    tabRefs.current[nextKey]?.focus();
  };

  const runCommand = async (cmd: DigiflazzAdminCommand) => {
    return commandMutation.mutateAsync(cmd);
  };

  const data = dashboard.data;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Supplier Pulsa & PPOB Digiflazz"
        description="Kelola koneksi Buyer API v1, kurasi katalog prabayar untuk etalase /terasppob, uji coba Sandbox, dan audit callback webhook."
        crumbs={[{ label: "Pengaturan" }, { label: "Supplier Pulsa Digiflazz" }]}
        actions={
          data?.ok && data.schemaReady && data.state ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className={
                  data.state.control.mode === "production"
                    ? "border-destructive/35 bg-destructive/10 text-destructive"
                    : "border-accent/35 bg-accent/10 text-accent"
                }
              >
                {data.state.control.mode === "production" ? "Production" : "Sandbox"}
              </Badge>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-10 gap-1.5"
                disabled={dashboard.isFetching}
                onClick={() => void dashboard.refetch()}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                Muat Ulang
              </Button>
              {data.state.control.paused ? (
                <Button
                  type="button"
                  size="sm"
                  className="min-h-10 gap-1.5"
                  disabled={commandMutation.isPending || !data.configured}
                  onClick={() => setConfirmResumeOpen(true)}
                >
                  <PlayCircle className="size-4" aria-hidden="true" />
                  Aktifkan Transaksi
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-10 gap-1.5 text-warning-foreground dark:text-warning"
                  disabled={commandMutation.isPending}
                  onClick={() => void runCommand({ action: "pause", paused: true })}
                >
                  <PauseCircle className="size-4" aria-hidden="true" />
                  Jeda Transaksi
                </Button>
              )}
            </div>
          ) : null
        }
      />

      {dashboard.isPending ? (
        <AdminLoading label="Memuat panel supplier Digiflazz..." />
      ) : dashboard.isError ? (
        <AdminError message="Gagal menghubungi server untuk memuat pengaturan Digiflazz." />
      ) : !data || !data.ok ? (
        <AdminError message={data?.error ?? "Pengaturan Digiflazz tidak dapat dimuat."} />
      ) : !data.schemaReady || !data.state ? (
        <div
          role="alert"
          className="rounded-xl border border-warning/40 bg-warning/15 p-5 text-sm text-warning-foreground dark:text-warning"
        >
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            Migrasi Database Digiflazz Belum Diterapkan
          </p>
          <p className="mt-2">
            Skema <code>digiflazz_private</code> belum terdeteksi di Supabase aktif. Terapkan file
            migrasi <code>supabase/migrations/20261210150000_digiflazz_supplier_pulsa_foundation.sql</code>{" "}
            terlebih dahulu lalu muat ulang halaman ini.
          </p>
        </div>
      ) : (
        <>
          <StatStrip
            items={[
              {
                label: "Saldo Deposit Digiflazz",
                value:
                  data.state.control.last_deposit_idr !== null
                    ? formatRupiah(data.state.control.last_deposit_idr)
                    : "Belum dicek",
                tone: data.state.control.last_deposit_idr !== null ? "accent" : "neutral",
                hint: data.state.control.paused ? "Status transaksi: Dijeda" : "Status transaksi: Aktif",
              },
              {
                label: `SKU Aktif ${data.state.control.storefront_path}`,
                value: `${data.state.metrics.offerings_active} / ${data.state.metrics.catalog_available}`,
                tone: data.state.metrics.offerings_active > 0 ? "success" : "neutral",
                hint: `Dari total ${data.state.metrics.catalog_total} SKU di cache`,
              },
              {
                label: "Transaksi Sukses",
                value: String(data.state.metrics.jobs_succeeded),
                tone: "success",
                hint: `Total ${data.state.metrics.jobs_total} job tercatat`,
              },
              {
                label: "Pending / Tinjauan",
                value: `${data.state.metrics.jobs_pending} / ${data.state.metrics.jobs_review}`,
                tone: data.state.metrics.jobs_review > 0 ? "warning" : "neutral",
                hint: `${data.state.metrics.jobs_refunded} gagal di-refund`,
              },
              {
                label: "Laba Bersih Tercatat",
                value: formatRupiah(data.state.metrics.realized_profit_idr),
                tone: "accent",
                hint: `Webhook 24 jam: ${data.state.metrics.webhooks_24h}`,
              },
            ]}
          />

          {/* Single-row scrollable accessible tablist (modern-web-guidance: tabs) */}
          <div className="border-b border-border">
            <div
              role="tablist"
              aria-label="Navigasi panel supplier Digiflazz"
              className="-mb-px flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {TAB_META.map((tab, idx) => {
                const selected = activeTab === tab.key;
                const Icon = tab.icon;
                const badgeCount =
                  tab.key === "proteksi"
                    ? data.state!.metrics.skus_below_min_profit + data.state!.metrics.skus_price_spike_held
                    : tab.key === "antrean"
                      ? data.state!.metrics.jobs_review + data.state!.metrics.jobs_pending
                      : tab.key === "webhook"
                        ? data.state!.metrics.webhooks_invalid_24h
                        : 0;

                return (
                  <button
                    key={tab.key}
                    ref={(el) => {
                      tabRefs.current[tab.key] = el;
                    }}
                    id={`digiflazz-tab-${tab.key}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setActiveTab(tab.key)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "border-foreground text-foreground"
                        : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                    {badgeCount > 0 ? (
                      <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-foreground">
                        {badgeCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            role="tabpanel"
            aria-labelledby={`digiflazz-tab-${activeTab}`}
            className="pt-1"
          >
            {activeTab === "koneksi" ? (
              <DigiflazzConnectionTab
                control={data.state.control}
                configured={data.configured}
                encryptionReady={data.encryptionReady}
                keyUnreadable={data.keyUnreadable}
                busy={commandMutation.isPending}
                onCommand={runCommand}
              />
            ) : null}

            {activeTab === "katalog" ? (
              <DigiflazzCatalogTab
                control={data.state.control}
                catalog={data.state.catalog}
                configured={data.configured}
                busy={commandMutation.isPending}
                onCommand={runCommand}
              />
            ) : null}

            {activeTab === "proteksi" ? (
              <DigiflazzAntiBoncosTab
                control={data.state.control}
                metrics={data.state.metrics}
                catalog={data.state.catalog}
                busy={commandMutation.isPending}
                onCommand={runCommand}
              />
            ) : null}

            {activeTab === "antrean" ? (
              <DigiflazzQueueTab
                jobs={data.state.jobs}
                configured={data.configured}
                busy={commandMutation.isPending}
                onCommand={runCommand}
              />
            ) : null}

            {activeTab === "reseller" ? <DigiflazzResellersTab /> : null}

            {activeTab === "sandbox" ? (
              <DigiflazzSandboxTab
                sandboxKeyReady={data.sandboxKeyReady}
                catalog={data.state.catalog}
                runs={data.state.sandbox_runs}
                busy={commandMutation.isPending}
                onRefresh={() => void dashboard.refetch()}
                onCommand={runCommand}
              />
            ) : null}

            {activeTab === "webhook" ? (
              <DigiflazzWebhookLogTab
                webhooks={data.state.webhooks}
                hasWebhookSecret={data.state.control.has_webhook_secret}
              />
            ) : null}
          </div>

          <AlertDialog open={confirmResumeOpen} onOpenChange={setConfirmResumeOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Aktifkan eksekusi transaksi Digiflazz?</AlertDialogTitle>
                <AlertDialogDescription>
                  Mode saat ini adalah{" "}
                  <strong>
                    {data.state.control.mode === "production" ? "Production" : "Sandbox"}
                  </strong>
                  . Worker rekonsiliasi dan pengiriman transaksi akan aktif setelah dilanjutkan.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel autoFocus>Tetap Dijeda</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    setConfirmResumeOpen(false);
                    void runCommand({ action: "pause", paused: false });
                  }}
                >
                  Ya, Aktifkan
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  );
}
