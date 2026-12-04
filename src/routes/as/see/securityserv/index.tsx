import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  ArrowRight,
  Ban,
  Cloud,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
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
  SocSeverityBadge,
  SocStatStrip,
  SocStatusBadge,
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

function SocCommandCenterPage() {
  const queryClient = useQueryClient();
  const fetchOverview = useServerFn(getSocOverview);
  const fetchLiveRadar = useServerFn(getSocLiveRadar);
  const blockIpFn = useServerFn(blockSocIp);
  const toggleCfLevelFn = useServerFn(toggleCloudflareUnderAttack);

  const [livePaused, setLivePaused] = useState(false);
  const [blockingIp, setBlockingIp] = useState<string | null>(null);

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
  const res = q.data;
  if (!res || res.forbidden) return null;

  const { kpis } = res;
  const live = liveQ.data && !liveQ.data.forbidden ? liveQ.data : null;
  const telemetry = live?.telemetry ?? null;
  const cf = live?.cloudflare ?? null;
  const runtime = live?.runtimeStatus ?? null;

  const maxBar = Math.max(
    1,
    ...(telemetry?.series60s.map((s) => s.total) ?? [1]),
  );

  const statusMeta =
    telemetry?.status === "UNDER_ATTACK"
      ? {
          label: "TERDETEKSI LONJAKAN / DDoS",
          pillClass: "border-destructive/40 bg-destructive/10 text-destructive",
          dotClass: "bg-destructive animate-pulse",
        }
      : telemetry?.status === "ELEVATED"
        ? {
            label: "TRAFIK MENINGKAT",
            pillClass: "border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning",
            dotClass: "bg-warning",
          }
        : {
            label: "TRAFIK NORMAL",
            pillClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
            dotClass: "bg-emerald-500",
          };

  const isUnderAttackCf = cf?.securityLevel === "under_attack";

  return (
    <div className="space-y-6">
      {/* ==================================================================== */}
      {/* 1. REAL-TIME LIVE SECURITY & DDOS RADAR                              */}
      {/* ==================================================================== */}
      <section
        aria-label="Real-Time Live Security dan DDoS Radar"
        className="rounded-xl border border-border bg-card p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide",
                  statusMeta.pillClass,
                )}
              >
                <span className={cn("size-2 rounded-full", statusMeta.dotClass)} aria-hidden="true" />
                {statusMeta.label}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                <Radio className="size-3.5 text-primary" aria-hidden="true" />
                {livePaused ? "Dijeda" : "Live 2 detik"}
                {telemetry ? ` · ${formatClockWib(telemetry.capturedAt)} WIB` : ""}
              </span>
            </div>
            <h2 className="mt-2 font-display text-base font-semibold text-foreground sm:text-lg">
              Real-Time Live Security &amp; DDoS Radar
            </h2>
            <p className="text-xs text-muted-foreground">
              Pantau RPS 60 detik terakhir, lonjakan burst per-IP, jebakan Honeypot, dan status Cloudflare Edge secara langsung.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setLivePaused((p) => !p)}
              className="min-h-9 text-xs"
            >
              {livePaused ? (
                <>
                  <Play className="mr-1.5 size-3.5" aria-hidden="true" />
                  Lanjutkan Live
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
              className="min-h-9 text-xs"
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
                    className="min-h-9 text-xs"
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
              <Button asChild size="sm" variant="outline" className="min-h-9 text-xs">
                <Link to={"/as/see/securityserv/rules" as never}>
                  <Cloud className="mr-1.5 size-3.5" aria-hidden="true" />
                  Kontrol Cloudflare &amp; Rules
                </Link>
              </Button>
            )}
          </div>
        </div>

        {/* Metrik Live 60 Detik */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-border bg-background px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">RPS Saat Ini</p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground">
              {telemetry ? telemetry.currentRps : "-"}
              <span className="ml-1 text-xs font-normal text-muted-foreground">req/d</span>
            </p>
            <p className="text-[10.5px] text-muted-foreground">
              Ambang kritis: {telemetry?.thresholds.rpsCritical ?? 60}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">Puncak 60 Detik</p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground">
              {telemetry ? telemetry.peakRps60s : "-"}
            </p>
            <p className="text-[10.5px] text-muted-foreground">
              Total: {telemetry?.totalRequests60s ?? 0} req
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">Rate Limit 429</p>
            <p
              className={cn(
                "mt-1 font-display text-xl font-bold tabular-nums",
                (telemetry?.rateLimited60s ?? 0) > 0 ? "text-destructive" : "text-foreground",
              )}
            >
              {telemetry?.rateLimited60s ?? 0}
            </p>
            <p className="text-[10.5px] text-muted-foreground">60 detik terakhir</p>
          </div>
          <div className="rounded-lg border border-border bg-background px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">Honeypot Trap</p>
            <p
              className={cn(
                "mt-1 font-display text-xl font-bold tabular-nums",
                (telemetry?.honeypot60s ?? 0) > 0 ? "text-destructive" : "text-foreground",
              )}
            >
              {telemetry?.honeypot60s ?? 0}
            </p>
            <p className="text-[10.5px] text-muted-foreground">
              {runtime?.honeypotEnabled ? "Aktif (/.env, wp-login)" : "Nonaktif"}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">401 / 403 / 5xx</p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground">
              {(telemetry?.authErrors60s ?? 0) + (telemetry?.serverErrors60s ?? 0)}
            </p>
            <p className="text-[10.5px] text-muted-foreground">
              5xx: {telemetry?.serverErrors60s ?? 0}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">IP Diblokir Aktif</p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground">
              {telemetry?.activeBlockedIpsCount ?? 0}
            </p>
            <p className="text-[10.5px] text-muted-foreground">
              Ditolak 60d: {telemetry?.blocked60s ?? 0}
            </p>
          </div>
        </div>

        {/* Grafik Live 60 Detik RPS & Anomali */}
        <div className="mt-4 rounded-lg border border-border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <Activity className="size-3.5 text-primary" aria-hidden="true" />
              Timeline Trafik Origin (60 Detik Terakhir)
            </span>
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-xs bg-primary/70" aria-hidden="true" />
                Normal
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-xs bg-destructive" aria-hidden="true" />
                Anomali / 429 / Honeypot
              </span>
            </div>
          </div>

          <div
            role="img"
            aria-label={`Grafik trafik 60 detik terakhir. RPS saat ini ${telemetry?.currentRps ?? 0}, puncak ${telemetry?.peakRps60s ?? 0}.`}
            className="mt-3 flex h-28 items-end gap-[2px] border-b border-border/70 pb-1"
          >
            {(telemetry?.series60s ?? []).map((bar) => {
              const totalPct = bar.total > 0 ? Math.max(8, Math.round((bar.total / maxBar) * 100)) : 3;
              const anomRatio = bar.total > 0 ? Math.min(1, bar.anomalies / bar.total) : 0;
              const hasThreat = bar.honeypot > 0 || bar.anomalies > 0;
              return (
                <div
                  key={bar.tsSec}
                  title={`${bar.label} · ${bar.total} req (${bar.anomalies} anomali, ${bar.honeypot} honeypot, ${bar.blocked} blokir)`}
                  className="group relative flex h-full flex-1 flex-col justify-end"
                >
                  <div
                    style={{ height: `${totalPct}%` }}
                    className={cn(
                      "w-full overflow-hidden rounded-t-[2px] transition-all duration-300",
                      bar.total === 0
                        ? "bg-muted/60"
                        : hasThreat && anomRatio >= 0.5
                          ? "bg-destructive"
                          : hasThreat
                            ? "bg-warning"
                            : "bg-primary/75 group-hover:bg-primary",
                    )}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
            <span>-60 detik</span>
            <span>-30 detik</span>
            <span>Sekarang</span>
          </div>
        </div>

        {/* Status Lapisan Proteksi Cloudflare & Paket Gratis Cepat */}
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <div className="rounded-lg border border-border bg-background p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Cloud className="size-4 text-primary" aria-hidden="true" />
                Cloudflare Edge Shield ({cf?.zoneName ?? "ebrystore.my.id"})
              </span>
              <SocStatusBadge
                label={cf?.configured ? `Level: ${cf.securityLevel}` : "WAF & TLS Aktif"}
                tone={isUnderAttackCf ? "danger" : "primary"}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2 text-[11px]">
              <SocStatusBadge label={`TLS >= ${cf?.minTlsVersion ?? "1.2"}`} tone="neutral" />
              <SocStatusBadge label={`${cf?.customWafRulesCount ?? 3} Custom WAF`} tone="neutral" />
              <SocStatusBadge label={`${cf?.rateLimitRulesCount ?? 1} Edge Rate Limit`} tone="neutral" />
              <SocStatusBadge
                label={runtime?.turnstileEnforced ? "Turnstile Fail-Closed Aktif" : "Turnstile: Tambah Secret Env"}
                tone={runtime?.turnstileEnforced ? "primary" : "warning"}
              />
              <SocStatusBadge
                label={runtime?.hibpEnabled ? "HIBP Password Guard Aktif" : "HIBP Nonaktif"}
                tone={runtime?.hibpEnabled ? "primary" : "neutral"}
              />
              {runtime?.freezeRegistration ? (
                <SocStatusBadge label="LOCKDOWN: Registrasi Dibekukan" tone="danger" />
              ) : null}
            </div>
            {cf?.configured ? (
              <p className="mt-2 text-[11px] text-muted-foreground tabular-nums">
                12 jam terakhir di Edge: <strong>{cf.requests12h.toLocaleString("id-ID")}</strong> req ·{" "}
                <strong>{cf.cached12h.toLocaleString("id-ID")}</strong> cached ·{" "}
                <strong>{cf.threats12h.toLocaleString("id-ID")}</strong> threats.
              </p>
            ) : (
              <p className="mt-2 text-[11px] text-muted-foreground">
                Tambahkan <code>CLOUDFLARE_API_TOKEN</code> di <code>/srv/ebrystore/app/.env</code> untuk metrik Edge 12 jam &amp; tombol 1-klik Under Attack Mode.
              </p>
            )}
          </div>

          <div className="rounded-lg border border-border bg-background p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                Status Alert &amp; Pengungkapan Kerentanan
              </span>
              <Link
                to={"/as/see/securityserv/rules" as never}
                className="text-[11px] font-semibold text-primary hover:underline"
              >
                Kelola di Rules
              </Link>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2 text-[11px]">
              <SocStatusBadge
                label={
                  runtime?.telegramTokenReady && runtime.telegramAlertsEnabled
                    ? "Telegram Alert Aktif"
                    : runtime?.telegramTokenReady
                      ? "Telegram Siap (Nonaktif)"
                      : "Telegram: Tambah Bot Token Env"
                }
                tone={
                  runtime?.telegramTokenReady && runtime.telegramAlertsEnabled ? "primary" : "neutral"
                }
              />
              <SocStatusBadge
                label={runtime?.honeypotAutoBlock ? "Honeypot Auto-Block 24j" : "Honeypot Monitor Only"}
                tone={runtime?.honeypotAutoBlock ? "warning" : "neutral"}
              />
              <a
                href="/.well-known/security.txt"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
              >
                /.well-known/security.txt
              </a>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Widget Turnstile: <code className="font-mono">{runtime?.turnstileSiteKey ?? "-"}</code> ·{" "}
              Proteksi /auth, /as/feb/auth/admin, /see/masuk.
            </p>
          </div>
        </div>

        {/* Live Ticker Serangan & Top Active IP 10 Detik dengan 1-Klik Blokir */}
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-border bg-background p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Live Attack &amp; Scanner Feed
              </h3>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {telemetry?.liveTicker.length ?? 0} event di memori
              </span>
            </div>
            {!telemetry || telemetry.liveTicker.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Belum ada lonjakan DDoS, scanner Honeypot, atau penolakan IP terblokir sejak server menyala.
              </p>
            ) : (
              <ul className="mt-3 max-h-64 divide-y divide-border overflow-y-auto text-xs">
                {telemetry.liveTicker.slice(0, 12).map((ev) => (
                  <li key={ev.id} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <SocSeverityBadge severity={ev.severity} />
                        <span className="font-mono text-[11px] font-semibold text-foreground">
                          {ev.kind}
                        </span>
                      </div>
                      <span className="font-mono text-[10.5px] text-muted-foreground">
                        {formatClockWib(ev.ts)}
                      </span>
                    </div>
                    <p className="mt-1 text-foreground">{ev.detail}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                      IP: {ev.ip} · {ev.path}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-border bg-background p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                IP Paling Aktif (10 Detik Terakhir)
              </h3>
              <span className="text-[11px] text-muted-foreground">
                Ambang burst: {telemetry?.thresholds.ipBurst10s ?? 80}/10d
              </span>
            </div>
            {!telemetry || telemetry.topActiveIps10s.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Belum ada aktivitas IP eksternal pada jendela 10 detik terakhir.
              </p>
            ) : (
              <ul className="mt-3 max-h-64 divide-y divide-border overflow-y-auto text-xs">
                {telemetry.topActiveIps10s.map((item) => {
                  const canBlock = !item.isBlocked && !LOOPBACK_SET.has(item.ip.toLowerCase());
                  return (
                    <li key={item.ip} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold text-foreground">{item.ip}</span>
                          {item.suspicious ? (
                            <SocStatusBadge label="Mencurigakan" tone="danger" />
                          ) : null}
                          {item.isBlocked ? (
                            <SocStatusBadge label="Diblokir" tone="danger" />
                          ) : null}
                        </div>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {item.requests10s} req/10d
                          {item.honeypot > 0 ? ` · ${item.honeypot} honeypot` : ""}
                          {item.rateLimited > 0 ? ` · ${item.rateLimited}x 429` : ""} · {item.lastPath}
                        </p>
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
                              reason: item.honeypot > 0
                                ? `Honeypot probe (${item.lastPath})`
                                : `Burst ${item.requests10s} req/10d di ${item.lastPath}`,
                              syncCloudflare: Boolean(cf?.configured),
                            });
                          }}
                          className="h-8 shrink-0 px-2.5 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Ban className="mr-1 size-3" aria-hidden="true" />
                          Blokir 24j
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 2. KPI POSTUR KEAMANAN 24 JAM & 7 HARI                               */}
      {/* ==================================================================== */}
      <SocStatStrip
        items={[
          {
            label: "Skor Postur Keamanan",
            value: `${res.postureScore}/100`,
            tone: res.postureScore >= 85 ? "primary" : res.postureScore >= 65 ? "warning" : "danger",
            hint: `RLS ${kpis.rlsTablesCovered}/${kpis.rlsTablesTotal} tabel`,
          },
          {
            label: "Event 24 Jam",
            value: kpis.totalEvents24h,
            hint: `${kpis.criticalHigh24h} CRITICAL/HIGH`,
            tone: kpis.criticalHigh24h > 0 ? "danger" : "default",
          },
          {
            label: "Alert Terbuka",
            value: kpis.openAlertsCount,
            tone: kpis.openAlertsCount > 0 ? "danger" : "primary",
            hint: "Realtime Postgres listener aktif",
          },
          {
            label: "Gagal Webhook (7h)",
            value: kpis.webhookFailures7d,
            tone: kpis.webhookFailures7d > 0 ? "warning" : "default",
            hint: "SennPayy, ShopeePay, SumoPod",
          },
          {
            label: "Laporan & Sanksi Teras",
            value: `${kpis.terasReportsOpen} / ${kpis.terasSanctionsActive}`,
            hint: "Laporan terbuka / sanksi aktif",
          },
        ]}
      />

      {/* Peta Sinyal 5 Domain Arsitektur */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-card p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-foreground">
                Distribusi Sinyal Keamanan per Domain (7 Hari)
              </h2>
              <p className="text-xs text-muted-foreground">
                Konsolidasi telemetri seluruh permukaan Ebrystore, Teras, Studio Promosi, dan MCP/Cron.
              </p>
            </div>
            <Link
              to={"/as/see/securityserv/owasp" as never}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              Matriks OWASP <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {res.domainBreakdown.map((d) => (
              <div
                key={d.domain}
                className="flex items-center justify-between rounded-lg border border-border bg-background px-3.5 py-3"
              >
                <span className="text-sm font-medium text-foreground">{d.domain}</span>
                <span className="font-display text-lg font-bold tabular-nums text-foreground">
                  {d.count7d}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Alert Terbuka */}
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-foreground">Alert Aktif</h2>
            <Link to={"/as/see/securityserv/alerts" as never} className="text-xs font-semibold text-primary hover:underline">
              Lihat semua
            </Link>
          </div>
          {res.openAlerts.length === 0 ? (
            <p className="mt-4 text-xs text-muted-foreground">
              Tidak ada alert keamanan terbuka saat ini.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.openAlerts.slice(0, 6).map((a) => (
                <li key={a.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <SocSeverityBadge severity={a.severity} />
                    <span className="tabular-nums text-muted-foreground">{a.trigger_count}x</span>
                  </div>
                  <p className="mt-1 font-medium text-foreground">{a.title}</p>
                  <p className="mt-0.5 text-muted-foreground">{formatSocWib(a.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Top Endpoint & Top IP Penyerang (24 Jam) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Top Endpoint Terdampak (24 Jam)
          </h2>
          {res.topEndpoints.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">Belum ada anomali endpoint dalam 24 jam.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.topEndpoints.map((ep) => (
                <li key={ep.endpoint} className="flex items-center justify-between gap-3 py-2">
                  <span className="truncate font-mono text-foreground">{ep.endpoint}</span>
                  <SocStatusBadge label={`${ep.count}x`} tone="warning" />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Top Sumber IP (24 Jam)
          </h2>
          {res.topIps.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">Belum ada IP terdeteksi dalam 24 jam.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.topIps.map((item) => (
                <li key={item.ip} className="flex items-center justify-between gap-3 py-2">
                  <span className="font-mono text-foreground">{item.ip}</span>
                  <SocStatusBadge label={`${item.count}x`} tone="neutral" />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Event Prioritas Terbaru */}
      <section className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-foreground">
            Event Prioritas Terbaru (24 Jam)
          </h2>
          <Link to={"/as/see/securityserv/events" as never} className="text-xs font-semibold text-primary hover:underline">
            Buka Stream Lengkap
          </Link>
        </div>
        {res.recentCritical.length === 0 ? (
          <div className="p-5">
            <SocEmptyState
              title="Tidak ada event MEDIUM/HIGH/CRITICAL dalam 24 jam"
              description="Seluruh portal dan domain berjalan tenang dalam 24 jam terakhir."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Severity</th>
                  <th className="px-4 py-2.5 font-medium">Event &amp; Endpoint</th>
                  <th className="px-4 py-2.5 font-medium">IP</th>
                  <th className="px-4 py-2.5 font-medium text-right">Hit</th>
                  <th className="px-4 py-2.5 font-medium text-right">Waktu (WIB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {res.recentCritical.map((e) => (
                  <tr key={e.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5">
                      <SocSeverityBadge severity={e.severity} />
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-foreground">{e.event_type}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">{e.endpoint}</p>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-muted-foreground">{e.ip_address || "-"}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{e.occurrence_count}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                      {formatSocWib(e.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
