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
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data, error } = await sb.rpc("digiflazz_public_catalog");
    if (error || !data) {
      return {
        serviceActive: false,
        storefrontPath: "/terasppob",
        items: [] as PpobCatalogItem[],
      };
    }
    const parsed = publicCatalogResponseSchema.safeParse(data);
    if (!parsed.success) {
      return {
        serviceActive: false,
        storefrontPath: "/terasppob",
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
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data, error } = await sb.rpc("digiflazz_catalog_for_user", {
      _user_id: ctx.userId,
    });
    if (error || !data) {
      // Fallback aman bila migrasi belum diterapkan
      const fallback = await sb.rpc("digiflazz_public_catalog");
      const parsedFallback = publicCatalogResponseSchema.safeParse(fallback.data);
      if (!parsedFallback.success) {
        return {
          serviceActive: false,
          storefrontPath: "/terasppob",
          reseller: null as PpobResellerContext | null,
          items: [] as PpobCatalogItem[],
        };
      }
      return {
        serviceActive: parsedFallback.data.service_active,
        storefrontPath: parsedFallback.data.storefront_path,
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
