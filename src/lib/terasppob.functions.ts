import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { enforceRateLimit } from "./rate-limit.server";
import { getOrLoad } from "./server-cache.server";
import {
  resolvePpobGroup,
  validatePpobCustomerNo,
  type PpobCatalogItem,
  type PpobResellerContext,
} from "./terasppob";

type Ctx = { supabase: any; userId: string };

const publicCatalogRowSchema = z.object({
  buyer_sku_code: z.string(),
  display_name: z.string(),
  category: z.string(),
  brand: z.string(),
  type: z.string(),
  selling_price_idr: z.string(),
  retail_price_idr: z.string().optional(),
  provider_ready: z.boolean(),
  in_cutoff: z.boolean(),
  start_cut_off: z.string(),
  end_cut_off: z.string(),
  multi: z.boolean(),
  description: z.string(),
  sort_order: z.number().int(),
});

const publicCatalogResponseSchema = z.object({
  service_active: z.boolean(),
  storefront_path: z.string(),
  reseller: z
    .object({
      enabled: z.boolean(),
      tier: z.string(),
      daily_limit_idr: z.string(),
      today_spend_idr: z.string(),
    })
    .nullable()
    .optional(),
  items: z.array(publicCatalogRowSchema),
});

const createPpobOrderInputSchema = z
  .object({
    buyerSkuCode: z.string().trim().min(1).max(80),
    customerNo: z.string().trim().min(5).max(64),
    categoryHint: z.string().trim().max(60).optional(),
    customerLabel: z.string().trim().max(120).optional(),
    idempotencyKey: z.string().trim().min(8).max(64),
    payWithCredit: z.boolean().optional(),
  })
  .strict();

const PPOB_ERROR_MAP: Record<string, string> = {
  UNAUTHENTICATED: "Silakan masuk terlebih dahulu untuk melakukan transaksi.",
  FORBIDDEN: "Akun Anda tidak memiliki izin untuk membuat pesanan.",
  CHECKOUT_DISABLED: "Checkout sedang dinonaktifkan sementara oleh admin.",
  PPOB_SERVICE_PAUSED: "Layanan TerasPPOB sedang dalam pemeliharaan sementara. Coba lagi nanti.",
  PPOB_SKU_UNAVAILABLE: "Produk ini sedang tidak tersedia atau gangguan dari operator. Pilih nominal lain.",
  PPOB_SKU_IN_CUTOFF: "Produk sedang berada pada jam cut-off harian operator. Silakan coba kembali setelah jam cut-off berakhir.",
  PPOB_LOW_DEPOSIT: "Layanan sedang penyesuaian stok saldo provider. Silakan coba beberapa menit lagi.",
  PPOB_PRICE_SPIKE_HOLD: "Harga produk ini sedang diperbarui otomatis oleh sistem. Pilih produk lain atau coba sebentar lagi.",
  PPOB_COOLDOWN_DUPLICATE: "Pesanan yang sama baru saja dibuat. Tunggu 2 menit sebelum memesan ulang ke nomor yang sama.",
  PPOB_DUPLICATE_NON_MULTI: "Produk ini hanya bisa dibeli 1 kali per hari untuk nomor tujuan yang sama. Pilih nominal lain atau coba besok.",
  PPOB_RESELLER_DAILY_LIMIT: "Batas transaksi harian Reseller Digiflazz Anda telah tercapai. Hubungi admin untuk penyesuaian limit.",
  INVALID_TARGET_NUMBER: "Nomor tujuan tidak valid. Periksa kembali nomor HP atau ID pelanggan Anda.",
  INVALID_IDEMPOTENCY_KEY: "Permintaan checkout tidak valid. Muat ulang halaman lalu coba lagi.",
  SKU_NOT_FOUND: "Produk tidak ditemukan di katalog.",
};

function mapPpobRpcError(rawMessage: string | null | undefined): string {
  const clean = (rawMessage ?? "").replace(/^.*?:\s*/, "").trim();
  for (const [code, msg] of Object.entries(PPOB_ERROR_MAP)) {
    if (clean.includes(code)) return msg;
  }
  console.error("[terasppob] RPC error:", rawMessage);
  return "Transaksi TerasPPOB belum dapat diproses. Muat ulang halaman lalu coba lagi.";
}

/** Muat katalog publik `/terasppob` (cache 30 detik, tanpa bocoran harga modal). */
export const getPublicPpobCatalog = createServerFn({ method: "GET" }).handler(async () => {
  const load = async () => {
    const [{ supabaseAdmin }, { loadTerasPpobStorefrontConfigServer }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./admin-terasppob.functions"),
    ]);
    const sb = supabaseAdmin as any;
    const [{ data, error }, storefrontConfig] = await Promise.all([
      sb.rpc("digiflazz_public_catalog"),
      loadTerasPpobStorefrontConfigServer(),
    ]);
    if (error || !data) {
      return {
        serviceActive: false,
        storefrontPath: "/terasppob",
        storefrontConfig,
        items: [] as PpobCatalogItem[],
      };
    }
    const parsed = publicCatalogResponseSchema.safeParse(data);
    if (!parsed.success) {
      return {
        serviceActive: false,
        storefrontPath: "/terasppob",
        storefrontConfig,
        items: [] as PpobCatalogItem[],
      };
    }
    const items: PpobCatalogItem[] = parsed.data.items.map((row) => ({
      buyer_sku_code: row.buyer_sku_code,
      display_name: row.display_name,
      category: row.category,
      brand: row.brand,
      type: row.type,
      selling_price_idr: Number.parseInt(row.selling_price_idr, 10) || 0,
      provider_ready: row.provider_ready,
      in_cutoff: row.in_cutoff,
      start_cut_off: row.start_cut_off,
      end_cut_off: row.end_cut_off,
      multi: row.multi,
      description: row.description,
      sort_order: row.sort_order,
    }));
    return {
      serviceActive: parsed.data.service_active,
      storefrontPath: parsed.data.storefront_path,
      storefrontConfig,
      reseller: null as PpobResellerContext | null,
      items,
    };
  };

  if (process.env.VITEST) return load();
  return getOrLoad("terasppob", "public-catalog", 30_000, load);
});

/** Muat katalog `/terasppob` khusus pengguna login (menerapkan harga khusus bila Reseller Digiflazz aktif). */
export const getPpobCatalogForBuyer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    const [{ supabaseAdmin }, { loadTerasPpobStorefrontConfigServer }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./admin-terasppob.functions"),
    ]);
    const sb = supabaseAdmin as any;
    const [{ data, error }, storefrontConfig] = await Promise.all([
      sb.rpc("digiflazz_catalog_for_user", {
        _user_id: ctx.userId,
      }),
      loadTerasPpobStorefrontConfigServer(),
    ]);
    if (error || !data) {
      // Fallback aman bila migrasi belum diterapkan
      const fallback = await sb.rpc("digiflazz_public_catalog");
      const parsedFallback = publicCatalogResponseSchema.safeParse(fallback.data);
      if (!parsedFallback.success) {
        return {
          serviceActive: false,
          storefrontPath: "/terasppob",
          storefrontConfig,
          reseller: null as PpobResellerContext | null,
          items: [] as PpobCatalogItem[],
        };
      }
      return {
        serviceActive: parsedFallback.data.service_active,
        storefrontPath: parsedFallback.data.storefront_path,
        storefrontConfig,
        reseller: null as PpobResellerContext | null,
        items: parsedFallback.data.items.map((row) => ({
          buyer_sku_code: row.buyer_sku_code,
          display_name: row.display_name,
          category: row.category,
          brand: row.brand,
          type: row.type,
          selling_price_idr: Number.parseInt(row.selling_price_idr, 10) || 0,
          provider_ready: row.provider_ready,
          in_cutoff: row.in_cutoff,
          start_cut_off: row.start_cut_off,
          end_cut_off: row.end_cut_off,
          multi: row.multi,
          description: row.description,
          sort_order: row.sort_order,
        })),
      };
    }

    const parsed = publicCatalogResponseSchema.safeParse(data);
    if (!parsed.success) {
      return {
        serviceActive: false,
        storefrontPath: "/terasppob",
        storefrontConfig,
        reseller: null as PpobResellerContext | null,
        items: [] as PpobCatalogItem[],
      };
    }

    const items: PpobCatalogItem[] = parsed.data.items.map((row) => ({
      buyer_sku_code: row.buyer_sku_code,
      display_name: row.display_name,
      category: row.category,
      brand: row.brand,
      type: row.type,
      selling_price_idr: Number.parseInt(row.selling_price_idr, 10) || 0,
      retail_price_idr: row.retail_price_idr ? Number.parseInt(row.retail_price_idr, 10) || 0 : undefined,
      provider_ready: row.provider_ready,
      in_cutoff: row.in_cutoff,
      start_cut_off: row.start_cut_off,
      end_cut_off: row.end_cut_off,
      multi: row.multi,
      description: row.description,
      sort_order: row.sort_order,
    }));

    const reseller: PpobResellerContext | null = parsed.data.reseller
      ? {
          enabled: parsed.data.reseller.enabled,
          tier: parsed.data.reseller.tier,
          daily_limit_idr: Number.parseInt(parsed.data.reseller.daily_limit_idr, 10) || 0,
          today_spend_idr: Number.parseInt(parsed.data.reseller.today_spend_idr, 10) || 0,
        }
      : null;

    return {
      serviceActive: parsed.data.service_active,
      storefrontPath: parsed.data.storefront_path,
      storefrontConfig,
      reseller,
      items,
    };
  });

/** Cek nama & daya pelanggan PLN Prabayar (rate-limited + cache 10 menit anti rc 86). */
export const inquirePlnCustomerForPpob = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        customerNo: z
          .string()
          .trim()
          .regex(/^[0-9]{11,13}$/, "Nomor meter / ID pelanggan PLN harus 11 sampai 13 digit angka."),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { allowDigiflazzRateLimit, configuredDigiflazzClient } =
      await import("./digiflazz-runtime.server");
    const { DigiflazzApiError } = await import("./digiflazz.server");
    const { clientIpFrom } = await import("./client-ip.server");

    let subject = "anon-pln";
    try {
      const mod = await import("@tanstack/react-start/server");
      const ip = clientIpFrom((name) => mod.getRequestHeader(name));
      if (ip) subject = `ip:${ip}`;
    } catch {
      // Abaikan bila dipanggil tanpa HTTP context
    }

    const runLookup = async () => {
      if (!(await allowDigiflazzRateLimit("pln_inquiry", subject))) {
        return {
          ok: false as const,
          error: "Terlalu banyak pengecekan ID PLN. Tunggu 1 menit lalu coba kembali.",
        };
      }
      const conn = await configuredDigiflazzClient();
      if (!conn || conn.creds.paused) {
        return {
          ok: false as const,
          error: "Layanan cek ID PLN sedang tidak tersedia saat ini.",
        };
      }
      try {
        const pln = await conn.client.inquiryPln(data.customerNo);
        if (!pln.name || !pln.name.trim()) {
          return {
            ok: false as const,
            error: "ID Pelanggan / Nomor Meter PLN tidak ditemukan. Periksa kembali nomor Anda.",
          };
        }
        return {
          ok: true as const,
          customerNo: data.customerNo,
          name: pln.name.trim(),
          segmentPower: pln.segment_power?.trim() || "",
          meterNo: pln.meter_no?.trim() || data.customerNo,
          subscriberId: pln.subscriber_id?.trim() || data.customerNo,
        };
      } catch (err) {
        if (err instanceof DigiflazzApiError && err.code === "rate_limited") {
          return {
            ok: false as const,
            error: "Batas cek ID PLN dari provider sedang penuh. Coba beberapa saat lagi.",
          };
        }
        return {
          ok: false as const,
          error: "Gagal memeriksa ID Pelanggan PLN saat ini. Anda tetap bisa melanjutkan jika nomor sudah dipastikan benar.",
        };
      }
    };

    if (process.env.VITEST) return runLookup();
    return getOrLoad("terasppob:pln", data.customerNo, 10 * 60_000, runLookup);
  });

/** Buat pesanan `/terasppob` (terautentikasi, rate-limited, idempoten, opsional bayar instan Saldo). */
export const createPpobOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => createPpobOrderInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const limited = await enforceRateLimit(ctx.userId, "order.create");
    if (limited) return { ok: false as const, error: limited.error };

    const group = resolvePpobGroup(data.categoryHint ?? "Pulsa");
    const validatedTarget = validatePpobCustomerNo(group, data.customerNo);
    if (!validatedTarget.ok) {
      return { ok: false as const, error: validatedTarget.error };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data: createdRaw, error } = await sb.rpc("digiflazz_create_ppob_order", {
      _user_id: ctx.userId,
      _buyer_sku_code: data.buyerSkuCode,
      _customer_no: validatedTarget.normalized,
      _idempotency_key: data.idempotencyKey,
      _customer_label: data.customerLabel ?? null,
    });

    if (error || !createdRaw) {
      return { ok: false as const, error: mapPpobRpcError(error?.message) };
    }

    const created = createdRaw as {
      order_id: string;
      order_number: string;
      payment_id: string;
      payment_number: string;
      total: number;
      duplicate: boolean;
    };

    let settledWithCredit = false;
    if (data.payWithCredit) {
      const { data: creditRes, error: creditErr } = await ctx.supabase.rpc("apply_credit_to_order", {
        _order_id: created.order_id,
        _max_credit: Number(created.total),
      });
      if (!creditErr && creditRes && (creditRes.settled || Number(creditRes.amount_due) === 0)) {
        settledWithCredit = true;
        const { runPostOrderSettlementHooks } = await import("./payment-reconciliation.server");
        await runPostOrderSettlementHooks({ orderId: created.order_id });
      }
    }

    if (!settledWithCredit && !created.duplicate) {
      void import("./wa-dispatch.server")
        .then(({ scheduleOrderCreatedWhatsApp }) => scheduleOrderCreatedWhatsApp(created.order_id))
        .catch(() => {});
    }

    return {
      ok: true as const,
      orderId: created.order_id,
      orderNumber: created.order_number,
      paymentId: created.payment_id,
      total: Number(created.total),
      duplicate: Boolean(created.duplicate),
      settledWithCredit,
    };
  });

export type PpobHistoryOrderItem = {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  total: number;
  paidAt: string | null;
  createdAt: string;
  displayName: string;
  brand: string;
  category: string;
  customerNo: string;
  customerLabel: string | null;
  jobState: "queued" | "dispatching" | "pending" | "succeeded" | "failed_refunded" | "review" | null;
  providerSn: string | null;
  providerMessage: string | null;
  refId: string | null;
};

export type PpobHistoryTopupItem = {
  id: string;
  direction: string;
  amount: number;
  sourceType: string;
  reference: string | null;
  note: string | null;
  createdAt: string;
};

const listHistoryInputSchema = z
  .object({
    limit: z.number().int().min(1).max(30).optional(),
  })
  .strict();

/**
 * Riwayat khusus TerasPPOB (transaksi pulsa/data/PLN/e-wallet/game + riwayat isi saldo).
 * Dibatasi ketat pada `ctx.userId`, tidak pernah mengekspose harga modal/margin.
 */
export const listMyPpobHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => listHistoryInputSchema.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const limit = data.limit ?? 20;

    const [{ data: itemRows, error: itemErr }, { data: ledgerRows, error: ledgerErr }] =
      await Promise.all([
        ctx.supabase
          .from("order_items")
          .select(
            "order_id, name_snapshot, sku_snapshot, total, metadata, created_at, orders!inner(id, user_id, order_number, status, total, paid_at, created_at)",
          )
          .eq("store_name_snapshot", "TerasPPOB")
          .eq("orders.user_id", ctx.userId)
          .order("created_at", { ascending: false })
          .limit(limit),
        ctx.supabase
          .from("credit_ledger")
          .select("id, direction, amount, source_type, reference, note, created_at")
          .order("created_at", { ascending: false })
          .limit(limit),
      ]);

    if (itemErr && ledgerErr) {
      return {
        orders: [] as PpobHistoryOrderItem[],
        topups: [] as PpobHistoryTopupItem[],
        error: "Riwayat transaksi TerasPPOB gagal dimuat." as const,
      };
    }

    const rawOrders = Array.isArray(itemRows) ? itemRows : [];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sbAdmin = supabaseAdmin as any;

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

    // 1 batch RPC untuk semua riwayat order (basmi N+1 hingga 30 RPC), fallback mulus bila belum dimigrasi
    let batchJobsMap: Map<string, any> | null = null;
    if (orderIds.length > 0) {
      try {
        const batchRes = await sbAdmin.rpc("digiflazz_get_buyer_order_jobs_batch", {
          _order_ids: orderIds,
          _user_id: ctx.userId,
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

    const hydratedOrders: PpobHistoryOrderItem[] = await Promise.all(
      rawOrders.map(async (row: any) => {
        const ord = Array.isArray(row.orders) ? row.orders[0] : row.orders;
        const meta = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
        const orderId = String(ord?.id ?? row.order_id);

        let job: any = batchJobsMap ? (batchJobsMap.get(orderId) ?? null) : null;
        if (!batchJobsMap) {
          try {
            const { data: jobRow } = await sbAdmin.rpc("digiflazz_get_buyer_order_job", {
              _order_id: orderId,
              _user_id: ctx.userId,
            });
            if (jobRow && typeof jobRow === "object" && typeof jobRow.ref_id === "string") {
              job = jobRow;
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
            job?.display_name || meta.display_name || row.name_snapshot || row.sku_snapshot || "Produk PPOB",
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
          jobState: (job?.state ?? null) as PpobHistoryOrderItem["jobState"],
          providerSn: typeof job?.provider_sn === "string" && job.provider_sn.trim() ? job.provider_sn : null,
          providerMessage: typeof job?.provider_message === "string" ? job.provider_message : null,
          refId: typeof job?.ref_id === "string" ? job.ref_id : null,
        };
      }),
    );

    const topups: PpobHistoryTopupItem[] = (Array.isArray(ledgerRows) ? ledgerRows : [])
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

    return {
      orders: hydratedOrders,
      topups,
      error: null,
    };
  });
