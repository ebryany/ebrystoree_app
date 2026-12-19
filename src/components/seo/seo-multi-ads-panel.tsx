import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BarChart3,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Megaphone,
  Pause,
  Play,
  RefreshCw,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyWell, StatusPill } from "@/components/growth/primitives";
import {
  connectSeoAdsToolkit,
  fetchUnifiedAdsReport,
  generateAiSeoOrAdPack,
  toggleMetaAdCampaignStatus,
  type SeoAdsToolkitSlug,
  type UnifiedAdCampaignRow,
} from "@/lib/seo-ads-composio.functions";
import { safeExternalHref } from "@/lib/utils";

const ADS_PLATFORMS: ReadonlyArray<{
  slug: SeoAdsToolkitSlug;
  label: string;
  desc: string;
}> = [
  {
    slug: "googleads",
    label: "Google Ads",
    desc: "Iklan Search, Shopping, dan Performance Max via GAQL.",
  },
  {
    slug: "metaads",
    label: "Meta Ads (FB & IG)",
    desc: "Iklan Facebook & Instagram + kontrol Pause/Aktifkan langsung.",
  },
  {
    slug: "tiktok_ads",
    label: "TikTok Ads",
    desc: "Laporan kampanye video pendek, klik, biaya, dan konversi.",
  },
  {
    slug: "linkedin_ads",
    label: "LinkedIn Ads",
    desc: "Kampanye B2B, enterprise client, dan outreach investor.",
  },
];

export function MultiChannelAdsPanel({
  composioConfigured,
  toolkits,
  onRefreshHub,
}: {
  composioConfigured: boolean;
  toolkits: Record<string, { status: string; accountId: string | null }>;
  onRefreshHub: () => void;
}) {
  const connectFn = useServerFn(connectSeoAdsToolkit);
  const fetchAdsFn = useServerFn(fetchUnifiedAdsReport);
  const toggleMetaFn = useServerFn(toggleMetaAdCampaignStatus);
  const aiGenFn = useServerFn(generateAiSeoOrAdPack);

  const [days, setDays] = useState(30);
  const [googleCustomerId, setGoogleCustomerId] = useState("");
  const [platformFilter, setPlatformFilter] = useState("all");
  const [report, setReport] = useState<{
    totals: {
      totalSpend: number;
      totalImpressions: number;
      totalClicks: number;
      blendedCtr: number;
      blendedCpc: number;
      totalConversions: number;
    };
    campaigns: UnifiedAdCampaignRow[];
    platformNotes: Record<string, string>;
  } | null>(null);

  // AI Ad Copy Generator
  const [adTopic, setAdTopic] = useState("");
  const [adNote, setAdNote] = useState("");
  const [adPack, setAdPack] = useState<any>(null);

  const connectMut = useMutation({
    mutationFn: (slug: SeoAdsToolkitSlug) => connectFn({ data: { toolkitSlug: slug } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      const url = safeExternalHref(res.redirectUrl);
      if (url) {
        window.open(url, "_blank", "noopener,noreferrer");
        toast.success("Halaman OAuth platform iklan dibuka di tab baru. Setelah selesai, klik Sinkronkan.");
      }
    },
  });

  const loadAdsMut = useMutation({
    mutationFn: () =>
      fetchAdsFn({
        data: { days, googleCustomerId: googleCustomerId.trim() || undefined },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      setReport({
        totals: res.totals,
        campaigns: res.campaigns,
        platformNotes: res.platformNotes,
      });
      toast.success(`Laporan iklan dimuat (${res.campaigns.length} kampanye lintas platform).`);
    },
  });

  const toggleMetaMut = useMutation({
    mutationFn: (vars: { objectId: string; status: "ACTIVE" | "PAUSED" }) =>
      toggleMetaFn({ data: vars }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success(`Status kampanye Meta Ads diubah ke ${res.status}.`);
      loadAdsMut.mutate();
    },
  });

  const aiAdMut = useMutation({
    mutationFn: () =>
      aiGenFn({
        data: {
          mode: "ads_pack",
          targetUrlOrTopic: adTopic.trim(),
          contextNote: adNote.trim() || undefined,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      setAdPack(res.result);
      toast.success("Paket copy & keyword iklan 4 platform siap dipakai.");
    },
  });

  const visibleCampaigns = (report?.campaigns ?? []).filter(
    (c) => platformFilter === "all" || c.platform === platformFilter,
  );

  const copyStr = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      toast.success("Disalin ke clipboard.");
    } catch {
      toast.error("Gagal menyalin.");
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Grid 4 Platform Iklan Terhubung Composio */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Hub Koneksi Iklan Multi-Platform (via Composio)
            </h2>
            <p className="text-xs text-muted-foreground">
              Hubungkan Google Ads, Meta Ads (FB/IG), TikTok Ads, dan LinkedIn Ads dalam 1 dashboard.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={onRefreshHub} className="gap-1.5">
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Sinkronkan Status
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {ADS_PLATFORMS.map((p) => {
            const st = toolkits[p.slug]?.status ?? "NOT_CONNECTED";
            const active = st === "ACTIVE";
            return (
              <article
                key={p.slug}
                className="flex flex-col justify-between rounded-xl border border-border bg-card p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-foreground">{p.label}</h3>
                    <StatusPill tone={active ? "success" : "neutral"}>
                      {active ? "Aktif" : "Belum"}
                    </StatusPill>
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">{p.desc}</p>
                  {report?.platformNotes?.[p.slug] ? (
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      Status: {report.platformNotes[p.slug]}
                    </p>
                  ) : null}
                </div>

                <Button
                  size="sm"
                  variant={active ? "outline" : "default"}
                  disabled={!composioConfigured || connectMut.isPending}
                  onClick={() => connectMut.mutate(p.slug)}
                  className="mt-3 h-8 w-full gap-1.5 text-xs"
                >
                  <Link2 className="size-3.5" aria-hidden="true" />
                  {active ? "Hubungkan Ulang" : "Hubungkan"}
                  <ExternalLink className="size-3" aria-hidden="true" />
                </Button>
              </article>
            );
          })}
        </div>
      </section>

      {/* 2. Kontrol Tarik Laporan Terpadu Lintas Iklan */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="ads-days" className="block text-xs font-medium text-foreground">
                Periode Laporan
              </label>
              <select
                id="ads-days"
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="mt-1 h-9 rounded-md border border-input bg-background px-2.5 text-xs"
              >
                <option value={7}>7 hari terakhir</option>
                <option value={30}>30 hari terakhir</option>
                <option value={90}>90 hari terakhir</option>
              </select>
            </div>
            <div className="min-w-[200px]">
              <label htmlFor="gads-cid" className="block text-xs font-medium text-foreground">
                Google Ads Customer ID (Opsional)
              </label>
              <Input
                id="gads-cid"
                value={googleCustomerId}
                onChange={(e) => setGoogleCustomerId(e.target.value)}
                placeholder="123-456-7890 (otomatis bila kosong)"
                className="mt-1 h-9 font-mono text-xs"
              />
            </div>
            <div>
              <label htmlFor="ads-filter" className="block text-xs font-medium text-foreground">
                Filter Platform
              </label>
              <select
                id="ads-filter"
                value={platformFilter}
                onChange={(e) => setPlatformFilter(e.target.value)}
                className="mt-1 h-9 rounded-md border border-input bg-background px-2.5 text-xs"
              >
                <option value="all">Semua Platform</option>
                <option value="googleads">Google Ads</option>
                <option value="metaads">Meta Ads (FB/IG)</option>
                <option value="tiktok_ads">TikTok Ads</option>
                <option value="linkedin_ads">LinkedIn Ads</option>
              </select>
            </div>
          </div>

          <Button
            size="sm"
            disabled={!composioConfigured || loadAdsMut.isPending}
            onClick={() => loadAdsMut.mutate()}
            className="h-9 gap-1.5"
          >
            {loadAdsMut.isPending ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <BarChart3 className="size-3.5" aria-hidden="true" />
            )}
            Tarik Semua Laporan Iklan
          </Button>
        </div>

        {report ? (
          <>
            <div className="grid gap-3 sm:grid-cols-5">
              {[
                { label: "Total Spend", value: report.totals.totalSpend.toLocaleString("id-ID", { maximumFractionDigits: 0 }) },
                { label: "Impresi", value: report.totals.totalImpressions.toLocaleString("id-ID") },
                { label: "Klik", value: report.totals.totalClicks.toLocaleString("id-ID") },
                { label: "Blended CTR", value: `${(report.totals.blendedCtr * 100).toFixed(2)}%` },
                { label: "Konversi", value: report.totals.totalConversions.toLocaleString("id-ID") },
              ].map((s) => (
                <div key={s.label} className="rounded-lg border border-border bg-muted/25 p-3">
                  <p className="text-[11px] text-muted-foreground">{s.label}</p>
                  <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-foreground">
                    {s.value}
                  </p>
                </div>
              ))}
            </div>

            {visibleCampaigns.length === 0 ? (
              <EmptyWell>
                Belum ada data kampanye aktif pada platform yang dipilih. Pastikan minimal 1 akun iklan sudah terhubung via Composio.
              </EmptyWell>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="unified-ads-cap"
                className="overflow-x-auto rounded-lg border border-border"
              >
                <table className="w-full min-w-[720px] border-collapse text-start text-xs">
                  <caption id="unified-ads-cap" className="sr-only">
                    Laporan kampanye iklan lintas platform Google, Meta, TikTok, dan LinkedIn
                  </caption>
                  <thead className="border-b border-border bg-muted/50 text-[11px] text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-start">Platform</th>
                      <th scope="col" className="px-3 py-2 text-start">Kampanye</th>
                      <th scope="col" className="px-3 py-2 text-start">Status</th>
                      <th scope="col" className="px-3 py-2 text-end">Spend</th>
                      <th scope="col" className="px-3 py-2 text-end">Klik / CTR</th>
                      <th scope="col" className="px-3 py-2 text-end">Konversi</th>
                      <th scope="col" className="px-3 py-2 text-end">Kontrol</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibleCampaigns.map((c) => {
                      const isRunning = /ACTIVE|ENABLED/i.test(c.status);
                      return (
                        <tr key={`${c.platform}-${c.campaignId}`} className="hover:bg-muted/25">
                          <td className="px-3 py-2 font-medium text-foreground">{c.platformLabel}</td>
                          <th scope="row" className="px-3 py-2 text-start font-medium text-foreground">
                            {c.campaignName}
                          </th>
                          <td className="px-3 py-2">
                            <StatusPill tone={isRunning ? "success" : "neutral"}>{c.status}</StatusPill>
                          </td>
                          <td className="px-3 py-2 text-end tabular-nums">
                            {c.currency} {c.spend.toLocaleString("id-ID", { maximumFractionDigits: 0 })}
                          </td>
                          <td className="px-3 py-2 text-end tabular-nums">
                            {c.clicks.toLocaleString("id-ID")} ({(c.ctr * 100).toFixed(2)}%)
                          </td>
                          <td className="px-3 py-2 text-end tabular-nums">{c.conversions}</td>
                          <td className="px-3 py-2 text-end">
                            {c.canToggleStatus ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={toggleMetaMut.isPending}
                                onClick={() =>
                                  toggleMetaMut.mutate({
                                    objectId: c.campaignId,
                                    status: isRunning ? "PAUSED" : "ACTIVE",
                                  })
                                }
                                className="h-7 gap-1 px-2 text-[11px]"
                              >
                                {isRunning ? (
                                  <>
                                    <Pause className="size-3" aria-hidden="true" /> Jeda
                                  </>
                                ) : (
                                  <>
                                    <Play className="size-3" aria-hidden="true" /> Aktifkan
                                  </>
                                )}
                              </Button>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">Read-only</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : (
          <EmptyWell>
            Hubungkan Google Ads, Meta Ads, TikTok Ads, atau LinkedIn Ads di atas lalu klik "Tarik Semua Laporan Iklan" untuk memantau spend & ROI dalam 1 layar.
          </EmptyWell>
        )}
      </section>

      {/* 3. AI Multi-Platform Ads Copy & Keyword Builder (9Router) */}
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-center gap-2">
          <Megaphone className="size-4 text-primary" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-foreground">
            AI Generator Copy & Keyword Iklan (Google · Meta · TikTok · LinkedIn)
          </h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Tulis 1 produk, jasa, atau promo Ebrystore → 9Router langsung buatkan materi iklan siap pasang untuk semua jenis iklan sekaligus.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (adTopic.trim().length < 2) return;
            aiAdMut.mutate();
          }}
          className="mt-3 grid gap-3 lg:grid-cols-12"
        >
          <div className="lg:col-span-5">
            <label htmlFor="ai-ad-topic" className="block text-xs font-medium text-foreground">
              Produk / Promo yang Diiklankan
            </label>
            <Input
              id="ai-ad-topic"
              required
              value={adTopic}
              onChange={(e) => setAdTopic(e.target.value)}
              placeholder="Contoh: Template Website & Aplikasi Siap Pakai di Ebrystore"
              className="mt-1 h-9 text-xs"
            />
          </div>
          <div className="lg:col-span-5">
            <label htmlFor="ai-ad-note" className="block text-xs font-medium text-foreground">
              Target Audiens / Promo Khusus (Opsional)
            </label>
            <Textarea
              id="ai-ad-note"
              rows={1}
              value={adNote}
              onChange={(e) => setAdNote(e.target.value)}
              placeholder="Mahasiswa, freelancer, UMKM, bayar QRIS 0% biaya & Escrow aman"
              className="mt-1 min-h-9 text-xs"
            />
          </div>
          <div className="flex items-end lg:col-span-2">
            <Button type="submit" size="sm" disabled={aiAdMut.isPending} className="h-9 w-full">
              {aiAdMut.isPending ? "Menyusun..." : "Buat Paket Iklan"}
            </Button>
          </div>
        </form>

        {adPack ? (
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-border bg-muted/20 p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-foreground">Google Search Ads</p>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2 text-[11px]"
                  onClick={() => void copyStr(JSON.stringify(adPack.googleAds, null, 2))}
                >
                  <Copy className="size-3" aria-hidden="true" /> Salin
                </Button>
              </div>
              <p className="mt-2 font-medium text-muted-foreground">Headlines:</p>
              <ul className="list-disc ps-4 text-foreground">
                {(adPack.googleAds?.headlines ?? []).map((h: string, i: number) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
              <p className="mt-2 font-medium text-muted-foreground">Descriptions:</p>
              <ul className="list-disc ps-4 text-foreground">
                {(adPack.googleAds?.descriptions ?? []).map((d: string, i: number) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
              <p className="mt-2 font-medium text-muted-foreground">
                Keywords: <span className="font-normal text-foreground">{(adPack.googleAds?.keywords ?? []).join(", ")}</span>
              </p>
              <p className="mt-1 font-medium text-muted-foreground">
                Negative: <span className="font-normal text-foreground">{(adPack.googleAds?.negativeKeywords ?? []).join(", ")}</span>
              </p>
            </div>

            <div className="space-y-3">
              <div className="rounded-lg border border-border bg-muted/20 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-foreground">Meta Ads (Facebook & Instagram)</p>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 px-2 text-[11px]"
                    onClick={() =>
                      void copyStr(
                        `${adPack.metaAds?.hook ?? ""}\n\n${adPack.metaAds?.primaryText ?? ""}\n\nHeadline: ${adPack.metaAds?.headline ?? ""}`,
                      )
                    }
                  >
                    <Copy className="size-3" aria-hidden="true" /> Salin
                  </Button>
                </div>
                <p className="mt-1.5 font-semibold text-foreground">{adPack.metaAds?.hook}</p>
                <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{adPack.metaAds?.primaryText}</p>
                <p className="mt-1 text-[11px] font-medium text-primary">Headline: {adPack.metaAds?.headline}</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-border bg-muted/20 p-3 text-xs">
                  <p className="font-semibold text-foreground">TikTok Ads</p>
                  <p className="mt-1 font-medium text-foreground">{adPack.tiktokAds?.hook3s}</p>
                  <p className="mt-1 whitespace-pre-wrap text-[11px] text-muted-foreground">
                    {adPack.tiktokAds?.script}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3 text-xs">
                  <p className="font-semibold text-foreground">LinkedIn Ads</p>
                  <p className="mt-1 font-medium text-foreground">{adPack.linkedinAds?.headline}</p>
                  <p className="mt-1 whitespace-pre-wrap text-[11px] text-muted-foreground">
                    {adPack.linkedinAds?.introText}
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
