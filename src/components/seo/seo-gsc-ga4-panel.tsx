import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  CheckCircle2,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Send,
  TrendingUp,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyWell, StatusPill } from "@/components/growth/primitives";
import {
  connectSeoAdsToolkit,
  fetchGoogleAnalyticsReport,
  fetchGoogleSearchConsoleReport,
  inspectUrlInGoogleSearchConsole,
  listGoogleSearchConsoleSites,
  submitSitemapToGoogleSearchConsole,
} from "@/lib/seo-ads-composio.functions";
import { safeExternalHref } from "@/lib/utils";

type ToolkitStatusMap = Record<string, { status: string; accountId: string | null }>;

export function GoogleSearchConsolePanel({
  composioConfigured,
  toolkits,
  siteOrigin,
  onOptimizeKeyword,
  onRefreshHub,
}: {
  composioConfigured: boolean;
  toolkits: ToolkitStatusMap;
  siteOrigin: string;
  onOptimizeKeyword: (keyword: string) => void;
  onRefreshHub: () => void;
}) {
  const connectFn = useServerFn(connectSeoAdsToolkit);
  const listSitesFn = useServerFn(listGoogleSearchConsoleSites);
  const fetchGscFn = useServerFn(fetchGoogleSearchConsoleReport);
  const inspectFn = useServerFn(inspectUrlInGoogleSearchConsole);
  const submitSmFn = useServerFn(submitSitemapToGoogleSearchConsole);

  const [days, setDays] = useState(28);
  const [siteUrl, setSiteUrl] = useState("");
  const [inspectPath, setInspectPath] = useState(`${siteOrigin}/`);
  const [report, setReport] = useState<any>(null);
  const [inspectResult, setInspectResult] = useState<any>(null);

  const gscStatus = toolkits.google_search_console?.status ?? "NOT_CONNECTED";
  const isConnected = gscStatus === "ACTIVE";

  const sitesQ = useQuery({
    queryKey: ["see", "seo-gsc-sites", isConnected],
    queryFn: () => listSitesFn(),
    enabled: isConnected,
    staleTime: 120_000,
  });

  const verifiedSites: Array<{ siteUrl: string; permissionLevel: string }> =
    report?.sites?.length ? report.sites : (sitesQ.data?.sites ?? []);

  const resolvedSiteUrl =
    siteUrl.trim() ||
    report?.selectedSite ||
    verifiedSites[0]?.siteUrl ||
    `${siteOrigin}/`;

  const connectMut = useMutation({
    mutationFn: () => connectFn({ data: { toolkitSlug: "google_search_console" } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      const url = safeExternalHref(res.redirectUrl);
      if (url) {
        window.open(url, "_blank", "noopener,noreferrer");
        toast.success("Login Google Search Console dibuka di tab baru. Setelah selesai, klik Sinkronkan.");
      }
    },
  });

  const loadMut = useMutation({
    mutationFn: () => fetchGscFn({ data: { siteUrl: siteUrl.trim() || undefined, days } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      setReport(res);
      if (res.selectedSite && !siteUrl) setSiteUrl(res.selectedSite);
      if (res.warning) toast.warning(res.warning);
      else toast.success("Data Google Search Console dimuat.");
    },
  });

  const inspectMut = useMutation({
    mutationFn: () =>
      inspectFn({
        data: {
          siteUrl: resolvedSiteUrl,
          inspectionUrl: inspectPath.trim(),
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      setInspectResult(res);
      toast.success("Status indeks Google diperbarui.");
    },
  });

  const sitemapMut = useMutation({
    mutationFn: () => {
      const targetSite = resolvedSiteUrl;
      const derivedFeed = targetSite.startsWith("http")
        ? `${targetSite.replace(/\/+$/, "")}/sitemap.xml`
        : `${siteOrigin}/sitemap.xml`;
      return submitSmFn({
        data: {
          siteUrl: targetSite,
          feedpath: derivedFeed,
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success(`Sitemap ${res.feedpath} berhasil dikirim ke Google Search Console.`);
    },
  });

  return (
    <div className="space-y-5">
      {/* Header koneksi Composio GSC */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Globe className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">
              Google Search Console (via Composio)
            </h2>
            <StatusPill tone={isConnected ? "success" : "warning"}>
              {isConnected ? "Terhubung Aktif" : gscStatus}
            </StatusPill>
          </div>
          <p className="text-xs text-muted-foreground">
            Tarik kata kunci pencari nyata, klik, impresi, CTR, inspeksi URL Google, dan kirim sitemap 1-klik lewat jembatan Composio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={isConnected ? "outline" : "default"}
            disabled={!composioConfigured || connectMut.isPending}
            onClick={() => connectMut.mutate()}
            className="gap-1.5"
          >
            <Link2 className="size-3.5" aria-hidden="true" />
            {isConnected ? "Hubungkan Ulang" : "Hubungkan Search Console"}
            <ExternalLink className="size-3" aria-hidden="true" />
          </Button>
          <Button size="sm" variant="outline" onClick={onRefreshHub} className="gap-1.5">
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Cek Status
          </Button>
        </div>
      </div>

      {/* Filter & Tarik Data GSC */}
      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="gsc-site-url" className="block text-xs font-medium text-foreground">
              Properti Situs Search Console
            </label>
            <Input
              id="gsc-site-url"
              value={siteUrl}
              onChange={(e) => setSiteUrl(e.target.value)}
              placeholder={`Otomatis (${verifiedSites[0]?.siteUrl ?? `${siteOrigin}/`})`}
              className="mt-1 h-9 text-xs"
            />
          </div>
          <div>
            <label htmlFor="gsc-days" className="block text-xs font-medium text-foreground">
              Rentang Waktu
            </label>
            <select
              id="gsc-days"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="mt-1 h-9 rounded-md border border-input bg-background px-2.5 text-xs"
            >
              <option value={7}>7 hari terakhir</option>
              <option value={28}>28 hari terakhir</option>
              <option value={90}>90 hari terakhir</option>
            </select>
          </div>
          <Button
            size="sm"
            disabled={!isConnected || loadMut.isPending}
            onClick={() => loadMut.mutate()}
            className="h-9 gap-1.5"
          >
            {loadMut.isPending ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <TrendingUp className="size-3.5" aria-hidden="true" />
            )}
            Tarik Data Google
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!isConnected || sitemapMut.isPending}
            onClick={() => sitemapMut.mutate()}
            className="h-9 gap-1.5"
          >
            <Send className="size-3.5" aria-hidden="true" />
            Submit Sitemap ke Google
          </Button>
        </div>

        {verifiedSites.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <span>Properti terverifikasi di akun Google Anda:</span>
            {verifiedSites.map((s) => {
              const active = resolvedSiteUrl === s.siteUrl;
              return (
                <button
                  key={s.siteUrl}
                  type="button"
                  onClick={() => {
                    setSiteUrl(s.siteUrl);
                    if (s.siteUrl.startsWith("http")) {
                      setInspectPath(s.siteUrl);
                    }
                  }}
                  className={
                    active
                      ? "rounded-full border border-primary bg-primary/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-primary"
                      : "rounded-full border border-border bg-muted/40 px-2.5 py-0.5 font-mono text-[11px] text-foreground hover:border-primary/50"
                  }
                >
                  {s.siteUrl}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Hasil Report GSC */}
      {report ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              { label: "Total Klik Organik", value: report.totals.totalClicks.toLocaleString("id-ID") },
              { label: "Total Impresi", value: report.totals.totalImpressions.toLocaleString("id-ID") },
              { label: "CTR Rata-Rata", value: `${(report.totals.avgCtr * 100).toFixed(2)}%` },
              { label: "Posisi Rata-Rata", value: report.totals.avgPosition.toFixed(1) },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">{k.label}</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-foreground">
                  {k.value}
                </p>
              </div>
            ))}
          </div>

          {/* Quick Wins Keywords */}
          {report.quickWins?.length > 0 ? (
            <section className="rounded-xl border border-primary/35 bg-primary/5 p-4">
              <h3 className="text-sm font-semibold text-foreground">
                Quick Wins (Posisi 4-15, Impresi Tinggi)
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Kata kunci ini sudah hampir masuk 3 besar Google. Optimalkan Title/Meta Description dengan AI untuk mendongkrak klik.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {report.quickWins.map((kw: any) => (
                  <div
                    key={kw.key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-foreground">{kw.key}</p>
                      <p className="text-[11px] text-muted-foreground">
                        Pos {kw.position.toFixed(1)} · {kw.impressions} imp · {kw.clicks} klik
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 shrink-0 px-2 text-[11px]"
                      onClick={() => onOptimizeKeyword(kw.key)}
                    >
                      Optimasi AI
                    </Button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Top Keywords Table */}
          <section className="rounded-xl border border-border bg-card p-4">
            <h3 className="text-sm font-semibold text-foreground">
              Kata Kunci Teratas ({report.keywords?.length ?? 0})
            </h3>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="gsc-kw-cap"
              className="mt-3 overflow-x-auto rounded-lg border border-border"
            >
              <table className="w-full min-w-[540px] border-collapse text-start text-xs">
                <caption id="gsc-kw-cap" className="sr-only">
                  Daftar kata kunci Google Search Console
                </caption>
                <thead className="border-b border-border bg-muted/50 text-[11px] text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-start">Kata Kunci</th>
                    <th scope="col" className="px-3 py-2 text-end">Klik</th>
                    <th scope="col" className="px-3 py-2 text-end">Impresi</th>
                    <th scope="col" className="px-3 py-2 text-end">CTR</th>
                    <th scope="col" className="px-3 py-2 text-end">Posisi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(report.keywords ?? []).slice(0, 25).map((r: any) => (
                    <tr key={r.key} className="hover:bg-muted/25">
                      <th scope="row" className="px-3 py-2 text-start font-medium text-foreground">
                        {r.key}
                      </th>
                      <td className="px-3 py-2 text-end tabular-nums">{r.clicks}</td>
                      <td className="px-3 py-2 text-end tabular-nums">{r.impressions}</td>
                      <td className="px-3 py-2 text-end tabular-nums">{(r.ctr * 100).toFixed(1)}%</td>
                      <td className="px-3 py-2 text-end tabular-nums">{r.position.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <EmptyWell>
          {isConnected
            ? 'Klik "Tarik Data Google" di atas untuk memuat kata kunci, klik, impresi, dan Quick Wins dari Google Search Console.'
            : 'Hubungkan Google Search Console via Composio terlebih dahulu untuk menarik data pencarian organik langsung dari Google.'}
        </EmptyWell>
      )}

      {/* Inspeksi URL Google Live */}
      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="text-sm font-semibold text-foreground">Inspeksi Status Indeks 1 URL di Google</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Cek apakah halaman produk, jasa, atau artikel Anda sudah benar-benar masuk indeks Google.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Input
            type="url"
            value={inspectPath}
            onChange={(e) => setInspectPath(e.target.value)}
            placeholder={`${siteOrigin}/produk/...`}
            className="h-9 flex-1 text-xs"
          />
          <Button
            size="sm"
            disabled={!isConnected || inspectMut.isPending}
            onClick={() => inspectMut.mutate()}
            className="h-9 gap-1.5"
          >
            <Search className="size-3.5" aria-hidden="true" />
            {inspectMut.isPending ? "Memeriksa..." : "Inspeksi di Google"}
          </Button>
        </div>

        {inspectResult ? (
          <div className="mt-3 grid gap-2 rounded-lg border border-border bg-muted/25 p-3 text-xs sm:grid-cols-3">
            <div>
              <p className="text-[11px] text-muted-foreground">Status Indeks</p>
              <p className="font-semibold text-foreground">{inspectResult.coverageState}</p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Canonical Pilihan Google</p>
              <p className="truncate font-mono text-[11px] text-foreground">
                {inspectResult.googleCanonical || "-"}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Crawl Terakhir</p>
              <p className="text-foreground">
                {inspectResult.lastCrawlTime
                  ? new Date(inspectResult.lastCrawlTime).toLocaleString("id-ID")
                  : "-"}
              </p>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

export function GoogleAnalyticsPanel({
  composioConfigured,
  toolkits,
  onRefreshHub,
}: {
  composioConfigured: boolean;
  toolkits: ToolkitStatusMap;
  onRefreshHub: () => void;
}) {
  const connectFn = useServerFn(connectSeoAdsToolkit);
  const fetchGaFn = useServerFn(fetchGoogleAnalyticsReport);

  const [propertyId, setPropertyId] = useState("");
  const [days, setDays] = useState(28);
  const [report, setReport] = useState<any>(null);

  const gaStatus = toolkits.google_analytics?.status ?? "NOT_CONNECTED";
  const isConnected = gaStatus === "ACTIVE";

  const connectMut = useMutation({
    mutationFn: () => connectFn({ data: { toolkitSlug: "google_analytics" } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      const url = safeExternalHref(res.redirectUrl);
      if (url) {
        window.open(url, "_blank", "noopener,noreferrer");
        toast.success("OAuth Google Analytics 4 dibuka di tab baru.");
      }
    },
  });

  const loadMut = useMutation({
    mutationFn: () => fetchGaFn({ data: { propertyId: propertyId || undefined, days } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      setReport(res);
      if (res.selectedProperty && !propertyId) setPropertyId(res.selectedProperty);
      toast.success("Laporan Google Analytics 4 berhasil dimuat.");
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">Google Analytics 4 (via Composio)</h2>
            <StatusPill tone={isConnected ? "success" : "warning"}>
              {isConnected ? "Terhubung Aktif" : gaStatus}
            </StatusPill>
          </div>
          <p className="text-xs text-muted-foreground">
            Pantau pengunjung aktif real-time, perbandingan trafik Organik vs Iklan, dan halaman dengan kunjungan tertinggi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={isConnected ? "outline" : "default"}
            disabled={!composioConfigured || connectMut.isPending}
            onClick={() => connectMut.mutate()}
            className="gap-1.5"
          >
            <Link2 className="size-3.5" aria-hidden="true" />
            {isConnected ? "Hubungkan Ulang" : "Hubungkan GA4"}
            <ExternalLink className="size-3" aria-hidden="true" />
          </Button>
          <Button size="sm" variant="outline" onClick={onRefreshHub} className="gap-1.5">
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Cek Status
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
        <div className="min-w-[220px] flex-1">
          <label htmlFor="ga4-prop" className="block text-xs font-medium text-foreground">
            GA4 Property ID (Opsional, deteksi otomatis bila kosong)
          </label>
          <Input
            id="ga4-prop"
            value={propertyId}
            onChange={(e) => setPropertyId(e.target.value)}
            placeholder="properties/123456789"
            className="mt-1 h-9 font-mono text-xs"
          />
        </div>
        <div>
          <label htmlFor="ga4-days" className="block text-xs font-medium text-foreground">
            Periode
          </label>
          <select
            id="ga4-days"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="mt-1 h-9 rounded-md border border-input bg-background px-2.5 text-xs"
          >
            <option value={7}>7 hari</option>
            <option value={28}>28 hari</option>
            <option value={90}>90 hari</option>
          </select>
        </div>
        <Button
          size="sm"
          disabled={!isConnected || loadMut.isPending}
          onClick={() => loadMut.mutate()}
          className="h-9 gap-1.5"
        >
          {loadMut.isPending ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
          )}
          Muat Laporan GA4
        </Button>
      </div>

      {report ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              { label: "Pengunjung Real-Time", value: String(report.realtimeActiveUsers ?? 0) },
              { label: "Total Sesi", value: Number(report.totals?.sessions ?? 0).toLocaleString("id-ID") },
              { label: "Active Users", value: Number(report.totals?.users ?? 0).toLocaleString("id-ID") },
              { label: "Page Views", value: Number(report.totals?.pageViews ?? 0).toLocaleString("id-ID") },
            ].map((stat) => (
              <div key={stat.label} className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">{stat.label}</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-foreground">
                  {stat.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="rounded-xl border border-border bg-card p-4">
              <h3 className="text-sm font-semibold text-foreground">Sumber Trafik (Organik vs Iklan)</h3>
              <ul className="mt-3 divide-y divide-border text-xs">
                {(report.channels ?? []).map((c: any) => (
                  <li key={c.channel} className="flex items-center justify-between py-2">
                    <span className="font-medium text-foreground">{c.channel}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {c.sessions} sesi · {c.users} user
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="rounded-xl border border-border bg-card p-4">
              <h3 className="text-sm font-semibold text-foreground">Halaman Terpopuler GA4</h3>
              <ul className="mt-3 divide-y divide-border text-xs">
                {(report.topPages ?? []).map((p: any) => (
                  <li key={p.path} className="flex items-center justify-between gap-2 py-2">
                    <span className="truncate font-mono text-[11px] text-foreground">{p.path}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {p.pageViews} views
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      ) : (
        <EmptyWell>
          {isConnected
            ? 'Klik "Muat Laporan GA4" untuk melihat statistik real-time dan kanal trafik dari Google Analytics 4.'
            : "Hubungkan Google Analytics 4 lewat Composio di atas untuk melihat trafik real-time & sumber pengunjung."}
        </EmptyWell>
      )}
    </div>
  );
}
