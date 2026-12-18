import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type Ctx = { supabase: any; userId: string };

async function canSeo(
  ctx: Ctx,
  permission: "admin.dashboard.view" | "settings.seo.update",
): Promise<boolean> {
  const { assertPermission } = await import("./authz.server");
  try {
    await assertPermission(ctx, permission, { endpoint: `serverFn:seo-audit:${permission}` });
    return true;
  } catch {
    return false;
  }
}

async function collectPaths(limit = 80): Promise<string[]> {
  const { createPublicClient } = await import("./supabase-public.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabase = createPublicClient() as any;

  const paths: string[] = [
    "/",
    "/produk",
    "/layanan",
    "/terasppob",
    "/artikel",
    "/bantuan",
    "/syarat-ketentuan",
    "/kebijakan-privasi",
    "/kebijakan-refund",
  ];

  try {
    const [products, services, articles, stores] = await Promise.all([
      supabase
        .from("digital_products")
        .select("slug")
        .eq("status", "published")
        .is("deleted_at", null)
        .eq("is_test_data", false)
        .limit(30),
      supabase
        .from("services")
        .select("slug")
        .eq("status", "published")
        .is("deleted_at", null)
        .eq("is_test_data", false)
        .limit(15),
      supabase
        .from("articles")
        .select("slug")
        .eq("status", "published")
        .is("deleted_at", null)
        .limit(15),
      supabase.from("stores").select("slug").eq("status", "active").limit(10),
    ]);
    for (const row of products.data ?? []) if (row.slug) paths.push(`/produk/${row.slug}`);
    for (const row of services.data ?? []) if (row.slug) paths.push(`/layanan/${row.slug}`);
    for (const row of stores.data ?? []) if (row.slug) paths.push(`/toko/${row.slug}`);
    for (const row of articles.data ?? []) if (row.slug) paths.push(`/artikel/${row.slug}`);
  } catch {
    // Gagal mengambil halaman dinamis: audit tetap jalan untuk halaman statis.
  }

  return Array.from(new Set(paths)).slice(0, limit);
}

export const runSeoAuditNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canSeo(ctx, "settings.seo.update"))) {
      return { ok: false as const, error: "Anda tidak punya izin menjalankan audit SEO." };
    }

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "seo.audit");
    if (limited) return { ok: false as const, error: limited.error };

    const baseUrl = process.env["SITE_URL"] ?? "https://app.ebrystore.my.id";
    const paths = await collectPaths();
    const { runSeoAudit } = await import("./seo-audit.server");
    const result = await runSeoAudit(baseUrl, paths);

    return { ok: true as const, ...result, totalPages: paths.length };
  });

const singleUrlSchema = z
  .object({
    urlPath: z.string().trim().min(1).max(260),
  })
  .strict();

export const auditSingleSeoUrlNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => singleUrlSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const ctx = context as Ctx;
    if (!(await canSeo(ctx, "admin.dashboard.view"))) {
      return { ok: false as const, error: "Anda tidak punya izin memeriksa URL." };
    }
    const baseUrl = process.env["SITE_URL"] ?? "https://app.ebrystore.my.id";
    const { auditSinglePageDetailed } = await import("./seo-audit.server");
    return auditSinglePageDetailed(baseUrl, data.urlPath);
  });

export const getSeoAudit = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canSeo(ctx, "admin.dashboard.view"))) return { forbidden: true as const };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: summary }, { data: rows }] = await Promise.all([
      supabaseAdmin.rpc("seo_audit_summary"),
      supabaseAdmin
        .from("seo_audit_results")
        .select("url_path, issue_code, severity, detail, checked_at, ignored_at")
        .order("severity", { ascending: true })
        .order("url_path")
        .limit(250),
    ]);

    return {
      forbidden: false as const,
      summary: summary ?? null,
      issues: (rows ?? []) as Array<{
        url_path: string;
        issue_code: string;
        severity: string;
        detail: string | null;
        checked_at: string;
        ignored_at: string | null;
      }>,
    };
  });
