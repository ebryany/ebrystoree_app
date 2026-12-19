import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  ArrowRight,
  Ban,
  Bot,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminLoading } from "@/components/admin/admin-ui";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  SocEmptyState,
  SocErrorState,
  SocSectionCard,
  SocSeverityBadge,
  SocStatusBadge,
  SocTableRegion,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import {
  blockSocIp,
  getSocLiveRadar,
  getSocOverview,
  toggleCloudflareUnderAttack,
} from "@/lib/security-soc.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/see/securityserv/")({
  component: SocCommandCenterPage,
});

const LOOPBACK_SET = new Set(["127.0.0.1", "::1", "localhost", "unknown"]);

const DOMAIN_ROUTE_MAP: Record<string, string> = {
  "Auth & Portal": "/as/see/securityserv/auth",
  "Commerce & Webhook": "/as/see/securityserv/commerce",
  "Teras Social-Commerce": "/as/see/securityserv/teras",
  "Studio Promosi": "/as/see/securityserv/studio",
  "MCP & Cron Jobs": "/as/see/securityserv/infra",
};

function formatClockWib(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function PostureRing({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  const toneClass =
    clamped >= 85
      ? "stroke-primary"
      : clamped >= 65
        ? "stroke-warning"
        : "stroke-destructive";

  const textToneClass =
    clamped >= 85
      ? "text-primary"
      : clamped >= 65
        ? "text-warning-foreground dark:text-warning"
        : "text-destructive";

  return (
    <div className="relative flex size-24 shrink-0 items-center justify-center">
      <svg
        role="img"
        viewBox="0 0 100 100"
        className="size-24 -rotate-90"
        aria-label={`Skor postur keamanan ${clamped} dari 100`}
      >
        <title>{`Skor postur keamanan ${clamped} dari 100`}</title>
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          strokeWidth="9"
          className="stroke-muted"
        />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className={cn("transition-[stroke-dashoffset] duration-500", toneClass)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className={cn("font-display text-2xl font-bold leading-none tabular-nums", textToneClass)}>
          {clamped}
        </span>
        <span className="mt-0.5 text-[10px] font-medium text-muted-foreground">/ 100</span>
      </div>
    </div>
  );
}

function ReadinessRow({
  label,
  detail,
  active,
  tone,
}: {
  label: string;
  detail: string;
  active: boolean;
  tone?: "primary" | "warning" | "danger" | "neutral";
}) {
  const Icon = active ? CheckCircle2 : XCircle;
  const iconTone =
    tone === "danger"
      ? "text-destructive"
      : tone === "warning"
        ? "text-warning-foreground dark:text-warning"
        : active
          ? "text-primary"
          : "text-muted-foreground";

  return (
    <li className="flex items-center justify-between gap-2 py-2 text-xs">
      <div className="flex min-w-0 items-center gap-2">
        <Icon className={cn("size-3.5 shrink-0", iconTone)} aria-hidden="true" />
        <span className="truncate font-medium text-foreground">{label}</span>
      </div>
      <span className="shrink-0 text-[11px] font-medium text-muted-foreground">{detail}</span>
    </li>
  );
}

function SocCommandCenterPage() {
  const queryClient = useQueryClient();
  const fetchOverview = useServerFn(getSocOverview);
  const fetchLiveRadar = useServerFn(getSocLiveRadar);
  const blockIpFn = useServerFn(blockSocIp);
  const toggleCfLevelFn = useServerFn(toggleCloudflareUnderAttack);

  const [livePaused, setLivePaused] = useState(false);
  const [blockingIp, setBlockingIp] = useState<string | null>(null);
  const [selectedTsSec, setSelectedTsSec] = useState<number | null>(null);

  const q = useQuery({
    queryKey: ["soc-overview"],
    queryFn: () => fetchOverview({}),
    refetchInterval: livePaused ? false : 15_000,
  });

  const liveQ = useQuery({
    queryKey: ["soc-live-radar"],
    queryFn: () => fetchLiveRadar({}),
    refetchInterval: livePaused ? false : 2_000,
    refetchIntervalInBackground: false,
  });

  const blockMut = useMutation({
    mutationFn: (payload: { ip: string; reason: string; syncCloudflare: boolean }) =>
      blockIpFn({
        data: {
          ip: payload.ip,
          reason: payload.reason,
          durationHours: 24,
          syncCloudflare: payload.syncCloudflare,
        },
      }),
    onSuccess: (r) => {
      setBlockingIp(null);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(
        `IP ${r.ip} diblokir 24 jam di origin${r.cloudflareSynced ? " & Cloudflare Edge" : ""}.${r.note}`,
      );
      void queryClient.invalidateQueries({ queryKey: ["soc-live-radar"] });
      void queryClient.invalidateQueries({ queryKey: ["soc-settings-blocks"] });
    },
    onError: () => {
      setBlockingIp(null);
      toast.error("Gagal memblokir IP.");
    },
  });

  const cfLevelMut = useMutation({
    mutationFn: (level: "medium" | "high" | "under_attack") =>
      toggleCfLevelFn({ data: { level } }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(`Cloudflare security_level diperbarui ke "${r.level}".`);
      void queryClient.invalidateQueries({ queryKey: ["soc-live-radar"] });
      void queryClient.invalidateQueries({ queryKey: ["soc-settings-blocks"] });
    },
  });

  if (q.isPending) return <AdminLoading label="Memuat postur keamanan Ebrystore & Teras..." />;
  if (q.isError) {
    return (
      <SocErrorState
        title="Gagal memuat ringkasan Command Center"
        description="Telemetri keamanan dari server tidak merespons. Coba muat ulang."
        onRetry={() => {
          void q.refetch();
          void liveQ.refetch();
        }}
      />
    );
  }
  const res = q.data;
  if (!res || res.forbidden) return null;

  const { kpis } = res;
  const live = liveQ.data && !liveQ.data.forbidden ? liveQ.data : null;
  const telemetry = live?.telemetry ?? null;
  const cf = live?.cloudflare ?? null;
  const runtime = live?.runtimeStatus ?? null;

  const series = telemetry?.series60s ?? [];
  const maxBar = Math.max(1, ...series.map((s) => s.total));
  const warnThreshold = telemetry?.thresholds.rpsWarn ?? 25;
  const critThreshold = telemetry?.thresholds.rpsCritical ?? 60;
  const showWarnLine = maxBar >= warnThreshold;
  const warnLinePct = Math.min(95, Math.round((warnThreshold / maxBar) * 100));

  const inspectedBar =
    series.find((b) => b.tsSec === selectedTsSec) ??
    (series.length > 0 ? series[series.length - 1] : null);

  const statusMeta =
    telemetry?.status === "UNDER_ATTACK"
      ? {
          label: "LONJAKAN / DDoS TERDETEKSI",
          pillClass: "border-destructive/45 bg-destructive/12 text-destructive",
          dotClass: "bg-destructive animate-pulse",
          borderClass: "border-destructive/45",
        }
      : telemetry?.status === "ELEVATED"
        ? {
            label: "TRAFIK MENINGKAT",
            pillClass:
              "border-warning/50 bg-warning/15 text-warning-foreground dark:text-warning",
            dotClass: "bg-warning",
            borderClass: "border-warning/50",
          }
        : {
            label: "TRAFIK NORMAL",
            pillClass:
              "border-primary/35 bg-primary/10 text-primary",
            dotClass: "bg-primary",
            borderClass: "border-border",
          };

  const isUnderAttackCf = cf?.securityLevel === "under_attack";
  const rpsLoadPct = Math.min(
    100,
    Math.round(((telemetry?.currentRps ?? 0) / Math.max(1, critThreshold)) * 100),
  );
  const maxDomainCount = Math.max(1, ...res.domainBreakdown.map((d) => d.count7d));
  const maxEndpointCount = Math.max(1, ...res.topEndpoints.map((e) => e.count));
  const maxIpCount = Math.max(1, ...res.topIps.map((i) => i.count));
  const burstLimit = telemetry?.thresholds.ipBurst10s ?? 80;

  return (
    <div className="space-y-6">
      {/* Banner AI Security Operations Analyst */}
      <section
        aria-label="AI Security Operations Analyst"
        className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <Bot className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <p className="font-display text-sm font-semibold text-foreground sm:text-base">
              AI Security Operations Analyst (Lintas 6 Domain)
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Skor postur {res.postureScore}/100 · {kpis.criticalHigh24h} sinyal critical/high (24j) · {kpis.openAlertsCount} alert terbuka. Jalankan audit menyeluruh seluruh sistem keamanan Ebrystore dengan AI SOC read-only.
            </p>
          </div>
        </div>
        <Button asChild className="min-h-10 shrink-0 gap-2 rounded-lg">
          <Link to={"/as/see/securityserv/ai-analyst" as never}>
            Buka AI SOC Analyst
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      </section>

      {/* ==================================================================== */}
      {/* 1. EXECUTIVE TRIAGE HERO (8-Col Live Radar + 4-Col Posture Gauge)    */}
      {/* ==================================================================== */}
      <div className="grid gap-5 xl:grid-cols-12">
        {/* Left: Real-Time Live Security & DDoS Radar */}
        <section
          aria-label="Real-Time Live Security dan DDoS Radar"
          className={cn(
            "flex flex-col rounded-xl border bg-card xl:col-span-8",
            statusMeta.borderClass,
          )}
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/80 px-5 py-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[11px] font-bold tracking-wide",
                    statusMeta.pillClass,
                  )}
                >
                  <span className={cn("size-2 rounded-full", statusMeta.dotClass)} aria-hidden="true" />
                  {statusMeta.label}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground tabular-nums">
                  <Radio className="size-3.5 text-primary" aria-hidden="true" />
                  {livePaused ? "Dijeda" : "Live 2 detik"}
                  {telemetry ? ` · ${formatClockWib(telemetry.capturedAt)} WIB` : ""}
                </span>
              </div>
              <h2 className="mt-2 font-display text-base font-semibold tracking-tight text-foreground sm:text-lg">
                Real-Time Security &amp; DDoS Radar
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setLivePaused((p) => !p)}
                className="soc-touch-target min-h-9 text-xs shadow-none"
              >
                {livePaused ? (
                  <>
                    <Play className="mr-1.5 size-3.5" aria-hidden="true" />
                    Lanjutkan
                  </>
                ) : (
                  <>
                    <Pause className="mr-1.5 size-3.5" aria-hidden="true" />
                    Jeda
                  </>
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  void liveQ.refetch();
                  void q.refetch();
                }}
                className="soc-touch-target min-h-9 text-xs shadow-none"
              >
                <RefreshCw
                  className={cn("mr-1.5 size-3.5", liveQ.isFetching && "animate-spin")}
                  aria-hidden="true"
                />
                Segarkan
              </Button>

              {cf?.configured ? (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      size="sm"
                      variant={isUnderAttackCf ? "default" : "destructive"}
                      disabled={cfLevelMut.isPending}
                      className="soc-touch-target min-h-9 text-xs"
                    >
                      <ShieldAlert className="mr-1.5 size-3.5" aria-hidden="true" />
                      {isUnderAttackCf ? "Matikan Under Attack" : "Under Attack Mode"}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {isUnderAttackCf
                          ? "Kembalikan Cloudflare ke Mode Medium?"
                          : "Aktifkan Cloudflare Under Attack Mode?"}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {isUnderAttackCf
                          ? "Zone ebrystore.my.id akan dikembalikan ke security_level = medium untuk trafik normal."
                          : "Seluruh pengunjung ebrystore.my.id akan menerima JS challenge Cloudflare sementara sebelum masuk ke server VPS untuk meredam serangan DDoS L7."}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Batal</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => cfLevelMut.mutate(isUnderAttackCf ? "medium" : "under_attack")}
                      >
                        {isUnderAttackCf ? "Kembalikan ke Medium" : "Aktifkan Under Attack"}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : (
                <Button asChild size="sm" variant="outline" className="soc-touch-target min-h-9 text-xs shadow-none">
                  <Link to={"/as/see/securityserv/rules" as never}>
                    <Cloud className="mr-1.5 size-3.5" aria-hidden="true" />
                    Kontrol Cloudflare
                  </Link>
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-1 flex-col gap-4 p-5">
            {/* Primary 4-Column Weighted Telemetry Strip */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-primary/25 bg-surface px-3.5 py-3">
                <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                  <span>RPS Saat Ini</span>
                  <span className="font-mono">Maks {critThreshold}</span>
                </div>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-foreground">
                  {telemetry ? telemetry.currentRps : "-"}
                  <span className="ml-1 text-xs font-normal text-muted-foreground">req/d</span>
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width] duration-300",
                      rpsLoadPct >= 80
                        ? "bg-destructive"
                        : rpsLoadPct >= 45
                          ? "bg-warning"
                          : "bg-primary",
                    )}
                    style={{ width: `${rpsLoadPct}%` }}
                  />
                </div>
              </div>

              <div className="rounded-lg border border-border bg-background px-3.5 py-3">
                <p className="text-[11px] font-medium text-muted-foreground">Puncak &amp; Total (60d)</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-foreground">
                  {telemetry ? telemetry.peakRps60s : "-"}
                  <span className="ml-1 text-xs font-normal text-muted-foreground">puncak</span>
                </p>
                <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                  Total {telemetry?.totalRequests60s ?? 0} request
                </p>
              </div>

              <div className="rounded-lg border border-border bg-background px-3.5 py-3">
                <p className="text-[11px] font-medium text-muted-foreground">429 &amp; Honeypot (60d)</p>
                <p
                  className={cn(
                    "mt-1 font-display text-2xl font-bold tabular-nums",
                    (telemetry?.rateLimited60s ?? 0) + (telemetry?.honeypot60s ?? 0) > 0
                      ? "text-destructive"
                      : "text-foreground",
                  )}
                >
                  {(telemetry?.rateLimited60s ?? 0) + (telemetry?.honeypot60s ?? 0)}
                </p>
                <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                  {telemetry?.rateLimited60s ?? 0}x 429 · {telemetry?.honeypot60s ?? 0} honeypot
                </p>
              </div>

              <div className="rounded-lg border border-border bg-background px-3.5 py-3">
                <p className="text-[11px] font-medium text-muted-foreground">IP Blokir &amp; Error</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-foreground">
                  {telemetry?.activeBlockedIpsCount ?? 0}
                  <span className="ml-1 text-xs font-normal text-muted-foreground">IP aktif</span>
                </p>
                <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                  401/403: {telemetry?.authErrors60s ?? 0} · 5xx: {telemetry?.serverErrors60s ?? 0}
                </p>
              </div>
            </div>

            {/* Interactive 60-Second Origin Traffic Timeline */}
            <div className="rounded-lg border border-border bg-background p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <Activity className="size-3.5 text-primary" aria-hidden="true" />
                  Timeline Trafik Origin (60 Detik Terakhir)
                </span>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2 rounded-xs bg-primary/75" aria-hidden="true" />
                    Normal
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2 rounded-xs bg-warning" aria-hidden="true" />
                    Campuran
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2 rounded-xs bg-destructive" aria-hidden="true" />
                    Anomali / Honeypot
                  </span>
                </div>
              </div>

              <div className="relative mt-3">
                <span className="pointer-events-none absolute right-0 top-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                  Skala maks: {maxBar} req/d
                </span>
                {showWarnLine ? (
                  <div
                    aria-hidden="true"
                    style={{ bottom: `${warnLinePct}%` }}
                    className="pointer-events-none absolute inset-x-0 border-t border-dashed border-warning/70"
                  />
                ) : null}

                <div
                  role="group"
                  aria-label={`Grafik trafik 60 detik terakhir. RPS saat ini ${telemetry?.currentRps ?? 0}, puncak ${telemetry?.peakRps60s ?? 0}. Pilih batang untuk detail detik.`}
                  className="flex h-32 items-end gap-[2px] border-b border-border/80 pb-1 pt-4"
                >
                  {series.map((bar) => {
                    const totalPct =
                      bar.total > 0 ? Math.max(8, Math.round((bar.total / maxBar) * 100)) : 4;
                    const anomRatio = bar.total > 0 ? Math.min(1, bar.anomalies / bar.total) : 0;
                    const hasThreat = bar.honeypot > 0 || bar.anomalies > 0;
                    const isSelected = inspectedBar?.tsSec === bar.tsSec;
                    return (
                      <button
                        key={bar.tsSec}
                        type="button"
                        onClick={() => setSelectedTsSec(bar.tsSec)}
                        onMouseEnter={() => setSelectedTsSec(bar.tsSec)}
                        aria-label={`${bar.label}: ${bar.total} request, ${bar.anomalies} anomali, ${bar.honeypot} honeypot`}
                        aria-pressed={isSelected}
                        className="soc-focus-ring group flex h-full flex-1 flex-col justify-end rounded-t-[2px] p-0"
                      >
                        <span
                          style={{ height: `${totalPct}%` }}
                          className={cn(
                            "block w-full rounded-t-[2px] transition-all duration-200",
                            bar.total === 0
                              ? "bg-muted/70"
                              : hasThreat && anomRatio >= 0.5
                                ? "bg-destructive"
                                : hasThreat
                                  ? "bg-warning"
                                  : "bg-primary/75 group-hover:bg-primary",
                            isSelected && "ring-1 ring-foreground/70",
                          )}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-3 font-mono text-[10.5px]">
                  <span>-60d</span>
                  <span>-30d</span>
                  <span>Sekarang</span>
                </div>
                {inspectedBar ? (
                  <p className="font-mono text-[11px] tabular-nums text-foreground">
                    {inspectedBar.label} · <strong>{inspectedBar.total}</strong> req ·{" "}
                    {inspectedBar.anomalies} anomali · {inspectedBar.honeypot} honeypot ·{" "}
                    {inspectedBar.blocked} blokir
                  </p>
                ) : null}
              </div>
            </div>

            {/* Cloudflare Edge Summary Footnote */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-surface/60 px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Cloud className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="font-semibold text-foreground">
                  Cloudflare Edge ({cf?.zoneName ?? "ebrystore.my.id"})
                </span>
                <SocStatusBadge
                  label={cf?.configured ? `Level: ${cf.securityLevel}` : "WAF & TLS Aktif"}
                  tone={isUnderAttackCf ? "danger" : "primary"}
                />
                <span className="text-[11px] text-muted-foreground">
                  TLS &ge; {cf?.minTlsVersion ?? "1.2"} · {cf?.customWafRulesCount ?? 3} WAF ·{" "}
                  {cf?.rateLimitRulesCount ?? 1} Rate Limit
                </span>
              </div>
              {cf?.configured ? (
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  12j: {cf.requests12h.toLocaleString("id-ID")} req ·{" "}
                  {cf.threats12h.toLocaleString("id-ID")} threats
                </span>
              ) : (
                <Link
                  to={"/as/see/securityserv/rules" as never}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  Konfigurasi Token Edge
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* Right: Security Posture Score & Defense Readiness */}
        <section
          aria-label="Skor Postur dan Kesiapan Pertahanan"
          className="flex flex-col rounded-xl border border-border bg-card xl:col-span-4"
        >
          <div className="flex items-center justify-between border-b border-border/80 px-5 py-4">
            <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
              Postur Keamanan
            </h2>
            <Link
              to={"/as/see/securityserv/database" as never}
              className="text-xs font-semibold text-primary hover:underline"
            >
              Audit DB
            </Link>
          </div>

          <div className="flex flex-1 flex-col justify-between gap-4 p-5">
            <div className="flex items-center gap-4">
              <PostureRing score={res.postureScore} />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-display text-sm font-semibold text-foreground">
                  {res.postureScore >= 85
                    ? "Postur Kuat"
                    : res.postureScore >= 65
                      ? "Perlu Perhatian"
                      : "Risiko Tinggi"}
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  RLS aktif pada{" "}
                  <strong className="tabular-nums text-foreground">
                    {kpis.rlsTablesCovered}/{kpis.rlsTablesTotal}
                  </strong>{" "}
                  tabel public &amp; 11 bucket privat.
                </p>
                {runtime?.freezeRegistration ? (
                  <SocStatusBadge label="LOCKDOWN: Registrasi Dibekukan" tone="danger" />
                ) : null}
              </div>
            </div>

            {/* 3 Clickable Executive Counters */}
            <div className="grid grid-cols-3 gap-2">
              <Link
                to={"/as/see/securityserv/events" as never}
                className="soc-focus-ring rounded-lg border border-border bg-background px-2.5 py-2.5 transition-colors hover:border-primary/40"
              >
                <p className="text-[10.5px] font-medium text-muted-foreground">Event 24j</p>
                <p
                  className={cn(
                    "mt-0.5 font-display text-lg font-bold tabular-nums",
                    kpis.criticalHigh24h > 0 ? "text-destructive" : "text-foreground",
                  )}
                >
                  {kpis.totalEvents24h}
                </p>
                <p className="truncate text-[10px] text-muted-foreground">
                  {kpis.criticalHigh24h} crit/high
                </p>
              </Link>
              <Link
                to={"/as/see/securityserv/alerts" as never}
                className="soc-focus-ring rounded-lg border border-border bg-background px-2.5 py-2.5 transition-colors hover:border-primary/40"
              >
                <p className="text-[10.5px] font-medium text-muted-foreground">Alert Aktif</p>
                <p
                  className={cn(
                    "mt-0.5 font-display text-lg font-bold tabular-nums",
                    kpis.openAlertsCount > 0 ? "text-destructive" : "text-primary",
                  )}
                >
                  {kpis.openAlertsCount}
                </p>
                <p className="truncate text-[10px] text-muted-foreground">Antrean triage</p>
              </Link>
              <Link
                to={"/as/see/securityserv/commerce" as never}
                className="soc-focus-ring rounded-lg border border-border bg-background px-2.5 py-2.5 transition-colors hover:border-primary/40"
              >
                <p className="text-[10.5px] font-medium text-muted-foreground">Webhook 7h</p>
                <p
                  className={cn(
                    "mt-0.5 font-display text-lg font-bold tabular-nums",
                    kpis.webhookFailures7d > 0
                      ? "text-warning-foreground dark:text-warning"
                      : "text-foreground",
                  )}
                >
                  {kpis.webhookFailures7d}
                </p>
                <p className="truncate text-[10px] text-muted-foreground">Gagal / tolak</p>
              </Link>
            </div>

            {/* Defense Readiness Checklist */}
            <div className="border-t border-border/80 pt-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Lapisan Pertahanan Aktif
                </h3>
                <Link
                  to={"/as/see/securityserv/rules" as never}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  Atur
                </Link>
              </div>
              <ul className="mt-1 divide-y divide-border/60">
                <ReadinessRow
                  label="Turnstile Fail-Closed"
                  detail={runtime?.turnstileEnforced ? "Aktif" : "Belum env"}
                  active={Boolean(runtime?.turnstileEnforced)}
                  tone={runtime?.turnstileEnforced ? "primary" : "warning"}
                />
                <ReadinessRow
                  label="HIBP Password Guard"
                  detail={runtime?.hibpEnabled ? "Aktif" : "Nonaktif"}
                  active={Boolean(runtime?.hibpEnabled)}
                />
                <ReadinessRow
                  label="Honeypot Scanner Trap"
                  detail={
                    runtime?.honeypotAutoBlock
                      ? "Auto-Block 24j"
                      : runtime?.honeypotEnabled
                        ? "Monitor"
                        : "Nonaktif"
                  }
                  active={Boolean(runtime?.honeypotEnabled)}
                />
                <ReadinessRow
                  label="Telegram Alerting"
                  detail={
                    runtime?.telegramTokenReady && runtime.telegramAlertsEnabled
                      ? "Aktif"
                      : runtime?.telegramTokenReady
                        ? "Siap"
                        : "Belum env"
                  }
                  active={Boolean(runtime?.telegramTokenReady && runtime.telegramAlertsEnabled)}
                />
                <ReadinessRow
                  label="Teras Moderasi"
                  detail={`${kpis.terasReportsOpen} laporan · ${kpis.terasSanctionsActive} sanksi`}
                  active={kpis.terasReportsOpen === 0}
                  tone={kpis.terasReportsOpen > 0 ? "warning" : "primary"}
                />
              </ul>
              <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2.5 text-[11px]">
                <span className="truncate font-mono text-muted-foreground">
                  RFC 9116 security.txt
                </span>
                <a
                  href="/.well-known/security.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  Lihat <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* ==================================================================== */}
      {/* 2. LIVE OPERATIONS SPLIT (Attack Feed + Top Active IPs 10s)          */}
      {/* ==================================================================== */}
      <div className="grid gap-5 lg:grid-cols-2">
        <SocSectionCard
          title="Live Attack & Scanner Feed"
          description="Deteksi lonjakan DDoS, jebakan Honeypot, dan penolakan IP terblokir di memori server."
          action={
            <span className="rounded-md border border-border bg-muted/60 px-2 py-1 font-mono text-[11px] tabular-nums text-muted-foreground">
              {telemetry?.liveTicker.length ?? 0} event
            </span>
          }
        >
          {!telemetry || telemetry.liveTicker.length === 0 ? (
            <SocEmptyState
              title="Belum ada serangan aktif di memori"
              description="Server belum mendeteksi lonjakan DDoS, scanner Honeypot, atau penolakan IP terblokir sejak proses dimulai."
            />
          ) : (
            <ul className="max-h-72 divide-y divide-border overflow-y-auto pr-1 text-xs">
              {telemetry.liveTicker.slice(0, 12).map((ev) => (
                <li key={ev.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SocSeverityBadge severity={ev.severity} />
                      <span className="font-mono text-[11px] font-semibold text-foreground">
                        {ev.kind}
                      </span>
                    </div>
                    <span className="font-mono text-[10.5px] tabular-nums text-muted-foreground">
                      {formatClockWib(ev.ts)} WIB
                    </span>
                  </div>
                  <p className="mt-1 leading-snug text-foreground">{ev.detail}</p>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                    {ev.ip} · {ev.path}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </SocSectionCard>

        <SocSectionCard
          title="IP Paling Aktif (10 Detik Terakhir)"
          description="Bandingkan laju request terhadap ambang burst per IP dengan aksi blokir 1 klik."
          action={
            <span className="rounded-md border border-border bg-muted/60 px-2 py-1 font-mono text-[11px] tabular-nums text-muted-foreground">
              Ambang: {burstLimit}/10d
            </span>
          }
        >
          {!telemetry || telemetry.topActiveIps10s.length === 0 ? (
            <SocEmptyState
              title="Belum ada aktivitas IP eksternal"
              description="Trafik eksternal pada jendela 10 detik terakhir sedang tenang."
            />
          ) : (
            <ul className="max-h-72 divide-y divide-border overflow-y-auto pr-1 text-xs">
              {telemetry.topActiveIps10s.map((item) => {
                const canBlock = !item.isBlocked && !LOOPBACK_SET.has(item.ip.toLowerCase());
                const burstPct = Math.min(100, Math.round((item.requests10s / Math.max(1, burstLimit)) * 100));
                return (
                  <li key={item.ip} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-foreground">
                          {item.ip}
                        </span>
                        {item.suspicious ? (
                          <SocStatusBadge label="Mencurigakan" tone="danger" />
                        ) : null}
                        {item.isBlocked ? (
                          <SocStatusBadge label="Diblokir" tone="danger" />
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                        {item.requests10s} req/10d
                        {item.honeypot > 0 ? ` · ${item.honeypot} honeypot` : ""}
                        {item.rateLimited > 0 ? ` · ${item.rateLimited}x 429` : ""} · {item.lastPath}
                      </p>
                      <div className="mt-1.5 h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            "h-full rounded-full",
                            item.suspicious || burstPct >= 80 ? "bg-destructive" : "bg-primary/70",
                          )}
                          style={{ width: `${Math.max(4, burstPct)}%` }}
                        />
                      </div>
                    </div>
                    {canBlock ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={blockMut.isPending && blockingIp === item.ip}
                        onClick={() => {
                          setBlockingIp(item.ip);
                          blockMut.mutate({
                            ip: item.ip,
                            reason:
                              item.honeypot > 0
                                ? `Honeypot probe (${item.lastPath})`
                                : `Burst ${item.requests10s} req/10d di ${item.lastPath}`,
                            syncCloudflare: Boolean(cf?.configured),
                          });
                        }}
                        className="soc-touch-target min-h-9 shrink-0 border-destructive/35 px-2.5 text-[11px] font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Ban className="mr-1 size-3.5" aria-hidden="true" />
                        Blokir 24j
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </SocSectionCard>
      </div>

      {/* ==================================================================== */}
      {/* 3. INTERACTIVE DOMAIN DISTRIBUTION + ACTIVE ALERTS QUEUE             */}
      {/* ==================================================================== */}
      <div className="grid gap-5 lg:grid-cols-12">
        <SocSectionCard
          title="Distribusi Sinyal per Domain (7 Hari)"
          description="Pilih domain untuk menelusuri detail telemetri di masing-masing modul."
          className="lg:col-span-7"
          action={
            <Link
              to={"/as/see/securityserv/owasp" as never}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              Matriks OWASP
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          }
        >
          <div className="grid gap-2.5 sm:grid-cols-2">
            {res.domainBreakdown.map((d) => {
              const targetRoute = DOMAIN_ROUTE_MAP[d.domain] ?? "/as/see/securityserv/events";
              const barPct = d.count7d > 0 ? Math.max(8, Math.round((d.count7d / maxDomainCount) * 100)) : 0;
              return (
                <Link
                  key={d.domain}
                  to={targetRoute as never}
                  className="soc-focus-ring group rounded-lg border border-border bg-background p-3.5 transition-colors hover:border-primary/45 hover:bg-surface/70"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-foreground group-hover:text-primary">
                      {d.domain}
                    </span>
                    <span className="font-display text-lg font-bold tabular-nums text-foreground">
                      {d.count7d}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary/80 transition-[width] duration-300"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    Buka modul inspeksi
                  </p>
                </Link>
              );
            })}
          </div>
        </SocSectionCard>

        <SocSectionCard
          title="Antrean Alert Aktif"
          description="Insiden tereskalasi yang membutuhkan tindak lanjut triage."
          className="lg:col-span-5"
          action={
            <Link
              to={"/as/see/securityserv/alerts" as never}
              className="text-xs font-semibold text-primary hover:underline"
            >
              Kelola Semua
            </Link>
          }
        >
          {res.openAlerts.length === 0 ? (
            <SocEmptyState
              title="Tidak ada alert terbuka"
              description="Seluruh aturan korelasi keamanan berada pada kondisi normal saat ini."
            />
          ) : (
            <ul className="space-y-2.5 text-xs">
              {res.openAlerts.slice(0, 6).map((a) => (
                <li
                  key={a.id}
                  className={cn(
                    "rounded-lg border border-border bg-background p-3",
                    (a.severity === "CRITICAL" || a.severity === "HIGH") &&
                      "border-l-2 border-l-destructive",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <SocSeverityBadge severity={a.severity} />
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
                      {a.trigger_count}x
                    </span>
                  </div>
                  <p className="mt-1.5 font-semibold text-foreground">{a.title}</p>
                  <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                    {formatSocWib(a.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </SocSectionCard>
      </div>

      {/* ==================================================================== */}
      {/* 4. TOP ENDPOINTS & TOP SOURCE IPS (24 JAM)                           */}
      {/* ==================================================================== */}
      <div className="grid gap-5 lg:grid-cols-2">
        <SocSectionCard title="Top Endpoint Terdampak (24 Jam)">
          {res.topEndpoints.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Belum ada anomali endpoint tercatat dalam 24 jam terakhir.
            </p>
          ) : (
            <ul className="space-y-2.5 text-xs">
              {res.topEndpoints.map((ep) => {
                const pct = Math.max(6, Math.round((ep.count / maxEndpointCount) * 100));
                return (
                  <li key={ep.endpoint} className="space-y-1">
                    <div className="flex items-center justify-between gap-3">
                      <span className="truncate font-mono text-foreground">{ep.endpoint}</span>
                      <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-warning-foreground dark:text-warning">
                        {ep.count}x
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-warning/85" style={{ width: `${pct}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SocSectionCard>

        <SocSectionCard title="Top Sumber IP (24 Jam)">
          {res.topIps.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Belum ada IP anomali tercatat dalam 24 jam terakhir.
            </p>
          ) : (
            <ul className="space-y-2.5 text-xs">
              {res.topIps.map((item) => {
                const pct = Math.max(6, Math.round((item.count / maxIpCount) * 100));
                return (
                  <li key={item.ip} className="space-y-1">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono font-medium text-foreground">{item.ip}</span>
                      <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-foreground">
                        {item.count}x
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary/70" style={{ width: `${pct}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SocSectionCard>
      </div>

      {/* ==================================================================== */}
      {/* 5. PRIORITY EVENTS TABLE (Responsive Container-Query Stack)          */}
      {/* ==================================================================== */}
      <SocSectionCard
        headingId="soc-priority-events-heading"
        title="Event Prioritas Terbaru (24 Jam)"
        description="Event MEDIUM, HIGH, dan CRITICAL terbaru dari seluruh portal dan API."
        bodyClassName="p-0"
        action={
          <Link
            to={"/as/see/securityserv/events" as never}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            Buka Stream Lengkap
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        }
      >
        {res.recentCritical.length === 0 ? (
          <div className="p-5">
            <SocEmptyState
              title="Tidak ada event MEDIUM/HIGH/CRITICAL dalam 24 jam"
              description="Seluruh portal dan domain berjalan tenang dalam 24 jam terakhir."
            />
          </div>
        ) : (
          <SocTableRegion
            labelledBy="soc-priority-events-heading"
            className="rounded-none rounded-b-xl border-0"
          >
            <table className="soc-responsive-stack text-left text-xs">
              <caption className="sr-only">
                Daftar event keamanan prioritas terbaru dalam 24 jam terakhir
              </caption>
              <thead className="border-b border-border bg-muted/50 text-muted-foreground">
                <tr>
                  <th scope="col" className="bg-muted/50 px-5 py-3 font-semibold">
                    Severity
                  </th>
                  <th scope="col" className="bg-muted/50 px-4 py-3 font-semibold">
                    Event &amp; Endpoint
                  </th>
                  <th scope="col" className="bg-muted/50 px-4 py-3 font-semibold">
                    IP
                  </th>
                  <th scope="col" className="bg-muted/50 px-4 py-3 text-right font-semibold">
                    Hit
                  </th>
                  <th scope="col" className="bg-muted/50 px-5 py-3 text-right font-semibold">
                    Waktu (WIB)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {res.recentCritical.map((e) => (
                  <tr key={e.id} className="transition-colors hover:bg-muted/30">
                    <td data-label="Severity" className="px-5 py-3">
                      <SocSeverityBadge severity={e.severity} />
                    </td>
                    <td data-label="Event" className="px-4 py-3">
                      <p className="font-semibold text-foreground">{e.event_type}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">{e.endpoint}</p>
                    </td>
                    <td data-label="IP" className="px-4 py-3 font-mono text-muted-foreground">
                      {e.ip_address || "-"}
                    </td>
                    <td
                      data-label="Hit"
                      className="px-4 py-3 text-right font-semibold tabular-nums text-foreground"
                    >
                      {e.occurrence_count}
                    </td>
                    <td
                      data-label="Waktu (WIB)"
                      className="px-5 py-3 text-right tabular-nums text-muted-foreground"
                    >
                      {formatSocWib(e.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SocTableRegion>
        )}
      </SocSectionCard>
    </div>
  );
}
