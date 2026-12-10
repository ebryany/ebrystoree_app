import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { enforceRateLimit } from "./rate-limit.server";
import { PPOB_GROUPS, resolvePpobGroup, type PpobGroupKey } from "./terasppob";

type Ctx = { supabase: any; userId: string };

const authz = () => import("./authz.server");

const STOREFRONT_SETTING_KEY = "terasppob_storefront_config";
const GROUP_KEYS = ["pulsa", "data", "pln", "ewallet", "games", "lainnya"] as const;

export type TerasPpobStorefrontConfig = {
  hiddenGroups: PpobGroupKey[];
  announcement: string;
  lowDepositThresholdIdr: number;
};

export const DEFAULT_TERASPPOB_STOREFRONT_CONFIG: TerasPpobStorefrontConfig = {
  hiddenGroups: [],
  announcement: "",
  lowDepositThresholdIdr: 100_000,
};

const storefrontConfigSchema = z
  .object({
    hiddenGroups: z.array(z.enum(GROUP_KEYS)).max(6),
    announcement: z.string().trim().max(240),
    lowDepositThresholdIdr: z.number().int().min(0).max(50_000_000),
  })
  .strict();

export function parseStorefrontConfig(raw: unknown): TerasPpobStorefrontConfig {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_TERASPPOB_STOREFRONT_CONFIG };
  const obj = raw as Record<string, unknown>;
  const hiddenGroups = Array.isArray(obj.hiddenGroups)
    ? Array.from(
        new Set(
          obj.hiddenGroups.filter(
            (g): g is PpobGroupKey =>
              typeof g === "string" && (GROUP_KEYS as readonly string[]).includes(g),
          ),
        ),
      )
    : [];
  const announcement =
    typeof obj.announcement === "string" ? obj.announcement.trim().slice(0, 240) : "";
  const lowDepositThresholdIdr =
    typeof obj.lowDepositThresholdIdr === "number" &&
    Number.isFinite(obj.lowDepositThresholdIdr) &&
    obj.lowDepositThresholdIdr >= 0
      ? Math.min(Math.round(obj.lowDepositThresholdIdr), 50_000_000)
      : DEFAULT_TERASPPOB_STOREFRONT_CONFIG.lowDepositThresholdIdr;
  return { hiddenGroups, announcement, lowDepositThresholdIdr };
}

export async function loadTerasPpobStorefrontConfigServer(): Promise<TerasPpobStorefrontConfig> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any)
      .from("system_settings")
      .select("value")
      .eq("key", STOREFRONT_SETTING_KEY)
      .maybeSingle();
    return parseStorefrontConfig(data?.value);
  } catch {
    return { ...DEFAULT_TERASPPOB_STOREFRONT_CONFIG };
  }
}

async function assertPpobAdmin(ctx: Ctx) {
  const helpers = await authz();
  await helpers.assertPermission(ctx, "settings.manage");
  await helpers.assertPermission(ctx, "payments.verify");
}

function toNum(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Dashboard bisnis, laba bersih riil, performa kategori, peringatan deposit,
 * dan kontrol etalase khusus TerasPPOB.
 */
export const getAdminTerasPpobOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    try {
      await assertPpobAdmin(ctx);
    } catch {
      return { forbidden: true as const, permission: "settings.manage + payments.verify" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sbAdmin = supabaseAdmin as any;

    const [{ data: state, error }, storefrontConfig] = await Promise.all([
      sbAdmin.rpc("digiflazz_admin_state", { _actor_id: ctx.userId }),
      loadTerasPpobStorefrontConfigServer(),
    ]);

    if (error || !state) {
      return {
        forbidden: false as const,
        error: "Data bisnis TerasPPOB belum dapat dimuat.",
      };
    }

    const control = (state.control ?? {}) as Record<string, any>;
    const metrics = (state.metrics ?? {}) as Record<string, any>;
    const offerings = Array.isArray(state.offerings) ? state.offerings : [];
    const jobs = Array.isArray(state.jobs) ? state.jobs : [];

    const offeringBySku = new Map<string, any>();
    for (const off of offerings) {
      if (off?.buyer_sku_code) offeringBySku.set(String(off.buyer_sku_code), off);
    }

    const categoryMap = new Map<
      PpobGroupKey,
      {
        key: PpobGroupKey;
        label: string;
        activeSkus: number;
        readySkus: number;
        succeededCount: number;
        refundedCount: number;
        revenueIdr: number;
        costIdr: number;
        profitIdr: number;
      }
    >();

    for (const g of PPOB_GROUPS) {
      categoryMap.set(g.key, {
        key: g.key,
        label: g.label,
        activeSkus: 0,
        readySkus: 0,
        succeededCount: 0,
        refundedCount: 0,
        revenueIdr: 0,
        costIdr: 0,
        profitIdr: 0,
      });
    }

    for (const off of offerings) {
      if (!off?.active) continue;
      const gKey = resolvePpobGroup(String(off.category ?? ""), String(off.brand ?? ""));
      const bucket = categoryMap.get(gKey);
      if (!bucket) continue;
      bucket.activeSkus += 1;
      if (off.provider_available) bucket.readySkus += 1;
    }

    const nowMs = Date.now();
    const d7Ms = nowMs - 7 * 24 * 60 * 60_000;
    const d30Ms = nowMs - 30 * 24 * 60 * 60_000;

    let rev7d = 0;
    let profit7d = 0;
    let tx7d = 0;
    let rev30d = 0;
    let profit30d = 0;
    let tx30d = 0;

    const recentTransactions: Array<{
      id: string;
      orderId: string;
      orderNumber: string;
      refId: string;
      skuCode: string;
      displayName: string;
      brand: string;
      customerNo: string;
      state: string;
      sellingPriceIdr: number;
      costIdr: number;
      profitIdr: number;
      providerSn: string | null;
      createdAt: string;
    }> = jobs.slice(0, 20).map((job: any) => {
      const off = offeringBySku.get(String(job.buyer_sku_code ?? ""));
      const sell = toNum(job.selling_price_idr);
      const cost = job.actual_cost_idr != null ? toNum(job.actual_cost_idr) : toNum(job.max_cost_idr);
      const profit = job.state === "succeeded" ? sell - cost : 0;
      return {
        id: String(job.id),
        orderId: String(job.order_id ?? ""),
        orderNumber: String(job.order_number ?? ""),
        refId: String(job.ref_id ?? ""),
        skuCode: String(job.buyer_sku_code ?? ""),
        displayName: String(off?.display_name ?? job.buyer_sku_code ?? "SKU PPOB"),
        brand: String(off?.brand ?? ""),
        customerNo: String(job.customer_no ?? ""),
        state: String(job.state ?? "pending"),
        sellingPriceIdr: sell,
        costIdr: cost,
        profitIdr: profit,
        providerSn: typeof job.provider_sn === "string" ? job.provider_sn : null,
        createdAt: String(job.created_at ?? ""),
      };
    });

    for (const job of jobs) {
      const off = offeringBySku.get(String(job.buyer_sku_code ?? ""));
      const gKey = resolvePpobGroup(String(off?.category ?? "Pulsa"), String(off?.brand ?? ""));
      const bucket = categoryMap.get(gKey);
      const sell = toNum(job.selling_price_idr);
      const cost = job.actual_cost_idr != null ? toNum(job.actual_cost_idr) : toNum(job.max_cost_idr);
      const createdMs = Date.parse(String(job.created_at ?? ""));

      if (job.state === "succeeded") {
        const profit = sell - cost;
        if (bucket) {
          bucket.succeededCount += 1;
          bucket.revenueIdr += sell;
          bucket.costIdr += cost;
          bucket.profitIdr += profit;
        }
        if (Number.isFinite(createdMs)) {
          if (createdMs >= d7Ms) {
            rev7d += sell;
            profit7d += profit;
            tx7d += 1;
          }
          if (createdMs >= d30Ms) {
            rev30d += sell;
            profit30d += profit;
            tx30d += 1;
          }
        }
      } else if (job.state === "failed_refunded" && bucket) {
        bucket.refundedCount += 1;
      }
    }

    const depositIdr = toNum(control.last_deposit_idr);
    const grossRevenueIdr = toNum(metrics.gross_revenue_idr);
    const actualCostIdr = toNum(metrics.actual_cost_idr);
    const realizedProfitIdr = toNum(metrics.realized_profit_idr);
    const marginPercent =
      grossRevenueIdr > 0 ? Math.round((realizedProfitIdr / grossRevenueIdr) * 1000) / 10 : 0;

    return {
      forbidden: false as const,
      error: null,
      control: {
        enabled: Boolean(control.enabled),
        paused: Boolean(control.paused),
        mode: String(control.mode ?? "sandbox"),
        depositIdr,
        depositCheckedAt: typeof control.last_deposit_checked_at === "string" ? control.last_deposit_checked_at : null,
        catalogSyncedAt: typeof control.last_catalog_synced_at === "string" ? control.last_catalog_synced_at : null,
        lowDeposit: depositIdr < storefrontConfig.lowDepositThresholdIdr,
      },
      summary: {
        grossRevenueIdr,
        actualCostIdr,
        realizedProfitIdr,
        marginPercent,
        jobsTotal: toNum(metrics.jobs_total),
        jobsSucceeded: toNum(metrics.jobs_succeeded),
        jobsPending: toNum(metrics.jobs_pending),
        jobsReview: toNum(metrics.jobs_review),
        jobsRefunded: toNum(metrics.jobs_refunded),
        offeringsActive: toNum(metrics.offerings_active),
        webhooks24h: toNum(metrics.webhooks_24h),
        webhooksInvalid24h: toNum(metrics.webhooks_invalid_24h),
        rev7d,
        profit7d,
        tx7d,
        rev30d,
        profit30d,
        tx30d,
      },
      categories: Array.from(categoryMap.values()),
      recentTransactions,
      storefrontConfig,
    };
  });

/** Simpan kontrol etalase TerasPPOB (kategori disembunyikan, pengumuman, batas alert deposit). */
export const saveAdminTerasPpobStorefrontConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => storefrontConfigSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      await assertPpobAdmin(ctx);
    } catch {
      return { ok: false as const, forbidden: true as const, permission: "settings.manage + payments.verify" };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.terasppob.config_write");
    if (limited) return { ok: false as const, error: limited.error };

    const before = await loadTerasPpobStorefrontConfigServer();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { clearServerCache } = await import("./server-cache.server");

    const { error } = await (supabaseAdmin as any).from("system_settings").upsert(
      {
        key: STOREFRONT_SETTING_KEY,
        value: data,
        description: "Kontrol etalase, kategori aktif, pengumuman, dan ambang alert deposit TerasPPOB",
        is_public: false,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );

    if (error) {
      return { ok: false as const, error: "Pengaturan etalase TerasPPOB gagal disimpan." };
    }

    clearServerCache("terasppob");
    await ctx.supabase.rpc("write_audit_log", {
      _action: "terasppob.storefront_config.update",
      _entity_type: "system_settings",
      _entity_id: null,
      _before: before,
      _after: data,
    });

    return { ok: true as const, config: data };
  });
