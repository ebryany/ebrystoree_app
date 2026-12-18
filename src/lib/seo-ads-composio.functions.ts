/**
 * Server Functions terpadu untuk SEO & Multi-Ads Command Center (`/see/seo`)
 * yang menjembatani Google Search Console, Google Analytics 4, Google Ads,
 * Meta Ads (FB/IG), TikTok Ads, dan LinkedIn Ads lewat 1 akun Composio.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SITE_ORIGIN } from "./seo-url";

type Ctx = { supabase: any; userId: string };

export const SEO_ADS_TOOLKIT_SLUGS = [
  "google_search_console",
  "google_analytics",
  "googleads",
  "metaads",
  "tiktok_ads",
  "linkedin_ads",
] as const;

export type SeoAdsToolkitSlug = (typeof SEO_ADS_TOOLKIT_SLUGS)[number];

async function canSeoAds(
  ctx: Ctx,
  permission: "admin.dashboard.view" | "settings.seo.update",
): Promise<boolean> {
  const { assertPermission } = await import("./authz.server");
  try {
    await assertPermission(ctx, permission, {
      endpoint: `serverFn:see:seo_ads:${permission}`,
      routeTemplate: "/see/seo",
    });
    return true;
  } catch {
    return false;
  }
}

function formatDateIso(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function unwrapComposioData(payload: Record<string, unknown>): Record<string, unknown> {
  const d = payload.data;
  if (d && typeof d === "object" && !Array.isArray(d)) {
    const inner = (d as Record<string, unknown>).response_data;
    if (inner && typeof inner === "object" && !Array.isArray(inner)) {
      return inner as Record<string, unknown>;
    }
    return d as Record<string, unknown>;
  }
  return payload;
}

/* -------------------------------------------------------------------------- */
/* 1. Status Koneksi Composio untuk 6 Toolkit Google SEO & Multi-Ads          */
/* -------------------------------------------------------------------------- */

export const getSeoAdsHubStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canSeoAds(ctx, "admin.dashboard.view"))) {
      return { forbidden: true as const };
    }

    const { listComposioConnectedAccounts, loadComposioStudioConfig } = await import(
      "./studio-composio.server"
    );
    const [cfg, accRes] = await Promise.all([
      loadComposioStudioConfig(),
      listComposioConnectedAccounts(),
    ]);

    const statusBySlug: Record<string, { status: string; accountId: string | null }> = {};
    for (const slug of SEO_ADS_TOOLKIT_SLUGS) {
      statusBySlug[slug] = { status: "NOT_CONNECTED", accountId: null };
    }
    for (const acc of accRes.accounts) {
      const s = acc.toolkitSlug.toLowerCase();
      if (!(s in statusBySlug)) continue;
      if (statusBySlug[s]!.status !== "ACTIVE" || acc.status === "ACTIVE") {
        statusBySlug[s] = { status: acc.status, accountId: acc.id };
      }
    }

    return {
      forbidden: false as const,
      composioConfigured: cfg.configured,
      keyMode: cfg.keyMode,
      keyMasked: cfg.keyMasked,
      apiError: accRes.error,
      toolkits: statusBySlug,
      siteOrigin: SITE_ORIGIN.replace(/\/+$/, ""),
    };
  });

const connectToolkitSchema = z
  .object({
    toolkitSlug: z.enum(SEO_ADS_TOOLKIT_SLUGS),
  })
  .strict();

export const connectSeoAdsToolkit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => connectToolkitSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const ctx = context as Ctx;
    if (!(await canSeoAds(ctx, "settings.seo.update"))) {
      return { ok: false as const, error: "Izin settings.seo.update diperlukan." };
    }
    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "promo.oauth.connect");
    if (limited) return { ok: false as const, error: limited.error };

    const { createComposioConnectLink } = await import("./studio-composio.server");
    return createComposioConnectLink({
      toolkitSlug: data.toolkitSlug,
      callbackUrl: `${SITE_ORIGIN.replace(/\/+$/, "")}/see/seo`,
    });
  });

/* -------------------------------------------------------------------------- */
/* 2. Google Search Console (Sites, Keywords, Quick Wins, Inspect, Sitemap)   */
/* -------------------------------------------------------------------------- */

const gscQuerySchema = z
  .object({
    siteUrl: z.string().trim().max(260).optional(),
    days: z.number().int().min(7).max(90).default(28),
  })
  .strict();

export const fetchGoogleSearchConsoleReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => gscQuerySchema.parse(raw))
  .handler(async ({ context, data }) => {
    const ctx = context as Ctx;
    if (!(await canSeoAds(ctx, "admin.dashboard.view"))) {
      return { ok: false as const, error: "Tidak memiliki akses." };
    }

    const { executeComposioTool } = await import("./studio-composio.server");
    const sitesRes = await executeComposioTool({
      toolSlug: "GOOGLE_SEARCH_CONSOLE_LIST_SITES",
      arguments: {},
    });
    if (!sitesRes.ok) {
      return { ok: false as const, error: sitesRes.error };
    }

    const sitesData = unwrapComposioData(sitesRes.data);
    const rawSites = (
      Array.isArray(sitesData.siteEntry)
        ? sitesData.siteEntry
        : Array.isArray(sitesData.sites)
          ? sitesData.sites
          : []
    ) as Array<{ siteUrl?: string; permissionLevel?: string }>;

    const sites = rawSites
      .map((s) => ({
        siteUrl: String(s.siteUrl ?? ""),
        permissionLevel: String(s.permissionLevel ?? "siteOwner"),
      }))
      .filter((s) => Boolean(s.siteUrl));

    const selectedSite =
      (data.siteUrl?.trim() ? normalizeGscSiteUrl(data.siteUrl) : "") ||
      sites.find((s) => s.siteUrl.includes("ebrystore"))?.siteUrl ||
      sites[0]?.siteUrl ||
      `${SITE_ORIGIN.replace(/\/+$/, "")}/`;

    const startDate = formatDateIso(data.days);
    const endDate = formatDateIso(1);

    const [kwRes, pagesRes, sitemapsRes] = await Promise.all([
      executeComposioTool({
        toolSlug: "GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY",
        arguments: {
          site_url: selectedSite,
          start_date: startDate,
          end_date: endDate,
          dimensions: ["query"],
          row_limit: 50,
        },
      }),
      executeComposioTool({
        toolSlug: "GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY",
        arguments: {
          site_url: selectedSite,
          start_date: startDate,
          end_date: endDate,
          dimensions: ["page"],
          row_limit: 25,
        },
      }),
      executeComposioTool({
        toolSlug: "GOOGLE_SEARCH_CONSOLE_LIST_SITEMAPS",
        arguments: { site_url: selectedSite },
      }),
    ]);

    type GscRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };
    const parseRows = (res: Awaited<ReturnType<typeof executeComposioTool>>): GscRow[] => {
      if (!res.ok) return [];
      const u = unwrapComposioData(res.data);
      const rows = (Array.isArray(u.rows) ? u.rows : []) as Array<{
        keys?: string[];
        clicks?: number;
        impressions?: number;
        ctr?: number;
        position?: number;
      }>;
      return rows.map((r) => ({
        key: String(r.keys?.[0] ?? ""),
        clicks: Number(r.clicks ?? 0),
        impressions: Number(r.impressions ?? 0),
        ctr: Number(r.ctr ?? 0),
        position: Number(r.position ?? 0),
      }));
    };

    const keywords = parseRows(kwRes);
    const pages = parseRows(pagesRes);

    const totalClicks = keywords.reduce((s, r) => s + r.clicks, 0);
    const totalImpressions = keywords.reduce((s, r) => s + r.impressions, 0);
    const avgCtr = totalImpressions > 0 ? totalClicks / totalImpressions : 0;
    const avgPosition =
      keywords.length > 0 ? keywords.reduce((s, r) => s + r.position, 0) / keywords.length : 0;

    // Quick Wins: kata kunci di posisi 4-15 dengan impresi tinggi tapi CTR masih bisa didongkrak
    const quickWins = keywords
      .filter((k) => k.position >= 4 && k.position <= 15 && k.impressions >= 10)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 12);

    const sitemapsData = sitemapsRes.ok ? unwrapComposioData(sitemapsRes.data) : {};
    const sitemaps = (Array.isArray(sitemapsData.sitemap) ? sitemapsData.sitemap : []) as Array<{
      path?: string;
      lastSubmitted?: string;
      warnings?: string | number;
      errors?: string | number;
    }>;

    return {
      ok: true as const,
      sites,
      selectedSite,
      dateRange: { startDate, endDate },
      totals: { totalClicks, totalImpressions, avgCtr, avgPosition },
      keywords,
      quickWins,
      pages,
      sitemaps: sitemaps.map((sm) => ({
        path: String(sm.path ?? ""),
        lastSubmitted: sm.lastSubmitted ? String(sm.lastSubmitted) : null,
        warnings: Number(sm.warnings ?? 0),
        errors: Number(sm.errors ?? 0),
      })),
      warning: !kwRes.ok ? kwRes.error : undefined,
    };
  });

function normalizeGscSiteUrl(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (s.startsWith("sc-domain:")) return s;
  if (/^https?:\/\//i.test(s) && !s.endsWith("/")) {
    return `${s}/`;
  }
  return s;
}

export const listGoogleSearchConsoleSites = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canSeoAds(ctx, "admin.dashboard.view"))) {
      return { ok: false as const, sites: [] as Array<{ siteUrl: string; permissionLevel: string }> };
    }
    const { executeComposioTool } = await import("./studio-composio.server");
    const sitesRes = await executeComposioTool({
      toolSlug: "GOOGLE_SEARCH_CONSOLE_LIST_SITES",
      arguments: {},
    });
    if (!sitesRes.ok) {
      return { ok: false as const, error: sitesRes.error, sites: [] as Array<{ siteUrl: string; permissionLevel: string }> };
    }
    const sitesData = unwrapComposioData(sitesRes.data);
    const rawSites = (
      Array.isArray(sitesData.siteEntry)
        ? sitesData.siteEntry
        : Array.isArray(sitesData.sites)
          ? sitesData.sites
          : []
    ) as Array<{ siteUrl?: string; permissionLevel?: string }>;
    const sites = rawSites
      .map((s) => ({
        siteUrl: String(s.siteUrl ?? ""),
        permissionLevel: String(s.permissionLevel ?? "siteOwner"),
      }))
      .filter((s) => Boolean(s.siteUrl));
    return { ok: true as const, sites };
  });

const gscInspectSchema = z
  .object({
    siteUrl: z.string().trim().min(4).max(260),
    inspectionUrl: z.string().trim().url().max(400),
  })
  .strict();

export const inspectUrlInGoogleSearchConsole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => gscInspectSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const ctx = context as Ctx;
    if (!(await canSeoAds(ctx, "admin.dashboard.view"))) {
      return { ok: false as const, error: "Tidak memiliki akses." };
    }
    const normalizedSite = normalizeGscSiteUrl(data.siteUrl);
    const { executeComposioTool } = await import("./studio-composio.server");
    const res = await executeComposioTool({
      toolSlug: "GOOGLE_SEARCH_CONSOLE_INSPECT_URL",
      arguments: {
        site_url: normalizedSite,
        inspection_url: data.inspectionUrl,
      },
    });
    if (!res.ok) return res;
    const u = unwrapComposioData(res.data);
    const ir = (u.inspectionResult ?? u) as Record<string, any>;
    const idx = ir.indexStatusResult ?? {};
    return {
      ok: true as const,
      verdict: String(idx.verdict ?? "UNKNOWN"),
      coverageState: String(idx.coverageState ?? "Tidak diketahui"),
      lastCrawlTime: typeof idx.lastCrawlTime === "string" ? idx.lastCrawlTime : null,
      googleCanonical: typeof idx.googleCanonical === "string" ? idx.googleCanonical : null,
      userCanonical: typeof idx.userCanonical === "string" ? idx.userCanonical : null,
      robotsTxtState: String(idx.robotsTxtState ?? "-"),
    };
  });

const gscSubmitSitemapSchema = z
  .object({
    siteUrl: z.string().trim().min(4).max(260),
    feedpath: z.string().trim().url().max(400).optional(),
  })
  .strict();

export const submitSitemapToGoogleSearchConsole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => gscSubmitSitemapSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const ctx = context as Ctx;
    if (!(await canSeoAds(ctx, "settings.seo.update"))) {
      return { ok: false as const, error: "Izin settings.seo.update diperlukan." };
    }
    const normalizedSite = normalizeGscSiteUrl(data.siteUrl);
    const derivedFeedpath = normalizedSite.startsWith("http")
      ? `${normalizedSite.replace(/\/+$/, "")}/sitemap.xml`
      : `${SITE_ORIGIN.replace(/\/+$/, "")}/sitemap.xml`;
    const feedpath = data.feedpath || derivedFeedpath;
    const { executeComposioTool } = await import("./studio-composio.server");
    const res = await executeComposioTool({
      toolSlug: "GOOGLE_SEARCH_CONSOLE_SUBMIT_SITEMAP",
      arguments: { site_url: normalizedSite, feedpath },
    });
    if (!res.ok) {
      const lower = res.error.toLowerCase();
      if (lower.includes("403") || lower.includes("permission")) {
        return {
          ok: false as const,
          error: `Properti "${normalizedSite}" belum terverifikasi di Google Search Console Anda. Pilih properti terverifikasi di bawah input atau tambahkan dulu di search.google.com/search-console. (${res.error})`,
        };
      }
      return res;
    }
    return { ok: true as const, feedpath };
  });

/* -------------------------------------------------------------------------- */
/* 3. Google Analytics 4 (Properties, Traffic Report, Real-Time)              */
/* -------------------------------------------------------------------------- */

const ga4Schema = z
  .object({
    propertyId: z.string().trim().max(80).optional(),
    days: z.number().int().min(7).max(90).default(28),
  })
  .strict();

export const fetchGoogleAnalyticsReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => ga4Schema.parse(raw))
  .handler(async ({ context, data }) => {
    const ctx = context as Ctx;
    if (!(await canSeoAds(ctx, "admin.dashboard.view"))) {
      return { ok: false as const, error: "Tidak memiliki akses." };
    }
    const { executeComposioTool } = await import("./studio-composio.server");

    let properties: Array<{ name: string; displayName: string }> = [];
    const propsRes = await executeComposioTool({
      toolSlug: "GOOGLE_ANALYTICS_LIST_PROPERTIES_FILTERED",
      arguments: { filter: "ancestor:accounts/-", pageSize: 25 },
    });
    if (propsRes.ok) {
      const u = unwrapComposioData(propsRes.data);
      const raw = (Array.isArray(u.properties) ? u.properties : []) as Array<{
        name?: string;
        displayName?: string;
      }>;
      properties = raw
        .filter((p) => Boolean(p.name))
        .map((p) => ({ name: String(p.name), displayName: String(p.displayName ?? p.name) }));
    }

    const rawProp = data.propertyId?.trim() || properties[0]?.name || "";
    const property = rawProp ? (rawProp.startsWith("properties/") ? rawProp : `properties/${rawProp}`) : "";

    if (!property) {
      return {
        ok: false as const,
        error:
          "Properti GA4 belum ditemukan otomatis. Pastikan akun Google Analytics terhubung di Composio atau masukkan Property ID GA4 (mis. 123456789).",
      };
    }

    const [channelsRes, pagesRes, realtimeRes] = await Promise.all([
      executeComposioTool({
        toolSlug: "GOOGLE_ANALYTICS_RUN_REPORT",
        arguments: {
          property,
          dateRanges: [{ startDate: `${data.days}daysAgo`, endDate: "today" }],
          dimensions: [{ name: "sessionDefaultChannelGroup" }],
          metrics: [{ name: "sessions" }, { name: "activeUsers" }, { name: "screenPageViews" }],
          limit: 15,
        },
      }),
      executeComposioTool({
        toolSlug: "GOOGLE_ANALYTICS_RUN_REPORT",
        arguments: {
          property,
          dateRanges: [{ startDate: `${data.days}daysAgo`, endDate: "today" }],
          dimensions: [{ name: "pagePath" }],
          metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }],
          limit: 15,
        },
      }),
      executeComposioTool({
        toolSlug: "GOOGLE_ANALYTICS_RUN_REALTIME_REPORT",
        arguments: {
          property,
          metrics: [{ name: "activeUsers" }],
        },
      }),
    ]);

    const parseGaRows = (res: Awaited<ReturnType<typeof executeComposioTool>>) => {
      if (!res.ok) return [];
      const u = unwrapComposioData(res.data);
      const rows = (Array.isArray(u.rows) ? u.rows : []) as Array<{
        dimensionValues?: Array<{ value?: string }>;
        metricValues?: Array<{ value?: string }>;
      }>;
      return rows.map((r) => ({
        label: String(r.dimensionValues?.[0]?.value ?? "(unknown)"),
        m0: Number(r.metricValues?.[0]?.value ?? 0),
        m1: Number(r.metricValues?.[1]?.value ?? 0),
        m2: Number(r.metricValues?.[2]?.value ?? 0),
      }));
    };

    const channels = parseGaRows(channelsRes).map((r) => ({
      channel: r.label,
      sessions: r.m0,
      users: r.m1,
      pageViews: r.m2,
    }));
    const topPages = parseGaRows(pagesRes).map((r) => ({
      path: r.label,
      pageViews: r.m0,
      users: r.m1,
    }));

    let realtimeActiveUsers = 0;
    if (realtimeRes.ok) {
      const u = unwrapComposioData(realtimeRes.data);
      const rows = (Array.isArray(u.rows) ? u.rows : []) as Array<{ metricValues?: Array<{ value?: string }> }>;
      realtimeActiveUsers = Number(rows[0]?.metricValues?.[0]?.value ?? 0);
    }

    return {
      ok: true as const,
      properties,
      selectedProperty: property,
      realtimeActiveUsers,
      totals: {
        sessions: channels.reduce((s, c) => s + c.sessions, 0),
        users: channels.reduce((s, c) => s + c.users, 0),
        pageViews: channels.reduce((s, c) => s + c.pageViews, 0),
      },
      channels,
      topPages,
      warning: !channelsRes.ok ? channelsRes.error : undefined,
    };
  });

/* -------------------------------------------------------------------------- */
/* 4. Multi-Channel Ads Hub (Google Ads + Meta Ads + TikTok + LinkedIn Ads)   */
/* -------------------------------------------------------------------------- */

export type UnifiedAdCampaignRow = {
  platform: "googleads" | "metaads" | "tiktok_ads" | "linkedin_ads";
  platformLabel: string;
  accountId: string;
  campaignId: string;
  campaignName: string;
  status: string;
  spend: number;
  currency: string;
  impressions: number;
  clicks: number;
  ctr: number;
  cpc: number;
  conversions: number;
  canToggleStatus: boolean;
};

const unifiedAdsSchema = z
  .object({
    days: z.number().int().min(7).max(90).default(30),
    googleCustomerId: z.string().trim().max(40).optional(),
  })
  .strict();

export const fetchUnifiedAdsReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => unifiedAdsSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const ctx = context as Ctx;
    if (!(await canSeoAds(ctx, "admin.dashboard.view"))) {
      return { ok: false as const, error: "Tidak memiliki akses." };
    }

    const { executeComposioTool, listComposioConnectedAccounts } = await import(
      "./studio-composio.server"
    );
    const accRes = await listComposioConnectedAccounts();
    const activeSlugs = new Set(
      accRes.accounts.filter((a) => a.status === "ACTIVE").map((a) => a.toolkitSlug.toLowerCase()),
    );

    const campaigns: UnifiedAdCampaignRow[] = [];
    const platformNotes: Record<string, string> = {};
    const startDate = formatDateIso(data.days);
    const endDate = formatDateIso(0);

    // 1) Google Ads (GAQL)
    if (activeSlugs.has("googleads")) {
      let customerId = (data.googleCustomerId ?? "").replace(/\D/g, "");
      if (!customerId) {
        const subRes = await executeComposioTool({ toolSlug: "GOOGLEADS_LIST_SUB_ACCOUNTS", arguments: {} });
        if (subRes.ok) {
          const blob = JSON.stringify(subRes.data);
          customerId = blob.match(/"(?:customer_id|customerId|id)"\s*:\s*"?(\d{8,12})"?/)?.[1] ?? "";
        }
      }
      const gaql =
        "SELECT campaign.id, campaign.name, campaign.status, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM campaign WHERE segments.date DURING LAST_30_DAYS ORDER BY metrics.cost_micros DESC LIMIT 25";
      const qRes = await executeComposioTool({
        toolSlug: "GOOGLEADS_SEARCH_GAQL",
        arguments: {
          query: gaql,
          ...(customerId ? { customer_id: customerId } : {}),
        },
      });
      if (qRes.ok) {
        const u = unwrapComposioData(qRes.data);
        const rows = (Array.isArray(u.results) ? u.results : []) as Array<Record<string, any>>;
        for (const r of rows) {
          const impressions = Number(r.metrics?.impressions ?? 0);
          const clicks = Number(r.metrics?.clicks ?? 0);
          const spend = Number(r.metrics?.costMicros ?? r.metrics?.cost_micros ?? 0) / 1_000_000;
          campaigns.push({
            platform: "googleads",
            platformLabel: "Google Ads",
            accountId: customerId || "googleads",
            campaignId: String(r.campaign?.id ?? ""),
            campaignName: String(r.campaign?.name ?? "Google Campaign"),
            status: String(r.campaign?.status ?? "ENABLED"),
            spend,
            currency: "IDR",
            impressions,
            clicks,
            ctr: impressions > 0 ? clicks / impressions : 0,
            cpc: clicks > 0 ? spend / clicks : 0,
            conversions: Number(r.metrics?.conversions ?? 0),
            canToggleStatus: false,
          });
        }
        platformNotes.googleads = `${rows.length} kampanye dimuat.`;
      } else {
        platformNotes.googleads = qRes.error;
      }
    } else {
      platformNotes.googleads = "Belum terhubung.";
    }

    // 2) Meta Ads (Facebook + Instagram Ads)
    if (activeSlugs.has("metaads")) {
      const accList = await executeComposioTool({
        toolSlug: "METAADS_GET_AD_ACCOUNTS",
        arguments: { fields: "id,name,currency,account_status", limit: 10 },
      });
      if (accList.ok) {
        const u = unwrapComposioData(accList.data);
        const accounts = (Array.isArray(u.data) ? u.data : []) as Array<{ id?: string; currency?: string }>;
        const primary = accounts[0];
        if (primary?.id) {
          const [campsRes, insRes] = await Promise.all([
            executeComposioTool({
              toolSlug: "METAADS_LIST_CAMPAIGNS",
              arguments: {
                ad_account_id: primary.id,
                fields: "id,name,status,effective_status",
                limit: 25,
              },
            }),
            executeComposioTool({
              toolSlug: "METAADS_GET_INSIGHTS",
              arguments: {
                object_id: primary.id,
                level: "campaign",
                fields: "campaign_id,campaign_name,impressions,clicks,spend,actions",
                time_range: { since: startDate, until: endDate },
                limit: 25,
              },
            }),
          ]);
          const campRows = campsRes.ok
            ? ((unwrapComposioData(campsRes.data).data ?? []) as Array<Record<string, any>>)
            : [];
          const insRows = insRes.ok
            ? ((unwrapComposioData(insRes.data).data ?? []) as Array<Record<string, any>>)
            : [];
          const insMap = new Map<string, Record<string, any>>(
            insRows.map((i) => [String(i.campaign_id ?? ""), i]),
          );
          for (const c of campRows) {
            const ins = insMap.get(String(c.id ?? "")) ?? {};
            const impressions = Number(ins.impressions ?? 0);
            const clicks = Number(ins.clicks ?? 0);
            const spend = Number(ins.spend ?? 0);
            const actions = Array.isArray(ins.actions) ? ins.actions : [];
            const conv = actions
              .filter((a: { action_type?: string }) =>
                /purchase|lead|complete_registration|checkout/i.test(String(a.action_type ?? "")),
              )
              .reduce((sum: number, a: { value?: string | number }) => sum + Number(a.value ?? 0), 0);
            campaigns.push({
              platform: "metaads",
              platformLabel: "Meta Ads (FB/IG)",
              accountId: primary.id,
              campaignId: String(c.id ?? ""),
              campaignName: String(c.name ?? "Meta Campaign"),
              status: String(c.effective_status ?? c.status ?? "UNKNOWN"),
              spend,
              currency: String(primary.currency ?? "IDR"),
              impressions,
              clicks,
              ctr: impressions > 0 ? clicks / impressions : 0,
              cpc: clicks > 0 ? spend / clicks : 0,
              conversions: conv,
              canToggleStatus: true,
            });
          }
          platformNotes.metaads = `${campRows.length} kampanye dari ${primary.id}.`;
        } else {
          platformNotes.metaads = "Akun Meta terhubung, tetapi belum ada Ad Account aktif.";
        }
      } else {
        platformNotes.metaads = accList.error;
      }
    } else {
      platformNotes.metaads = "Belum terhubung.";
    }

    // 3) TikTok Ads
    if (activeSlugs.has("tiktok_ads")) {
      const advRes = await executeComposioTool({
        toolSlug: "TIKTOK_ADS_GET_ADVERTISER_ACCOUNTS",
        arguments: {},
      });
      if (advRes.ok) {
        const blob = JSON.stringify(advRes.data);
        const advId = blob.match(/"advertiser_id"\s*:\s*"?(\d+)"?/)?.[1] ?? "";
        if (advId) {
          const rep = await executeComposioTool({
            toolSlug: "TIKTOK_ADS_GET_REPORT_INTEGRATED",
            arguments: {
              advertiser_id: advId,
              report_type: "BASIC",
              data_level: "AUCTION_CAMPAIGN",
              dimensions: ["campaign_id"],
              metrics: ["campaign_name", "spend", "impressions", "clicks", "conversion"],
              start_date: startDate,
              end_date: endDate,
              page_size: 25,
            },
          });
          if (rep.ok) {
            const u = unwrapComposioData(rep.data);
            const list = (Array.isArray(u.list) ? u.list : []) as Array<Record<string, any>>;
            for (const row of list) {
              const m = row.metrics ?? {};
              const impressions = Number(m.impressions ?? 0);
              const clicks = Number(m.clicks ?? 0);
              const spend = Number(m.spend ?? 0);
              campaigns.push({
                platform: "tiktok_ads",
                platformLabel: "TikTok Ads",
                accountId: advId,
                campaignId: String(row.dimensions?.campaign_id ?? ""),
                campaignName: String(m.campaign_name ?? "TikTok Campaign"),
                status: "ACTIVE",
                spend,
                currency: "IDR",
                impressions,
                clicks,
                ctr: impressions > 0 ? clicks / impressions : 0,
                cpc: clicks > 0 ? spend / clicks : 0,
                conversions: Number(m.conversion ?? 0),
                canToggleStatus: false,
              });
            }
            platformNotes.tiktok_ads = `${list.length} kampanye dimuat.`;
          } else {
            platformNotes.tiktok_ads = rep.error;
          }
        } else {
          platformNotes.tiktok_ads = "Belum ada Advertiser ID TikTok Ads.";
        }
      } else {
        platformNotes.tiktok_ads = advRes.error;
      }
    } else {
      platformNotes.tiktok_ads = "Belum terhubung.";
    }

    // 4) LinkedIn Ads
    if (activeSlugs.has("linkedin_ads")) {
      const accResLi = await executeComposioTool({
        toolSlug: "LINKEDIN_ADS_SEARCH_AD_ACCOUNTS",
        arguments: { page_size: 10 },
      });
      if (accResLi.ok) {
        const u = unwrapComposioData(accResLi.data);
        const elements = (Array.isArray(u.elements) ? u.elements : []) as Array<{ id?: string | number; name?: string }>;
        const firstAcc = elements[0];
        if (firstAcc?.id) {
          const now = new Date();
          const past = new Date(Date.now() - data.days * 86_400_000);
          const rep = await executeComposioTool({
            toolSlug: "LINKEDIN_ADS_GET_AD_ANALYTICS",
            arguments: {
              q: "analytics",
              pivot: "CAMPAIGN",
              accounts: [`urn:li:sponsoredAccount:${firstAcc.id}`],
              dateRange: {
                start: { year: past.getUTCFullYear(), month: past.getUTCMonth() + 1, day: past.getUTCDate() },
                end: { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1, day: now.getUTCDate() },
              },
              timeGranularity: "ALL",
            },
          });
          if (rep.ok) {
            const ru = unwrapComposioData(rep.data);
            const rows = (Array.isArray(ru.elements) ? ru.elements : []) as Array<Record<string, any>>;
            for (const r of rows) {
              const impressions = Number(r.impressions ?? 0);
              const clicks = Number(r.clicks ?? 0);
              const spend = Number(r.costInLocalCurrency ?? r.costInUsd ?? 0);
              campaigns.push({
                platform: "linkedin_ads",
                platformLabel: "LinkedIn Ads",
                accountId: String(firstAcc.id),
                campaignId: String(r.pivotValues?.[0] ?? ""),
                campaignName: String(r.pivotValues?.[0] ?? "LinkedIn Campaign"),
                status: "ACTIVE",
                spend,
                currency: "USD",
                impressions,
                clicks,
                ctr: impressions > 0 ? clicks / impressions : 0,
                cpc: clicks > 0 ? spend / clicks : 0,
                conversions: Number(r.externalWebsiteConversions ?? 0),
                canToggleStatus: false,
              });
            }
            platformNotes.linkedin_ads = `${rows.length} baris analitik dimuat.`;
          } else {
            platformNotes.linkedin_ads = rep.error;
          }
        } else {
          platformNotes.linkedin_ads = "Belum ada Ad Account LinkedIn Ads.";
        }
      } else {
        platformNotes.linkedin_ads = accResLi.error;
      }
    } else {
      platformNotes.linkedin_ads = "Belum terhubung.";
    }

    const totalSpend = campaigns.reduce((s, c) => s + c.spend, 0);
    const totalImpressions = campaigns.reduce((s, c) => s + c.impressions, 0);
    const totalClicks = campaigns.reduce((s, c) => s + c.clicks, 0);
    const totalConversions = campaigns.reduce((s, c) => s + c.conversions, 0);

    return {
      ok: true as const,
      dateRange: { startDate, endDate },
      totals: {
        totalSpend,
        totalImpressions,
        totalClicks,
        blendedCtr: totalImpressions > 0 ? totalClicks / totalImpressions : 0,
        blendedCpc: totalClicks > 0 ? totalSpend / totalClicks : 0,
        totalConversions,
      },
      campaigns,
      platformNotes,
    };
  });

const toggleMetaStatusSchema = z
  .object({
    objectId: z.string().trim().regex(/^\d{5,30}$/, "ID kampanye Meta tidak valid."),
    status: z.enum(["ACTIVE", "PAUSED"]),
  })
  .strict();

export const toggleMetaAdCampaignStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => toggleMetaStatusSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const ctx = context as Ctx;
    if (!(await canSeoAds(ctx, "settings.seo.update"))) {
      return { ok: false as const, error: "Izin settings.seo.update diperlukan." };
    }
    const { executeComposioTool } = await import("./studio-composio.server");
    const res = await executeComposioTool({
      toolSlug: "METAADS_SET_AD_OBJECT_STATUS",
      arguments: { object_id: data.objectId, status: data.status },
    });
    if (!res.ok) return res;
    return { ok: true as const, status: data.status };
  });

/* -------------------------------------------------------------------------- */
/* 5. 1-Klik AI SEO Fixer & Multi-Platform Ads Copy Generator (9Router)       */
/* -------------------------------------------------------------------------- */

const aiSeoAdsSchema = z
  .object({
    mode: z.enum(["seo_fix", "ads_pack"]),
    targetUrlOrTopic: z.string().trim().min(2).max(300),
    contextNote: z.string().trim().max(1200).optional(),
  })
  .strict();

export const generateAiSeoOrAdPack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => aiSeoAdsSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const ctx = context as Ctx;
    if (!(await canSeoAds(ctx, "admin.dashboard.view"))) {
      return { ok: false as const, error: "Tidak memiliki akses." };
    }
    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "promo.ai.generate");
    if (limited) return { ok: false as const, error: limited.error };

    const { loadAiSystemSnapshot } = await import("./ai-system.server");
    const { verifySafeAiOutboundUrl } = await import("./ai-product-image.server");

    const snap = await loadAiSystemSnapshot().catch(() => null);
    const verifiedBase = snap ? await verifySafeAiOutboundUrl(snap.baseUrl).catch(() => null) : null;

    const systemPrompt =
      data.mode === "seo_fix"
        ? [
            "Kamu adalah Technical SEO Specialist untuk Ebrystore (https://app.ebrystore.my.id).",
            "Kembalikan HANYA JSON object valid dengan kunci persis:",
            '{"title":"48-58 char tajam","metaDescription":"135-155 char mengundang klik","h1":"1 H1 jelas","keywords":["kw1","kw2","kw3","kw4","kw5"],"schemaJsonLd":"string JSON-LD valid Product/WebPage/Article"}',
          ].join("\n")
        : [
            "Kamu adalah Performance Marketing & Paid Ads Strategist untuk Ebrystore (https://app.ebrystore.my.id).",
            "Buat paket iklan lengkap siap pasang untuk Google Search Ads, Meta Ads (FB/IG), TikTok Ads, dan LinkedIn Ads.",
            "Kembalikan HANYA JSON object valid dengan kunci persis:",
            '{"googleAds":{"headlines":["maks 30 char","maks 30 char","maks 30 char"],"descriptions":["maks 90 char","maks 90 char"],"keywords":["kw exact 1","kw exact 2","kw exact 3","kw exact 4"],"negativeKeywords":["gratis bajakan","crack"]},"metaAds":{"hook":"kalimat pembuka 1 baris","primaryText":"copy 3-4 baris konversi tinggi","headline":"maks 40 char"},"tiktokAds":{"hook3s":"hook 3 detik pertama","script":"skrip singkat 15-20 detik"},"linkedinAds":{"introText":"copy profesional B2B/Founder","headline":"maks 70 char"}}',
          ].join("\n");

    let parsedResult: Record<string, unknown> | null = null;
    if (snap && !snap.killSwitch && snap.hasApiKey && verifiedBase && verifiedBase.ok) {
      const models = Array.from(
        new Set([snap.defaultModel, ...snap.fallbackModels].filter((m): m is string => Boolean(m?.trim()))),
      ).slice(0, 2);
      for (const model of models) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 25_000);
        try {
          const res = await fetch(`${verifiedBase.url}/chat/completions`, {
            method: "POST",
            redirect: "error",
            signal: controller.signal,
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${snap.apiKey}`,
            },
            body: JSON.stringify({
              model,
              temperature: 0.35,
              max_tokens: 1400,
              messages: [
                { role: "system", content: systemPrompt },
                {
                  role: "user",
                  content: JSON.stringify({
                    target: data.targetUrlOrTopic,
                    note: data.contextNote ?? "",
                  }),
                },
              ],
            }),
          });
          if (!res.ok) continue;
          const j = (await res.json().catch(() => null)) as Record<string, any> | null;
          const content = String(j?.choices?.[0]?.message?.content ?? "").trim();
          const first = content.indexOf("{");
          const last = content.lastIndexOf("}");
          if (first >= 0 && last > first) {
            parsedResult = JSON.parse(content.slice(first, last + 1)) as Record<string, unknown>;
            break;
          }
        } catch {
          // Coba model cadangan
        } finally {
          clearTimeout(timer);
        }
      }
    }

    if (!parsedResult) {
      parsedResult =
        data.mode === "seo_fix"
          ? {
              title: `${data.targetUrlOrTopic.slice(0, 38)} | Ebrystore`,
              metaDescription: `Dapatkan ${data.targetUrlOrTopic.slice(0, 70)} dengan checkout QRIS instan dan perlindungan Escrow aman di Ebrystore.`,
              h1: data.targetUrlOrTopic.slice(0, 60),
              keywords: ["ebrystore", "produk digital", "escrow aman", "qris instan", data.targetUrlOrTopic.slice(0, 30)],
              schemaJsonLd: JSON.stringify(
                {
                  "@context": "https://schema.org",
                  "@type": "WebPage",
                  name: data.targetUrlOrTopic,
                  url: `${SITE_ORIGIN.replace(/\/+$/, "")}${data.targetUrlOrTopic.startsWith("/") ? data.targetUrlOrTopic : "/"}`,
                },
                null,
                2,
              ),
            }
          : {
              googleAds: {
                headlines: ["Ebrystore Produk Digital", "Bayar QRIS Instan & Escrow", "Unduh Langsung 24 Jam"],
                descriptions: [
                  `Belanja ${data.targetUrlOrTopic.slice(0, 40)} siap pakai dengan Escrow otomatis di Ebrystore.`,
                  "Pembayaran QRIS cepat, toko terverifikasi, tanpa tunggu lama.",
                ],
                keywords: [`"${data.targetUrlOrTopic.slice(0, 30)}"`, "[ebrystore]", "marketplace produk digital indonesia", "jasa escrow aman"],
                negativeKeywords: ["gratis ilegal", "crack", "bajakan"],
              },
              metaAds: {
                hook: `Masih repot cari ${data.targetUrlOrTopic.slice(0, 45)} yang langsung siap pakai?`,
                primaryText: `Di Ebrystore, kamu bisa langsung belanja ${data.targetUrlOrTopic}, bayar lewat QRIS otomatis, dan semua transaksi dilindungi Escrow.\n\nCek katalog lengkapnya sekarang di app.ebrystore.my.id.`,
                headline: "Belanja Digital Aman di Ebrystore",
              },
              tiktokAds: {
                hook3s: `Stop buang waktu berjam-jam! Coba ${data.targetUrlOrTopic.slice(0, 35)} langsung jadi di Ebrystore.`,
                script: `0-3s: Hook masalah harian.\n3-12s: Tunjukkan layar checkout QRIS 5 detik di app.ebrystore.my.id.\n12-18s: Tunjukkan file langsung terunduh + CTA klik link di bio.`,
              },
              linkedinAds: {
                introText: `Tim & kreator di Indonesia memakai Ebrystore untuk distribusi produk digital, layanan ber-Escrow, dan transaksi QRIS terotomasi. Pelajari ekosistemnya di app.ebrystore.my.id.`,
                headline: `Ebrystore: Ekosistem Digital & Escrow untuk ${data.targetUrlOrTopic.slice(0, 28)}`,
              },
            };
    }

    return { ok: true as const, mode: data.mode, result: parsedResult };
  });
