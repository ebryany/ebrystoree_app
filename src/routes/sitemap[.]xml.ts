import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

import { createPublicClient } from "@/lib/supabase-public.server";
import { SITE_ORIGIN } from "@/lib/seo-url";

const BASE_URL = SITE_ORIGIN;

interface SitemapEntry {
  path: string;
  lastmod?: string | null;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: string;
}

const STATIC_ENTRIES: SitemapEntry[] = [
  { path: "/", changefreq: "daily", priority: "1.0" },
  { path: "/produk", changefreq: "daily", priority: "0.9" },
  { path: "/layanan", changefreq: "daily", priority: "0.9" },
  { path: "/terasppob", changefreq: "daily", priority: "0.8" },
  { path: "/artikel", changefreq: "weekly", priority: "0.8" },
  { path: "/bantuan", changefreq: "monthly", priority: "0.6" },
  { path: "/syarat-ketentuan", changefreq: "yearly", priority: "0.3" },
  { path: "/kebijakan-privasi", changefreq: "yearly", priority: "0.3" },
  { path: "/kebijakan-refund", changefreq: "yearly", priority: "0.3" },
];

function escapeXml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function toIsoDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

async function dynamicEntries(): Promise<SitemapEntry[]> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const supabase = createPublicClient() as any;
    const [products, services, articles, stores] = await Promise.all([
      supabase
        .from("digital_products")
        .select("slug, updated_at")
        .eq("status", "published")
        .is("deleted_at", null)
        .eq("is_test_data", false)
        .limit(500),
      supabase
        .from("services")
        .select("slug, updated_at")
        .eq("status", "published")
        .is("deleted_at", null)
        .eq("is_test_data", false)
        .limit(300),
      supabase
        .from("articles")
        .select("slug, updated_at, published_at")
        .eq("status", "published")
        .is("deleted_at", null)
        .limit(300),
      supabase
        .from("stores")
        .select("slug, updated_at")
        .eq("status", "active")
        .limit(300),
    ]);

    type Row = { slug?: string | null; updated_at?: string | null; published_at?: string | null };
    const mapRows = (
      rows: Row[] | null | undefined,
      prefix: string,
      priority: string,
      changefreq: SitemapEntry["changefreq"] = "weekly",
    ): SitemapEntry[] =>
      (rows ?? [])
        .filter((row) => Boolean(row.slug && row.slug.trim()))
        .map((row) => ({
          path: `${prefix}/${encodeURIComponent(String(row.slug).trim())}`,
          lastmod: toIsoDate(row.updated_at ?? row.published_at),
          changefreq,
          priority,
        }));

    return [
      ...mapRows(products.data, "/produk", "0.8", "weekly"),
      ...mapRows(services.data, "/layanan", "0.8", "weekly"),
      ...mapRows(stores.data, "/toko", "0.7", "weekly"),
      ...mapRows(articles.data, "/artikel", "0.7", "monthly"),
    ];
  } catch {
    return [];
  }
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const entries = [...STATIC_ENTRIES, ...(await dynamicEntries())];
        const seen = new Set<string>();
        const unique = entries.filter((e) => {
          if (seen.has(e.path)) return false;
          seen.add(e.path);
          return true;
        });

        const urls = unique.map((e) =>
          [
            `  <url>`,
            `    <loc>${escapeXml(`${BASE_URL}${e.path}`)}</loc>`,
            e.lastmod ? `    <lastmod>${e.lastmod}</lastmod>` : null,
            e.changefreq ? `    <changefreq>${e.changefreq}</changefreq>` : null,
            e.priority ? `    <priority>${e.priority}</priority>` : null,
            `  </url>`,
          ]
            .filter(Boolean)
            .join("\n"),
        );

        const xml = [
          `<?xml version="1.0" encoding="UTF-8"?>`,
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
          ...urls,
          `</urlset>`,
        ].join("\n");

        return new Response(xml, {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=1800",
          },
        });
      },
    },
  },
});
