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
  type PpobHistoryOrderItemDTO,
  type PpobHistoryResponseDTO,
  type PpobHistoryTopupItemDTO,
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

  /**
   * Riwayat khusus TerasPPOB (Pulsa, Data, PLN, E-Wallet, Game + riwayat Isi Saldo & Auto-Refund).
   * Terpisah 100% dari riwayat pesanan Marketplace (`/v1/orders?scope=marketplace`).
   * Dibatasi ketat pada `userId` pemanggil dan tidak pernah membocorkan harga modal/margin.
   */
  app.get("/history", requireAuth(), async (c) => {
    const userId = c.get("userId");
    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const limit = Math.min(30, Math.max(1, Number(c.req.query("limit") ?? 25) || 25));

    const [{ data: itemRows, error: itemErr }, { data: ledgerRows, error: ledgerErr }] =
      await Promise.all([
        sb
          .from("order_items")
          .select(
            "order_id, name_snapshot, sku_snapshot, total, metadata, created_at, orders!inner(id, user_id, order_number, status, total, paid_at, created_at)",
          )
          .eq("store_name_snapshot", "TerasPPOB")
          .eq("orders.user_id", userId)
          .order("created_at", { ascending: false })
          .limit(limit),
        sb
          .from("credit_ledger")
          .select("id, direction, amount, source_type, reference, note, created_at")
          .eq("user_id", userId)
          .eq("direction", "credit")
          .order("created_at", { ascending: false })
          .limit(limit),
      ]);

    if (itemErr && ledgerErr) {
      return fail(c, "PPOB_HISTORY_LOAD_FAILED", "Riwayat TerasPPOB gagal dimuat.", 500);
    }

    const rawOrders = Array.isArray(itemRows) ? itemRows : [];
    const orderIds = Array.from(
      new Set(
        rawOrders
          .map((row: any) => {
            const ord = Array.isArray(row.orders) ? row.orders[0] : row.orders;
            return String(ord?.id ?? row.order_id ?? "");
          })
          .filter(Boolean),
      ),
    );

    let batchJobsMap: Map<string, any> | null = null;
    if (admin && orderIds.length > 0) {
      try {
        const batchRes = await admin.rpc("digiflazz_get_buyer_order_jobs_batch", {
          _order_ids: orderIds,
          _user_id: userId,
        });
        if (!batchRes?.error && Array.isArray(batchRes?.data)) {
          batchJobsMap = new Map<string, any>();
          for (const entry of batchRes.data as Array<{ order_id?: string; job?: any }>) {
            if (
              entry?.order_id &&
              entry.job &&
              typeof entry.job === "object" &&
              typeof entry.job.ref_id === "string"
            ) {
              batchJobsMap.set(String(entry.order_id), entry.job);
            }
          }
        }
      } catch {
        batchJobsMap = null;
      }
    }

    const hydratedOrders: PpobHistoryOrderItemDTO[] = await Promise.all(
      rawOrders.map(async (row: any) => {
        const ord = Array.isArray(row.orders) ? row.orders[0] : row.orders;
        const meta = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
        const orderId = String(ord?.id ?? row.order_id);

        let job: any = batchJobsMap ? (batchJobsMap.get(orderId) ?? null) : null;
        if (!batchJobsMap && admin) {
          try {
            const single = await loadBuyerPpobJob(admin, orderId, userId);
            if (single) {
              job = {
                display_name: single.displayName,
                brand: single.brand,
                category: single.category,
                customer_no: single.customerNo,
                customer_label: single.customerLabel,
                state: single.state,
                provider_sn: single.providerSn,
                provider_message: single.providerMessage,
                ref_id: single.refId,
              };
            }
          } catch {
            job = null;
          }
        }

        return {
          orderId,
          orderNumber: String(ord?.order_number ?? ""),
          orderStatus: String(ord?.status ?? "pending"),
          total: Number(ord?.total ?? row.total ?? 0),
          paidAt: typeof ord?.paid_at === "string" ? ord.paid_at : null,
          createdAt: String(ord?.created_at ?? row.created_at ?? ""),
          displayName: String(
            job?.display_name ||
              meta.display_name ||
              row.name_snapshot ||
              row.sku_snapshot ||
              "Produk PPOB",
          ),
          brand: String(job?.brand || meta.brand || ""),
          category: String(job?.category || meta.category || ""),
          customerNo: String(job?.customer_no || meta.customer_no || ""),
          customerLabel:
            typeof job?.customer_label === "string"
              ? job.customer_label
              : typeof meta.customer_label === "string"
                ? meta.customer_label
                : null,
          jobState: (job?.state ?? null) as PpobHistoryOrderItemDTO["jobState"],
          providerSn:
            typeof job?.provider_sn === "string" && job.provider_sn.trim()
              ? job.provider_sn.trim()
              : null,
          providerMessage: typeof job?.provider_message === "string" ? job.provider_message : null,
          refId: typeof job?.ref_id === "string" ? job.ref_id : null,
        };
      }),
    );

    const topups: PpobHistoryTopupItemDTO[] = (Array.isArray(ledgerRows) ? ledgerRows : [])
      .filter((entry: any) => entry.direction === "credit")
      .map((entry: any) => ({
        id: String(entry.id),
        direction: String(entry.direction),
        amount: Number(entry.amount ?? 0),
        sourceType: String(entry.source_type ?? ""),
        reference: typeof entry.reference === "string" ? entry.reference : null,
        note: typeof entry.note === "string" ? entry.note : null,
        createdAt: String(entry.created_at ?? ""),
      }));

    c.header("Cache-Control", "private, no-store");
    return ok(c, { orders: hydratedOrders, topups } satisfies PpobHistoryResponseDTO);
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
