import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  EyeOff,
  FileCode2,
  Globe,
  Loader2,
  Megaphone,
  PlayCircle,
  RotateCcw,
  Search,
  Wand2,
} from "@/components/icons/lucide-compat";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import { EmptyWell, StatusPill } from "@/components/growth/primitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  GoogleAnalyticsPanel,
  GoogleSearchConsolePanel,
} from "@/components/seo/seo-gsc-ga4-panel";
import { MultiChannelAdsPanel } from "@/components/seo/seo-multi-ads-panel";
import { auditSingleSeoUrlNow, getSeoAudit, runSeoAuditNow } from "@/lib/seo-audit.functions";
import {
  generateAiSeoOrAdPack,
  getSeoAdsHubStatus,
} from "@/lib/seo-ads-composio.functions";
import { ignoreSeoIssue } from "@/lib/growth-actions.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/see/_dashboard/seo")({
  component: SeoAndAdsWorkspace,
});

const CODE_LABEL: Record<string, string> = {
  title_missing: "Title tidak ada",
  title_too_short: "Title terlalu pendek",
  title_too_long: "Title terlalu panjang",
  title_duplicate: "Title duplikat lintas halaman",
  description_missing: "Description tidak ada",
  description_too_short: "Description terlalu pendek",
  description_too_long: "Description terlalu panjang",
  description_duplicate: "Description duplikat lintas halaman",
  h1_missing: "H1 tidak ada",
  h1_multiple: "H1 lebih dari satu",
  canonical_missing: "Canonical tidak ada",
  canonical_other_page: "Canonical menunjuk halaman lain",
  robots_noindex: "Halaman diblokir dari indeks",
  img_alt_missing: "Gambar tanpa alt",
  og_title_missing: "og:title tidak ada",
  og_image_missing: "og:image tidak ada (pratinjau WA/IG kosong)",
  og_image_relative: "og:image bukan URL HTTPS absolut",
  structured_data_invalid: "Structured data JSON-LD rusak",
  structured_data_missing_product_offer: "JSON-LD Product/Offer belum lengkap",
  page_unreachable: "Halaman tidak dapat diakses",
};

const SEVERITY_RANK: Record<string, number> = { error: 0, warning: 1, info: 2 };

type Issue = {
  url_path: string;
  issue_code: string;
  severity: string;
  detail: string | null;
  checked_at: string;
  ignored_at: string | null;
};

type SeoTabKey = "audit" | "gsc" | "ga4" | "ads" | "files";

const SEO_TABS: ReadonlyArray<{
  key: SeoTabKey;
  id: string;
  label: string;
  icon: typeof Search;
}> = [
  { key: "audit", id: "seo-tab-audit", label: "Audit On-Page & AI Fixer", icon: Search },
  { key: "gsc", id: "seo-tab-gsc", label: "Google Search Console", icon: Globe },
  { key: "ga4", id: "seo-tab-ga4", label: "Google Analytics 4", icon: Activity },
  { key: "ads", id: "seo-tab-ads", label: "Ads Hub (Google · Meta · TikTok · LinkedIn)", icon: Megaphone },
  { key: "files", id: "seo-tab-files", label: "Sitemap, Robots & llms.txt", icon: FileCode2 },
];

function SeoAndAdsWorkspace() {
  const queryClient = useQueryClient();
  const fetchAudit = useServerFn(getSeoAudit);
  const fetchHub = useServerFn(getSeoAdsHubStatus);
  const runAudit = useServerFn(runSeoAuditNow);
  const auditSingle = useServerFn(auditSingleSeoUrlNow);
  const setIgnored = useServerFn(ignoreSeoIssue);
  const aiFixFn = useServerFn(generateAiSeoOrAdPack);

  const [activeTab, setActiveTab] = useState<SeoTabKey>("audit");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [showIgnored, setShowIgnored] = useState(false);
  const [severityFilter, setSeverityFilter] = useState("all");
  const [searchPath, setSearchPath] = useState("");
  const [singleUrlInput, setSingleUrlInput] = useState("/");
  const [singleSnapshot, setSingleSnapshot] = useState<any>(null);

  // Modal AI SEO Fixer + Google SERP Preview
  const [aiDialogTarget, setAiDialogTarget] = useState<string | null>(null);
  const [aiFixResult, setAiFixResult] = useState<any>(null);

  const auditQ = useQuery({
    queryKey: ["seo-audit"],
    queryFn: () => fetchAudit({}),
    staleTime: 30_000,
  });

  const hubQ = useQuery({
    queryKey: ["seo-ads-hub-status"],
    queryFn: () => fetchHub({}),
    staleTime: 30_000,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["seo-audit"] });
    void queryClient.invalidateQueries({ queryKey: ["growth-summary"] });
  };

  const auditMutation = useMutation({
    mutationFn: () => runAudit({}),
    onSuccess: async (res: any) => {
      if (!res?.ok) return toast.error(res?.error ?? "Audit gagal dijalankan.");
      toast.success(
        `Audit selesai: ${res.checked} halaman diperiksa, ${res.totalIssues} temuan.`,
      );
      await auditQ.refetch();
      invalidate();
    },
    onError: () => toast.error("Audit gagal dijalankan."),
  });

  const singleAuditMut = useMutation({
    mutationFn: () => auditSingle({ data: { urlPath: singleUrlInput.trim() || "/" } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      setSingleSnapshot(res.snapshot);
      toast.success(`Skor SEO ${res.snapshot.urlPath}: ${res.snapshot.score}/100`);
    },
  });

  const ignoreMutation = useMutation({
    mutationFn: (payload: { urlPath: string; issueCode: string; ignored: boolean }) =>
      setIgnored({ data: payload }),
    onSuccess: (res: any, variables) => {
      if (!res?.ok) return toast.error(res?.error ?? "Temuan gagal diperbarui.");
      toast.success(
        variables.ignored ? "Temuan ditandai sudah diketahui." : "Temuan dibuka kembali.",
      );
      invalidate();
    },
  });

  const aiFixMut = useMutation({
    mutationFn: (vars: { target: string; note?: string }) =>
      aiFixFn({
        data: { mode: "seo_fix", targetUrlOrTopic: vars.target, contextNote: vars.note },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      setAiFixResult(res.result);
    },
  });

  function openAiFixer(target: string, note?: string) {
    setAiDialogTarget(target);
    setAiFixResult(null);
    aiFixMut.mutate({ target, note });
  }

  function selectTab(nextKey: SeoTabKey, idx: number, focusIt = false) {
    setActiveTab(nextKey);
    const el = tabRefs.current[idx];
    if (el) {
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (focusIt) el.focus();
    }
  }

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = (idx + 1) % SEO_TABS.length;
      selectTab(SEO_TABS[next]!.key, next, true);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = (idx - 1 + SEO_TABS.length) % SEO_TABS.length;
      selectTab(SEO_TABS[prev]!.key, prev, true);
    } else if (e.key === "Home") {
      e.preventDefault();
      selectTab(SEO_TABS[0]!.key, 0, true);
    } else if (e.key === "End") {
      e.preventDefault();
      selectTab(SEO_TABS[SEO_TABS.length - 1]!.key, SEO_TABS.length - 1, true);
    }
  }

  const d = auditQ.data as any;
  const hub = hubQ.data && !hubQ.data.forbidden ? hubQ.data : null;
  const siteOrigin = hub?.siteOrigin ?? "https://app.ebrystore.my.id";
  const summary = d?.summary;
  const allIssues = useMemo(() => (d?.issues ?? []) as Issue[], [d]);
  const activeIssues = useMemo(() => allIssues.filter((i) => !i.ignored_at), [allIssues]);
  const ignoredIssues = useMemo(() => allIssues.filter((i) => i.ignored_at), [allIssues]);

  const pagesChecked = Number(summary?.pages_checked ?? 0);
  const pagesWithIssues = Number(summary?.pages_with_issues ?? 0);
  const totalIssues = Number(summary?.total_issues ?? 0);
  const errorCount = Number((summary?.by_severity as any)?.error ?? 0);
  const ignoredCount = Number(summary?.ignored_issues ?? ignoredIssues.length);
  const lastChecked = summary?.last_checked_at as string | null;

  const healthScore = useMemo(() => {
    if (pagesChecked === 0) return null;
    const cleanRatio = Math.max(0, (pagesChecked - pagesWithIssues) / pagesChecked);
    const errPenalty = Math.min(35, errorCount * 5);
    return Math.max(0, Math.round(cleanRatio * 100 - errPenalty * 0.4));
  }, [pagesChecked, pagesWithIssues, errorCount]);

  const pageGroups = useMemo(() => {
    const q = searchPath.trim().toLowerCase();
    const map = new Map<string, Issue[]>();
    for (const issue of activeIssues) {
      if (severityFilter !== "all" && issue.severity !== severityFilter) continue;
      if (q && !issue.url_path.toLowerCase().includes(q)) continue;
      const list = map.get(issue.url_path) ?? [];
      list.push(issue);
      map.set(issue.url_path, list);
    }
    return Array.from(map.entries())
      .map(([path, issues]) => ({
        path,
        issues: issues.sort(
          (a, b) =>
            (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9) ||
            a.issue_code.localeCompare(b.issue_code),
        ),
        hasError: issues.some((i) => i.severity === "error"),
      }))
      .sort((a, b) => Number(b.hasError) - Number(a.hasError) || a.path.localeCompare(b.path));
  }, [activeIssues, severityFilter, searchPath]);

  const connectedSeoAdsCount = useMemo(() => {
    if (!hub) return 0;
    return Object.values(hub.toolkits).filter((t) => t.status === "ACTIVE").length;
  }, [hub]);

  if (auditQ.isPending) return <AdminLoading label="Memuat SEO & Ads Command Center..." />;
  if (auditQ.error) return <AdminError message="Data SEO tidak dapat dimuat." />;
  if (d?.forbidden) return <AdminError message="Anda tidak punya akses." />;

  const activeTabMeta = SEO_TABS.find((t) => t.key === activeTab) ?? SEO_TABS[0];

  return (
    <div className="space-y-5">
      {/* Strip ringkasan global SEO + Composio */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3.5 sm:px-5">
        <dl className="flex flex-wrap items-center gap-x-7 gap-y-2.5">
          {[
            { label: "Skor SEO", value: healthScore !== null ? `${healthScore}/100` : "-" },
            { label: "Halaman diperiksa", value: String(pagesChecked) },
            {
              label: "Error berat",
              value: String(errorCount),
              tone: errorCount > 0 ? "text-destructive" : undefined,
            },
            {
              label: "Koneksi Google & Ads (Composio)",
              value: `${connectedSeoAdsCount} / 6`,
              tone: connectedSeoAdsCount > 0 ? "text-primary" : undefined,
            },
          ].map((stat) => (
            <div key={stat.label} className="flex items-baseline gap-2">
              <dt className="text-xs text-muted-foreground">{stat.label}</dt>
              <dd className={cn("tabular-nums text-sm font-semibold", stat.tone ?? "text-foreground")}>
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-center gap-2">
          {!hub?.composioConfigured ? (
            <Button asChild size="sm" variant="outline">
              <Link to={"/see/studio/composio" as never}>Atur API Key Composio</Link>
            </Button>
          ) : null}
          <Button
            size="sm"
            disabled={auditMutation.isPending}
            onClick={() => auditMutation.mutate()}
          >
            {auditMutation.isPending ? (
              <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
            ) : (
              <PlayCircle className="mr-1.5 size-4" aria-hidden="true" />
            )}
            {auditMutation.isPending ? "Mengaudit..." : "Jalankan Audit Penuh"}
          </Button>
        </div>
      </div>

      {/* Single-row scrollable accessible tablist */}
      <div className="border-b border-border">
        <div
          role="tablist"
          aria-label="Modul SEO dan Iklan"
          className="flex flex-nowrap gap-1 overflow-x-auto pb-px"
        >
          {SEO_TABS.map((tab, idx) => {
            const Icon = tab.icon;
            const selected = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                ref={(node) => {
                  tabRefs.current[idx] = node;
                }}
                id={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(tab.key, idx)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={cn(
                  "relative flex shrink-0 items-center gap-2 whitespace-nowrap px-4 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "text-primary after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary after:content-['']"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Panel Tab Aktif */}
      <div role="tabpanel" aria-labelledby={activeTabMeta.id}>
        {activeTab === "audit" ? (
          <div className="space-y-5">
            {/* Audit 1 URL Cepat */}
            <section className="rounded-xl border border-border bg-card p-4">
              <h2 className="text-sm font-semibold text-foreground">Cek Instan 1 Halaman</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Periksa Title, Description, Open Graph (WA/IG), Canonical, Rich Results JSON-LD, dan skor 0-100 dalam 1 klik.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  singleAuditMut.mutate();
                }}
                className="mt-3 flex flex-wrap gap-2"
              >
                <Input
                  value={singleUrlInput}
                  onChange={(e) => setSingleUrlInput(e.target.value)}
                  placeholder="/produk/nama-produk atau /terasppob"
                  className="h-9 flex-1 font-mono text-xs"
                />
                <Button size="sm" type="submit" disabled={singleAuditMut.isPending} className="h-9 gap-1.5">
                  <Search className="size-3.5" aria-hidden="true" />
                  {singleAuditMut.isPending ? "Memeriksa..." : "Cek Halaman"}
                </Button>
              </form>

              {singleSnapshot ? (
                <div className="mt-3 rounded-lg border border-border bg-muted/25 p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono font-semibold text-foreground">
                      {singleSnapshot.urlPath} (HTTP {singleSnapshot.status})
                    </p>
                    <div className="flex items-center gap-2">
                      <StatusPill
                        tone={
                          singleSnapshot.score >= 85
                            ? "success"
                            : singleSnapshot.score >= 60
                              ? "warning"
                              : "danger"
                        }
                      >
                        Skor {singleSnapshot.score}/100
                      </StatusPill>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 px-2 text-[11px]"
                        onClick={() =>
                          openAiFixer(
                            singleSnapshot.urlPath,
                            singleSnapshot.issues.map((i: any) => i.detail).join("; "),
                          )
                        }
                      >
                        <Wand2 className="size-3" aria-hidden="true" /> Perbaiki dengan AI
                      </Button>
                    </div>
                  </div>
                  <p className="mt-2 text-foreground">
                    <strong>Title ({singleSnapshot.title.length} char):</strong> {singleSnapshot.title || "(kosong)"}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    <strong>Description ({singleSnapshot.description.length} char):</strong>{" "}
                    {singleSnapshot.description || "(kosong)"}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    JSON-LD: {singleSnapshot.structuredDataTypes?.join(", ") || "tidak ada"} · H1:{" "}
                    {singleSnapshot.h1Count} · OG Image: {singleSnapshot.ogImage ? "ada" : "kosong"}
                  </p>
                </div>
              ) : null}
            </section>

            {/* Daftar Temuan Audit Penuh */}
            <section className="rounded-xl border border-border bg-card">
              <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Temuan Audit On-Page ({totalIssues} aktif)
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {lastChecked
                      ? `Diperiksa ${new Date(lastChecked).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}.`
                      : "Belum pernah dijalankan. Klik Jalankan Audit Penuh di atas."}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={searchPath}
                    onChange={(e) => setSearchPath(e.target.value)}
                    placeholder="Filter path (/produk...)"
                    className="h-8 w-44 text-xs"
                  />
                  <select
                    aria-label="Filter keparahan temuan"
                    value={severityFilter}
                    onChange={(e) => setSeverityFilter(e.target.value)}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="all">Semua tingkat</option>
                    <option value="error">Error berat</option>
                    <option value="warning">Peringatan</option>
                    <option value="info">Info</option>
                  </select>
                  {ignoredCount > 0 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-xs"
                      onClick={() => setShowIgnored((v) => !v)}
                    >
                      <EyeOff className="mr-1 size-3.5" aria-hidden="true" />
                      {showIgnored ? "Sembunyikan" : "Lihat"} {ignoredCount} diabaikan
                    </Button>
                  ) : null}
                </div>
              </header>

              <div className="p-4 sm:p-5">
                {pageGroups.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-8 text-center">
                    <CheckCircle2 className="size-8 text-success" aria-hidden="true" />
                    <p className="text-sm font-medium text-foreground">
                      Tidak ada temuan aktif pada filter ini
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {pageGroups.map((group) => (
                      <li key={group.path} className="overflow-hidden rounded-lg border border-border">
                        <div
                          className={cn(
                            "flex flex-wrap items-center justify-between gap-2 border-b border-border px-3.5 py-2.5",
                            group.hasError ? "bg-destructive/5" : "bg-warning/5",
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-foreground">
                            <AlertTriangle
                              className={cn(
                                "size-3.5 shrink-0",
                                group.hasError ? "text-destructive" : "text-warning-foreground",
                              )}
                              aria-hidden="true"
                            />
                            <a
                              href={`${siteOrigin}${group.path}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-w-0 items-center gap-1 break-all hover:underline"
                            >
                              {group.path}
                              <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                            </a>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 gap-1 px-2 text-[11px]"
                              onClick={() =>
                                openAiFixer(
                                  group.path,
                                  group.issues.map((i) => `${i.issue_code}: ${i.detail ?? ""}`).join("; "),
                                )
                              }
                            >
                              <Wand2 className="size-3" aria-hidden="true" />
                              AI Fixer
                            </Button>
                            <StatusPill tone={group.hasError ? "danger" : "warning"}>
                              {group.issues.length} temuan
                            </StatusPill>
                          </div>
                        </div>
                        <ul className="divide-y divide-border">
                          {group.issues.map((issue) => (
                            <li
                              key={`${issue.url_path}-${issue.issue_code}`}
                              className="flex flex-wrap items-start justify-between gap-2 px-3.5 py-2.5"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium text-foreground">
                                  {CODE_LABEL[issue.issue_code] ?? issue.issue_code}
                                </p>
                                {issue.detail ? (
                                  <p className="mt-0.5 text-[11px] text-muted-foreground">{issue.detail}</p>
                                ) : null}
                              </div>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 shrink-0 text-xs"
                                disabled={ignoreMutation.isPending}
                                onClick={() =>
                                  ignoreMutation.mutate({
                                    urlPath: issue.url_path,
                                    issueCode: issue.issue_code,
                                    ignored: true,
                                  })
                                }
                              >
                                <EyeOff className="mr-1 size-3.5" aria-hidden="true" />
                                Abaikan
                              </Button>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {showIgnored && ignoredIssues.length > 0 ? (
                <div className="border-t border-border px-4 py-3.5 sm:px-5">
                  <p className="text-xs font-semibold text-foreground">Temuan yang diabaikan</p>
                  <ul className="mt-2 space-y-1.5">
                    {ignoredIssues.map((issue) => (
                      <li
                        key={`ign-${issue.url_path}-${issue.issue_code}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-[11px]"
                      >
                        <span className="break-all text-foreground">
                          {issue.url_path} · {CODE_LABEL[issue.issue_code] ?? issue.issue_code}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={() =>
                            ignoreMutation.mutate({
                              urlPath: issue.url_path,
                              issueCode: issue.issue_code,
                              ignored: false,
                            })
                          }
                        >
                          <RotateCcw className="mr-1 size-3" aria-hidden="true" /> Buka kembali
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          </div>
        ) : activeTab === "gsc" ? (
          <GoogleSearchConsolePanel
            composioConfigured={Boolean(hub?.composioConfigured)}
            toolkits={hub?.toolkits ?? {}}
            siteOrigin={siteOrigin}
            onOptimizeKeyword={(kw) => openAiFixer(kw, "Optimasi halaman untuk kata kunci Quick Win Google Search Console")}
            onRefreshHub={() => void hubQ.refetch()}
          />
        ) : activeTab === "ga4" ? (
          <GoogleAnalyticsPanel
            composioConfigured={Boolean(hub?.composioConfigured)}
            toolkits={hub?.toolkits ?? {}}
            onRefreshHub={() => void hubQ.refetch()}
          />
        ) : activeTab === "ads" ? (
          <MultiChannelAdsPanel
            composioConfigured={Boolean(hub?.composioConfigured)}
            toolkits={hub?.toolkits ?? {}}
            onRefreshHub={() => void hubQ.refetch()}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {[
              {
                title: "Sitemap XML Dinamis",
                path: "/sitemap.xml",
                desc: "Mencakup halaman utama, /terasppob, produk aktif, jasa seller, toko seller (/toko), artikel terbit, dan tanggal lastmod.",
              },
              {
                title: "Robots.txt (Proteksi Crawl Budget)",
                path: "/robots.txt",
                desc: "Mengizinkan halaman publik & mencegah crawler menghabiskan kuota pada /api, /admin, /see, /auth, /checkout, dan /dashboard.",
              },
              {
                title: "AI Search Readiness (llms.txt)",
                path: "/llms.txt",
                desc: "Ringkasan terstruktur produk, layanan Escrow, dan kebijakan Ebrystore agar mudah dikutip ChatGPT Search, Perplexity, dan Google AI Overviews.",
              },
            ].map((f) => (
              <article key={f.path} className="flex flex-col justify-between rounded-xl border border-border bg-card p-4">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">{f.title}</h3>
                  <p className="mt-1 font-mono text-[11px] text-primary">
                    {siteOrigin}
                    {f.path}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{f.desc}</p>
                </div>
                <Button asChild size="sm" variant="outline" className="mt-4 w-full gap-1.5">
                  <a href={`${siteOrigin}${f.path}`} target="_blank" rel="noopener noreferrer">
                    Buka File Live <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                </Button>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Modal AI SEO Fixer + Google SERP Preview */}
      <Dialog open={Boolean(aiDialogTarget)} onOpenChange={(o) => !o && setAiDialogTarget(null)}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-xl max-h-[85dvh] grid-cols-[minmax(0,1fr)]">
          <DialogHeader className="min-w-0 pr-6 text-left">
            <DialogTitle className="flex items-center gap-2 text-base">
              <Wand2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0 break-words">AI SEO Fixer & Pratinjau Google SERP</span>
            </DialogTitle>
            <DialogDescription className="break-all">Target: {aiDialogTarget}</DialogDescription>
          </DialogHeader>

          {aiFixMut.isPending ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Menyusun Title, Meta Description, dan JSON-LD lewat 9Router...
            </div>
          ) : aiFixResult ? (
            (() => {
              const formattedJsonLd = aiFixResult.schemaJsonLd
                ? (() => {
                    if (typeof aiFixResult.schemaJsonLd === "string") {
                      try {
                        return JSON.stringify(JSON.parse(aiFixResult.schemaJsonLd), null, 2);
                      } catch {
                        return aiFixResult.schemaJsonLd;
                      }
                    }
                    return JSON.stringify(aiFixResult.schemaJsonLd, null, 2);
                  })()
                : "";

              return (
                <div className="min-w-0 max-h-[66dvh] space-y-4 overflow-y-auto overscroll-contain pr-1 text-xs">
                  {/* Pratinjau Google SERP */}
                  <div className="min-w-0 rounded-lg border border-border bg-white p-3.5 text-[#202124]">
                    <p className="break-all text-[11px] text-[#4d5156]">
                      {siteOrigin}
                      {aiDialogTarget?.startsWith("/") ? aiDialogTarget : "/"}
                    </p>
                    <p className="mt-0.5 break-words text-base font-medium text-[#1a0dab]">
                      {aiFixResult.title}
                    </p>
                    <p className="mt-1 break-words text-xs leading-relaxed text-[#4d5156]">
                      {aiFixResult.metaDescription}
                    </p>
                  </div>

                  <div className="min-w-0 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        Title ({String(aiFixResult.title ?? "").length} char)
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 shrink-0 gap-1 px-2 text-[11px]"
                        onClick={() => {
                          void navigator.clipboard.writeText(String(aiFixResult.title ?? ""));
                          toast.success("Title disalin.");
                        }}
                      >
                        <Copy className="size-3" aria-hidden="true" /> Salin
                      </Button>
                    </div>
                    <p className="break-words rounded border border-border bg-muted/30 p-2 text-foreground">
                      {aiFixResult.title}
                    </p>

                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        Meta Description ({String(aiFixResult.metaDescription ?? "").length} char)
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 shrink-0 gap-1 px-2 text-[11px]"
                        onClick={() => {
                          void navigator.clipboard.writeText(String(aiFixResult.metaDescription ?? ""));
                          toast.success("Meta Description disalin.");
                        }}
                      >
                        <Copy className="size-3" aria-hidden="true" /> Salin
                      </Button>
                    </div>
                    <p className="break-words rounded border border-border bg-muted/30 p-2 text-foreground">
                      {aiFixResult.metaDescription}
                    </p>

                    {Array.isArray(aiFixResult.keywords) ? (
                      <p className="break-words text-muted-foreground">
                        <strong className="text-foreground">Keywords:</strong>{" "}
                        {aiFixResult.keywords.join(", ")}
                      </p>
                    ) : null}

                    {formattedJsonLd ? (
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">Schema JSON-LD</span>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 shrink-0 gap-1 px-2 text-[11px]"
                            onClick={() => {
                              void navigator.clipboard.writeText(formattedJsonLd);
                              toast.success("JSON-LD disalin.");
                            }}
                          >
                            <Copy className="size-3" aria-hidden="true" /> Salin JSON-LD
                          </Button>
                        </div>
                        <pre className="mt-1 max-h-48 w-full max-w-full overflow-auto overscroll-contain whitespace-pre-wrap break-words rounded border border-border bg-muted/30 p-2.5 font-mono text-[10.5px] leading-relaxed">
                          {formattedJsonLd}
                        </pre>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })()
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
