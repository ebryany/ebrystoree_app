import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  ExternalLink,
  Layers,
  QrCode,
  RefreshCcw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  ForbiddenState,
  StatStrip,
  StatusTabs,
  useCan,
} from "@/components/admin/admin-ui";
import { DetailCard } from "@/components/admin/tx-ui";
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
  flushAdminPublicCache,
  getAdminRuntimeOverview,
  retryAdminQueueFailures,
} from "@/lib/admin-runtime.functions";
import { safeExternalHref, toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/runtime")({
  head: () => ({
    meta: [
      { title: "Monitor Runtime & QRIS | Admin Ebrystore" },
      {
        name: "description",
        content:
          "Pantau kesehatan Valkey Cache, 4 antrean BullMQ, DLQ, Sentry, dan gateway QRIS dengan auto-failover.",
      },
    ],
  }),
  component: AdminRuntimePage,
});

const QUEUE_LABELS: Record<string, { label: string; desc: string }> = {
  "ebry-wa-dispatch": { label: "WhatsApp Dispatch", desc: "Notifikasi pesanan & struk gambar WA" },
  "ebry-email-dispatch": { label: "Email Dispatch", desc: "Konfirmasi transaksi & struk email" },
  "ebry-digiflazz-reconcile": {
    label: "Digiflazz Reconcile",
    desc: "Fulfillment & rekonsiliasi SN/Token PPOB",
  },
  "ebry-telegram-dispatch": { label: "Telegram Alerts", desc: "Peringatan operasional & SLA jasa" },
};

const GATEWAY_LABELS: Record<string, string> = {
  digitalpedia: "DigitalPedia QRIS",
  sennpayy: "SennPayy QRIS",
  sumopod: "SumoPod QRIS",
  shopeepay: "ShopeePay QRIS",
};

const CACHE_TARGETS = [
  { key: "terasppob", label: "Cache TerasPPOB & PLN", desc: "Katalog publik PPOB & lookup ID PLN" },
  { key: "catalog", label: "Cache Katalog Marketplace", desc: "Daftar produk, kategori, dan jasa publik" },
  { key: "mobile", label: "Cache Mobile API", desc: "Konfigurasi & katalog aplikasi Android" },
  { key: "tx-settings", label: "Cache Metode Pembayaran", desc: "Toggle aktif gateway QRIS & transfer manual" },
  { key: "all_public", label: "Semua Cache Publik", desc: "Invalidasi lintas-worker via Valkey Pub/Sub" },
] as const;

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d}h ${h % 24}j`;
  }
  return `${h}j ${m}m`;
}

function formatDateShort(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function AdminRuntimePage() {
  const canView = useCan("audit_logs.view");
  const canManage = useCan("settings.manage");
  const queryClient = useQueryClient();

  const fetchOverview = useServerFn(getAdminRuntimeOverview);
  const runFlush = useServerFn(flushAdminPublicCache);
  const runRetry = useServerFn(retryAdminQueueFailures);

  const [tab, setTab] = useState<"infra" | "queues" | "gateways">("infra");
  const [confirmFlush, setConfirmFlush] = useState<(typeof CACHE_TARGETS)[number] | null>(null);
  const [confirmRetryQueue, setConfirmRetryQueue] = useState<string | null>(null);

  const overviewQ = useQuery({
    queryKey: ["admin-runtime-overview"],
    queryFn: () => fetchOverview(),
    enabled: canView,
    refetchInterval: 20_000,
  });

  const flushMut = useMutation({
    mutationFn: (namespace: (typeof CACHE_TARGETS)[number]["key"]) =>
      runFlush({ data: { namespace } }),
    onSuccess: (res: any) => {
      setConfirmFlush(null);
      if (res?.forbidden) return toast.error("Izin settings.manage dibutuhkan.");
      if (!res?.ok) return toast.error(res?.error ?? "Gagal membersihkan cache.");
      toast.success(`Cache dibersihkan lintas worker (${(res.targets ?? []).join(", ")}).`);
      void queryClient.invalidateQueries({ queryKey: ["admin-runtime-overview"] });
    },
    onError: (err) => {
      setConfirmFlush(null);
      toast.error(toSafeUiErrorMessage(err, "Gagal membersihkan cache."));
    },
  });

  const retryMut = useMutation({
    mutationFn: (queue: string) => runRetry({ data: { queue: queue as any, limit: 25 } }),
    onSuccess: (res: any) => {
      setConfirmRetryQueue(null);
      if (res?.forbidden) return toast.error("Izin settings.manage dibutuhkan.");
      if (!res?.ok) return toast.error(res?.error ?? "Gagal mengulang antrean.");
      toast.success(`Mengulang ${res.retried ?? 0} job gagal (gagal diulang: ${res.failed ?? 0}).`);
      void queryClient.invalidateQueries({ queryKey: ["admin-runtime-overview"] });
    },
    onError: (err) => {
      setConfirmRetryQueue(null);
      toast.error(toSafeUiErrorMessage(err, "Gagal memproses retry DLQ."));
    },
  });

  if (!canView) return <ForbiddenState permission="audit_logs.view" />;
  if (overviewQ.isPending) return <AdminLoading label="Memuat status runtime, Valkey & BullMQ..." />;
  if (overviewQ.error || !overviewQ.data) {
    return <AdminError message="Snapshot runtime gagal dimuat." />;
  }
  if (overviewQ.data.forbidden) {
    return <ForbiddenState permission={overviewQ.data.permission} />;
  }

  const d = overviewQ.data;
  const cacheStats = d.cacheStats;
  const totalReads =
    (cacheStats.l1Hits ?? 0) + (cacheStats.l2Hits ?? 0) + (cacheStats.misses ?? 0);
  const hitRatio =
    totalReads > 0
      ? Math.round((((cacheStats.l1Hits ?? 0) + (cacheStats.l2Hits ?? 0)) / totalReads) * 100)
      : 0;

  const queueEntries = Object.entries(d.queues.queues ?? {});
  const totalFailedJobs = queueEntries.reduce((acc, [, q]) => acc + (q.failed ?? 0), 0);
  const totalPendingJobs = queueEntries.reduce(
    (acc, [, q]) => acc + (q.waiting ?? 0) + (q.active ?? 0) + (q.delayed ?? 0),
    0,
  );
  const degradedGateways = d.gateways.filter((g) => g.enabled && g.degraded).length;
  const sentryHref = safeExternalHref("https://sentry.io");

  return (
    <div className="space-y-6">
      <AdminPageHeader
        crumb="Monitor Runtime & QRIS"
        title="Monitor Runtime, Antrean & Gateway QRIS"
        description="Pantau Valkey Shared Cache, 4 antrean durable BullMQ, Sentry error tracking, dan kesehatan auto-failover gateway QRIS secara langsung."
        actions={
          <Button
            variant="outline"
            size="sm"
            className="min-h-10 gap-2"
            disabled={overviewQ.isFetching}
            onClick={() => void overviewQ.refetch()}
          >
            <RefreshCcw
              className={`size-4 ${overviewQ.isFetching ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Segarkan
          </Button>
        }
      />

      <StatStrip
        items={[
          {
            label: "Valkey Cache",
            value: d.valkeyCache.connected ? "Aktif" : d.valkeyCache.configured ? "Degraded" : "L1 Lokal",
            hint: `Hit ratio ${hitRatio}% · L1 ${cacheStats.l1Hits} / L2 ${cacheStats.l2Hits}`,
            tone: d.valkeyCache.connected ? "success" : d.valkeyCache.configured ? "warning" : "neutral",
          },
          {
            label: "Antrean BullMQ",
            value: `${totalPendingJobs} aktif`,
            hint: `${totalFailedJobs} job gagal (DLQ 24 jam)`,
            tone: totalFailedJobs > 0 ? "danger" : d.queues.healthy ? "success" : "warning",
          },
          {
            label: "Memori Worker",
            value: `${d.process.rssMb} MB`,
            hint: `Heap ${d.process.heapUsedMb}/${d.process.heapTotalMb} MB · Up ${formatUptime(d.process.uptimeSeconds)}`,
            tone: d.process.rssMb > 420 ? "warning" : "neutral",
          },
          {
            label: "Gateway QRIS",
            value:
              degradedGateways > 0
                ? `${degradedGateways} gangguan`
                : `${d.gateways.filter((g) => g.enabled).length} aktif`,
            hint: "Auto-failover isi saldo aktif",
            tone: degradedGateways > 0 ? "warning" : "success",
          },
          {
            label: "Sentry Tracking",
            value: d.sentry.configured ? "Terhubung" : "Belum aktif",
            hint: d.sentry.release ? `Release ${d.sentry.release}` : d.sentry.environment,
            tone: d.sentry.configured ? "accent" : "neutral",
          },
        ]}
      />

      <StatusTabs
        label="Tab monitor runtime"
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        options={[
          { value: "infra", label: "Infrastruktur & Cache" },
          { value: "queues", label: "Antrean BullMQ & DLQ", count: totalFailedJobs || undefined },
          { value: "gateways", label: "Kesehatan Gateway QRIS", count: degradedGateways || undefined },
        ]}
      />

      {tab === "infra" ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-7">
            <DetailCard title="Bersihkan Cache Publik Lintas Worker">
              <p className="mb-3 text-xs text-muted-foreground">
                Menghapus cache L1 dan mengirim sinyal invalidasi Valkey Pub/Sub ke seluruh worker
                Node.js. Hanya namespace publik non-rahasia yang diizinkan.
              </p>
              <div className="divide-y divide-border">
                {CACHE_TARGETS.map((item) => (
                  <div
                    key={item.key}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{item.label}</p>
                      <p className="text-xs text-muted-foreground">{item.desc}</p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!canManage || flushMut.isPending}
                      onClick={() => setConfirmFlush(item)}
                      className="min-h-9 shrink-0 gap-1.5"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      Bersihkan
                    </Button>
                  </div>
                ))}
              </div>
            </DetailCard>
          </div>

          <div className="space-y-5 lg:col-span-5">
            <DetailCard title="Detail Runtime & Observability">
              <dl className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-2 text-muted-foreground">
                    <Database className="size-4" aria-hidden="true" />
                    Valkey L2 Cache
                  </dt>
                  <dd className="font-semibold">
                    {d.valkeyCache.connected
                      ? "Terkoneksi"
                      : d.valkeyCache.configured
                        ? "Fallback L1"
                        : "Nonaktif"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-2 text-muted-foreground">
                    <Layers className="size-4" aria-hidden="true" />
                    Entri L1 Memori
                  </dt>
                  <dd className="font-mono tabular-nums">{cacheStats.l1Entries} kunci</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-2 text-muted-foreground">
                    <Cpu className="size-4" aria-hidden="true" />
                    Runtime Node.js
                  </dt>
                  <dd className="font-mono text-xs">{d.process.nodeVersion}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-2 text-muted-foreground">
                    <Activity className="size-4" aria-hidden="true" />
                    Sentry Host
                  </dt>
                  <dd className="truncate font-mono text-xs">{d.sentry.host ?? "-"}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Diperiksa pada</dt>
                  <dd className="text-xs tabular-nums">{formatDateShort(d.checkedAt)}</dd>
                </div>
              </dl>

              <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                {sentryHref ? (
                  <a
                    href={sentryHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-3 text-xs font-semibold hover:bg-muted"
                  >
                    Buka Sentry Dashboard
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                ) : null}
                <Link
                  to="/admin/jobs"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-muted"
                >
                  Lihat Cron Terjadwal
                </Link>
              </div>
            </DetailCard>
          </div>
        </div>
      ) : tab === "queues" ? (
        <div className="space-y-5">
          {!d.queues.configured ? (
            <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              `REDIS_QUEUE_URL` belum dikonfigurasi di environment ini. Worker menggunakan fallback
              inline aman.
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                {Object.entries(QUEUE_LABELS).map(([qName, meta]) => {
                  const counts = d.queues.queues[qName] ?? {
                    waiting: 0,
                    active: 0,
                    delayed: 0,
                    completed: 0,
                    failed: 0,
                  };
                  return (
                    <div
                      key={qName}
                      className="rounded-xl border border-border bg-card p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold">{meta.label}</p>
                          <p className="text-xs text-muted-foreground">{meta.desc}</p>
                        </div>
                        <Badge variant={counts.failed > 0 ? "destructive" : "secondary"}>
                          {counts.failed > 0 ? `${counts.failed} gagal` : "Sehat"}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5 rounded-lg bg-muted/40 p-2.5 text-center">
                        <div>
                          <p className="text-[11px] text-muted-foreground">Tunggu</p>
                          <p className="font-mono text-sm font-bold tabular-nums">{counts.waiting}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-muted-foreground">Aktif</p>
                          <p className="font-mono text-sm font-bold tabular-nums">{counts.active}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-muted-foreground">Tunda</p>
                          <p className="font-mono text-sm font-bold tabular-nums">{counts.delayed}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-muted-foreground">Selesai</p>
                          <p className="font-mono text-sm font-bold tabular-nums">{counts.completed}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-muted-foreground">Gagal</p>
                          <p className="font-mono text-sm font-bold tabular-nums text-destructive">
                            {counts.failed}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-muted-foreground">{qName}</span>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!canManage || counts.failed === 0 || retryMut.isPending}
                          onClick={() => setConfirmRetryQueue(qName)}
                          className="min-h-9 gap-1.5"
                        >
                          <RotateCcw className="size-3.5" aria-hidden="true" />
                          Retry Gagal
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <DetailCard title={`Daftar Job Gagal / DLQ Terbaru (${d.failedJobs.length})`}>
                {d.failedJobs.length === 0 ? (
                  <p className="py-4 text-center text-sm text-muted-foreground">
                    Tidak ada job gagal dalam 24 jam terakhir. Semua antrean berjalan normal.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground">
                          <th className="py-2 pr-3 font-medium">Antrean</th>
                          <th className="py-2 pr-3 font-medium">Operasi</th>
                          <th className="py-2 pr-3 font-medium">Percobaan</th>
                          <th className="py-2 pr-3 font-medium">Penyebab (Tersanitasi)</th>
                          <th className="py-2 font-medium">Waktu</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {d.failedJobs.map((job) => (
                          <tr key={`${job.queue}:${job.id}`}>
                            <td className="py-2.5 pr-3 font-mono font-medium">{job.queue}</td>
                            <td className="py-2.5 pr-3">
                              {job.kind ?? job.name}
                              {job.orderId ? (
                                <span className="block font-mono text-[11px] text-muted-foreground">
                                  {job.orderId.slice(0, 8)}...
                                </span>
                              ) : null}
                            </td>
                            <td className="py-2.5 pr-3 font-mono tabular-nums">{job.attemptsMade}x</td>
                            <td className="max-w-xs py-2.5 pr-3 text-destructive [overflow-wrap:anywhere]">
                              {job.failedReason}
                            </td>
                            <td className="whitespace-nowrap py-2.5 text-muted-foreground">
                              {formatDateShort(job.finishedOn ?? job.timestamp)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </DetailCard>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold">Auto-Failover Isi Saldo QRIS Aktif</p>
                <p className="text-xs text-muted-foreground">
                  Jika gateway utama gagal atau tidak merespons (seperti timeout DigitalPedia), server
                  otomatis mengalihkan pembuatan QRIS ke gateway aktif berikutnya (SennPayy / SumoPod)
                  tanpa menggandakan transaksi.
                </p>
              </div>
            </div>
            <Link
              to="/admin/settings/transactions"
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-muted"
            >
              Atur Gateway
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {d.gateways.map((gw) => {
              const rate =
                gw.stats24h.total > 0
                  ? Math.round((gw.stats24h.paid / gw.stats24h.total) * 100)
                  : null;
              return (
                <div
                  key={gw.provider}
                  className="rounded-xl border border-border bg-card p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="grid size-9 place-items-center rounded-lg bg-muted">
                        <QrCode className="size-4" aria-hidden="true" />
                      </span>
                      <div>
                        <p className="font-semibold">{GATEWAY_LABELS[gw.provider] ?? gw.provider}</p>
                        <p className="text-xs text-muted-foreground">
                          {gw.enabled ? "Aktif di pengaturan transaksi" : "Nonaktif"}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant={
                        !gw.enabled ? "outline" : gw.degraded ? "destructive" : "secondary"
                      }
                    >
                      {!gw.enabled ? (
                        "Off"
                      ) : gw.degraded ? (
                        <span className="inline-flex items-center gap-1">
                          <AlertTriangle className="size-3" aria-hidden="true" />
                          Degraded ({gw.consecutiveFailures}x)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="size-3" aria-hidden="true" />
                          Normal
                        </span>
                      )}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-4 gap-2 rounded-lg bg-muted/40 p-2.5 text-center text-xs">
                    <div>
                      <p className="text-[11px] text-muted-foreground">24j Lunas</p>
                      <p className="font-mono font-bold tabular-nums text-success">
                        {gw.stats24h.paid}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">24j Pending</p>
                      <p className="font-mono font-bold tabular-nums">{gw.stats24h.pending}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">24j Gagal</p>
                      <p className="font-mono font-bold tabular-nums text-destructive">
                        {gw.stats24h.failed}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">Latensi</p>
                      <p className="font-mono font-bold tabular-nums">
                        {gw.avgLatencyMs !== null ? `${gw.avgLatencyMs}ms` : "-"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      Konversi 24 jam: <strong className="text-foreground">{rate !== null ? `${rate}%` : "-"}</strong>
                    </span>
                    <span>Cek terakhir: {formatDateShort(gw.lastCheckedAt)}</span>
                  </div>

                  {gw.lastError ? (
                    <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                      Error terakhir: {gw.lastError}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Konfirmasi Flush Cache */}
      <AlertDialog open={Boolean(confirmFlush)} onOpenChange={(o) => !o && setConfirmFlush(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bersihkan {confirmFlush?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              Cache publik pada namespace ini akan dibersihkan lintas worker (Worker 1 &amp; Worker 2)
              dan dicatat ke audit log. Permintaan berikutnya akan memuat data segar dari database.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus disabled={flushMut.isPending}>
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={flushMut.isPending}
              onClick={() => confirmFlush && flushMut.mutate(confirmFlush.key)}
            >
              {flushMut.isPending ? "Membersihkan..." : "Ya, bersihkan cache"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Konfirmasi Retry DLQ */}
      <AlertDialog
        open={Boolean(confirmRetryQueue)}
        onOpenChange={(o) => !o && setConfirmRetryQueue(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Coba ulang job gagal di {confirmRetryQueue}?</AlertDialogTitle>
            <AlertDialogDescription>
              Hingga 25 job gagal terbaru pada antrean ini akan dijadwalkan ulang untuk dieksekusi oleh
              worker BullMQ. Aksi ini tercatat pada audit log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus disabled={retryMut.isPending}>
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={retryMut.isPending}
              onClick={() => confirmRetryQueue && retryMut.mutate(confirmRetryQueue)}
            >
              {retryMut.isPending ? "Menjadwalkan..." : "Ya, jalankan ulang"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
