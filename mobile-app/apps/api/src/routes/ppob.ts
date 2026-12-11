import { Hono } from "hono";
import { z } from "zod";
import {
  createPpobOrderMobileSchema,
  inquirePlnMobileSchema,
  resolvePpobGroup,
  validatePpobCustomerNo,
  type CreatePpobOrderResponseDTO,
  type PpobCatalogItemDTO,
  type PpobCatalogResponseDTO,
  type PpobResellerContextDTO,
} from "@ebrystore/shared";
import { optionalAuth, rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import { getHotCacheAsync, setHotCache, withSingleflight } from "../lib/hot-cache.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";
import { extractClientIp } from "../lib/soc-telemetry.js";
import { inquirePlnCustomerMobile, loadBuyerPpobJob } from "../lib/digiflazz.js";
import { runPostSettlementHooks } from "../lib/payment-gateways.js";

const catalogRowRawSchema = z.object({
  buyer_sku_code: z.string(),
  display_name: z.string(),
  category: z.string(),
  brand: z.string(),
  type: z.string(),
  selling_price_idr: z.union([z.string(), z.number()]).transform((v) => Number(v) || 0),
  retail_price_idr: z
    .union([z.string(), z.number()])
    .optional()
    .transform((v) => (v !== undefined ? Number(v) || 0 : undefined)),
  provider_ready: z.boolean(),
  in_cutoff: z.boolean(),
  start_cut_off: z.string().default(""),
  end_cut_off: z.string().default(""),
  multi: z.boolean().default(false),
  description: z.string().default(""),
  sort_order: z.number().int().default(0),
});

const catalogResponseRawSchema = z.object({
  service_active: z.boolean(),
  storefront_path: z.string().default("/terasppob"),
  reseller: z
    .object({
      enabled: z.boolean(),
      tier: z.string(),
      daily_limit_idr: z.union([z.string(), z.number()]).transform((v) => Number(v) || 0),
      today_spend_idr: z.union([z.string(), z.number()]).transform((v) => Number(v) || 0),
    })
    .nullable()
    .optional(),
  items: z.array(catalogRowRawSchema),
});

function toCatalogDto(raw: z.infer<typeof catalogResponseRawSchema>): PpobCatalogResponseDTO {
  const items: PpobCatalogItemDTO[] = raw.items.map((row) => ({
    buyerSkuCode: row.buyer_sku_code,
    displayName: row.display_name,
    category: row.category,
    brand: row.brand,
    type: row.type,
    sellingPriceIdr: row.selling_price_idr,
    retailPriceIdr: row.retail_price_idr,
    providerReady: row.provider_ready,
    inCutoff: row.in_cutoff,
    startCutOff: row.start_cut_off,
    endCutOff: row.end_cut_off,
    multi: row.multi,
    description: row.description,
    sortOrder: row.sort_order,
  }));

  const reseller: PpobResellerContextDTO | null = raw.reseller
    ? {
        enabled: raw.reseller.enabled,
        tier: raw.reseller.tier,
        dailyLimitIdr: raw.reseller.daily_limit_idr,
        todaySpendIdr: raw.reseller.today_spend_idr,
      }
    : null;

  return {
    serviceActive: raw.service_active,
    storefrontPath: raw.storefront_path || "/terasppob",
    reseller,
    items,
  };
}

export function ppobRoutes() {
  const app = new Hono<ApiAppEnv>();

  /**
   * Katalog TerasPPOB (tamu & login):
   * - Pengguna login otomatis mendapat harga khusus Reseller Digiflazz bila aktif (anti-rugi >= modal).
   * - Harga modal (`price_idr` / `max_cost_idr`) tidak pernah dikirim ke aplikasi.
   */
  app.get("/catalog", optionalAuth(), async (c) => {
    const userId = c.get("userId");
    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const PUBLIC_CATALOG_CACHE_KEY = "ppob:public-catalog:v1";

    // Jalur publik tamu: layani dari L1/Valkey L2 + singleflight + Cloudflare Edge Cache
    if (!userId) {
      const cached = await getHotCacheAsync<PpobCatalogResponseDTO>(
        PUBLIC_CATALOG_CACHE_KEY,
        25_000,
      );
      if (cached) {
        c.header("X-Cache", `HIT-${cached.layer}`);
        c.header("Vary", "Authorization, Accept-Encoding");
        c.header("Cache-Control", "public, max-age=20, s-maxage=30, stale-while-revalidate=60");
        c.header("CDN-Cache-Control", "public, max-age=30, stale-while-revalidate=60");
        return ok(c, cached.value);
      }

      const dto = await withSingleflight(PUBLIC_CATALOG_CACHE_KEY, async () => {
        const reader = admin ?? sb;
        const pub = await reader.rpc("digiflazz_public_catalog");
        if (pub.error || !pub.data) return null;
        const parsed = catalogResponseRawSchema.safeParse(pub.data);
        if (!parsed.success) return null;
        return toCatalogDto(parsed.data);
      });

      if (!dto) {
        c.header("Cache-Control", "no-store");
        return ok(c, {
          serviceActive: false,
          storefrontPath: "/terasppob",
          reseller: null,
          items: [],
        } satisfies PpobCatalogResponseDTO);
      }

      if (dto.items.length > 0) {
        setHotCache(PUBLIC_CATALOG_CACHE_KEY, dto, 25_000, 60_000);
      }
      c.header("X-Cache", "MISS");
      c.header("Vary", "Authorization, Accept-Encoding");
      c.header("Cache-Control", "public, max-age=20, s-maxage=30, stale-while-revalidate=60");
      c.header("CDN-Cache-Control", "public, max-age=30, stale-while-revalidate=60");
      return ok(c, dto);
    }

    // Jalur pengguna terautentikasi: selalu privat (bisa memuat harga khusus Reseller Digiflazz)
    let rawData: unknown = null;
    if (admin) {
      const res = await admin.rpc("digiflazz_catalog_for_user", { _user_id: userId });
      if (!res.error && res.data) {
        rawData = res.data;
      }
    }

    if (!rawData) {
      const reader = admin ?? sb;
      const pub = await reader.rpc("digiflazz_public_catalog");
      if (pub.error || !pub.data) {
        return ok(c, {
          serviceActive: false,
          storefrontPath: "/terasppob",
          reseller: null,
          items: [],
        } satisfies PpobCatalogResponseDTO);
      }
      rawData = pub.data;
    }

    const parsed = catalogResponseRawSchema.safeParse(rawData);
    if (!parsed.success) {
      return ok(c, {
        serviceActive: false,
        storefrontPath: "/terasppob",
        reseller: null,
        items: [],
      } satisfies PpobCatalogResponseDTO);
    }

    c.header("Vary", "Authorization");
    c.header("Cache-Control", "private, max-age=15");
    c.header("CDN-Cache-Control", "private, no-store");
    return ok(c, toCatalogDto(parsed.data));
  });

  /** Cek nama & daya pelanggan PLN Prabayar sebelum checkout. */
  app.post("/inquire-pln", optionalAuth(), rateLimit("ppob.pln", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, inquirePlnMobileSchema);
    if (!body.ok) return body.response;

    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");
    const ip = extractClientIp(c);
    const subject = userId ? `user:${userId}` : ip ? `ip:${ip}` : "anon-pln";

    const res = await inquirePlnCustomerMobile(admin, body.data.customerNo, subject);
    if (!res.ok) {
      return fail(c, res.code, res.message, res.status as 400 | 404 | 429 | 502 | 503);
    }
    return ok(c, res.data);
  });

  /**
   * Buat pesanan TerasPPOB secara atomik (terautentikasi, rate-limited, idempoten).
   * Bila `payWithCredit: true`, saldo langsung diterapkan dan fulfillment Digiflazz segera dipicu.
   */
  app.post("/orders", requireAuth(), rateLimit("order.create", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, createPpobOrderMobileSchema);
    if (!body.ok) return body.response;

    const userId = c.get("userId");
    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    if (!admin) {
      return fail(
        c,
        "PPOB_SERVICE_UNAVAILABLE",
        "Layanan TerasPPOB sedang tidak tersedia saat ini.",
        503,
      );
    }

    const group = resolvePpobGroup(body.data.categoryHint ?? "Pulsa");
    const validatedTarget = validatePpobCustomerNo(group, body.data.customerNo);
    if (!validatedTarget.ok) {
      return fail(c, "INVALID_TARGET_NUMBER", validatedTarget.error, 400);
    }

    const { data: createdRaw, error } = await admin.rpc("digiflazz_create_ppob_order", {
      _user_id: userId,
      _buyer_sku_code: body.data.buyerSkuCode,
      _customer_no: validatedTarget.normalized,
      _idempotency_key: body.data.idempotencyKey,
      _customer_label: body.data.customerLabel ?? null,
    });

    if (error || !createdRaw) {
      return fail(
        c,
        "PPOB_ORDER_FAILED",
        error ?? "PPOB_ORDER_FAILED",
        400,
        "Transaksi TerasPPOB belum dapat diproses. Muat ulang lalu coba lagi.",
      );
    }

    const created = createdRaw as {
      order_id: string;
      order_number: string;
      payment_id: string;
      payment_number: string;
      total: number;
      duplicate?: boolean;
      reseller_applied?: boolean;
    };

    let settledWithCredit = false;
    let ppobState: CreatePpobOrderResponseDTO["ppobState"] = null;
    let providerSn: string | null = null;
    if (body.data.payWithCredit) {
      const { data: creditRes, error: creditErr } = await sb.rpc("apply_credit_to_order", {
        _order_id: created.order_id,
        _max_credit: Number(created.total),
      });
      if (
        !creditErr &&
        creditRes &&
        ((creditRes as { settled?: boolean }).settled ||
          Number((creditRes as { amount_due?: number }).amount_due) === 0)
      ) {
        settledWithCredit = true;
        await runPostSettlementHooks(admin, { orderId: created.order_id });
        const latestJob = await loadBuyerPpobJob(admin, created.order_id, userId);
        if (latestJob) {
          ppobState = latestJob.state;
          providerSn = latestJob.state === "succeeded" ? (latestJob.providerSn ?? null) : null;
        }
      }
    }

    const dto: CreatePpobOrderResponseDTO = {
      orderId: String(created.order_id),
      orderNumber: String(created.order_number ?? ""),
      paymentId: String(created.payment_id),
      paymentNumber: String(created.payment_number ?? ""),
      total: Number(created.total ?? 0),
      duplicate: Boolean(created.duplicate),
      settledWithCredit,
      resellerApplied: Boolean(created.reseller_applied),
      ppobState,
      providerSn,
    };

    return ok(c, dto, undefined, 201);
  });

  return app;
}
