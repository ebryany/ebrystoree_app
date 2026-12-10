import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AuthzContext } from "./authz.server";
import {
  DIGIFLAZZ_RESELLER_DISCOUNT_MODES,
  DIGIFLAZZ_RESELLER_TIERS,
} from "./digiflazz";
import { sanitizeSearchTerm } from "./utils";

const uuidSchema = z.string().uuid();

const enrichmentRowSchema = z.object({
  user_id: uuidSchema,
  balance_idr: z.string(),
  store_id: uuidSchema.nullable(),
  store_name: z.string().nullable(),
  store_status: z.string().nullable(),
  store_reseller_enabled: z.boolean(),
  digital_reseller_enabled: z.boolean(),
  digital_reseller_note: z.string(),
  digital_reseller_enabled_at: z.string().nullable(),
  digiflazz_reseller_enabled: z.boolean(),
  digiflazz_tier: z.enum(DIGIFLAZZ_RESELLER_TIERS),
  digiflazz_discount_mode: z.enum(DIGIFLAZZ_RESELLER_DISCOUNT_MODES),
  digiflazz_discount_value: z.string(),
  digiflazz_daily_limit_idr: z.string(),
  digiflazz_note: z.string(),
  digiflazz_enabled_at: z.string().nullable(),
  ppob_orders_count: z.number().int().nonnegative(),
  ppob_succeeded_count: z.number().int().nonnegative(),
  ppob_spend_idr: z.string(),
});

export type AdminUserEnrichment = z.infer<typeof enrichmentRowSchema>;

const ownerUpdateUserSchema = z
  .object({
    targetUserId: uuidSchema,
    fullName: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(32).optional(),
    digitalResellerEnabled: z.boolean().optional(),
    digitalResellerNote: z.string().trim().max(300).optional(),
    digiflazzResellerEnabled: z.boolean().optional(),
    digiflazzTier: z.enum(DIGIFLAZZ_RESELLER_TIERS).optional(),
    digiflazzDiscountMode: z.enum(DIGIFLAZZ_RESELLER_DISCOUNT_MODES).optional(),
    digiflazzDiscountValue: z.number().int().min(0).max(10_000_000).optional(),
    digiflazzDailyLimitIdr: z.number().int().min(0).max(10_000_000_000).optional(),
    digiflazzNote: z.string().trim().max(300).optional(),
    reason: z
      .string()
      .trim()
      .min(5, "Alasan perubahan minimal 5 karakter.")
      .max(300, "Alasan perubahan terlalu panjang."),
  })
  .strict();

export type OwnerUpdateUserInput = z.infer<typeof ownerUpdateUserSchema>;

const ownerAdjustBalanceSchema = z
  .object({
    targetUserId: uuidSchema,
    mode: z.enum(["credit", "debit", "set_exact"]),
    amountIdr: z
      .string()
      .trim()
      .regex(/^\d+$/, "Nominal saldo harus berupa angka bulat tanpa desimal."),
    reason: z
      .string()
      .trim()
      .min(5, "Alasan penyesuaian saldo minimal 5 karakter.")
      .max(300, "Alasan terlalu panjang."),
    idempotencyKey: z.string().trim().min(8).max(80),
    notifyUser: z.boolean().default(true),
  })
  .strict();

export type OwnerAdjustBalanceInput = z.infer<typeof ownerAdjustBalanceSchema>;

const OWNER_ERROR_MAP: Record<string, string> = {
  UNAUTHENTICATED: "Sesi login telah berakhir. Silakan masuk kembali.",
  OWNER_ONLY: "Tindakan ini hanya tersedia untuk Owner (Super Admin).",
  FORBIDDEN: "Anda tidak memiliki izin untuk mengakses data ini.",
  USER_NOT_FOUND: "Pengguna tidak ditemukan.",
  REASON_REQUIRED: "Alasan wajib diisi minimal 5 karakter.",
  INVALID_RESELLER_TIER: "Tier Reseller Digiflazz tidak valid.",
  INVALID_DISCOUNT_MODE: "Skema harga Reseller Digiflazz tidak valid.",
  INVALID_DISCOUNT_VALUE: "Nominal diskon/fee melebihi batas yang diizinkan.",
  INVALID_DAILY_LIMIT: "Batas harian transaksi tidak valid.",
  INVALID_ADJUSTMENT_MODE: "Mode penyesuaian saldo tidak valid.",
  INVALID_AMOUNT: "Nominal saldo tidak valid atau melebihi batas Rp100.000.000 per penyesuaian.",
  INSUFFICIENT_BALANCE: "Saldo pengguna tidak mencukupi untuk pengurangan sebesar itu.",
  ADJUSTMENT_LIMIT_EXCEEDED: "Selisih penyesuaian saldo melebihi batas Rp100.000.000 per aksi.",
  INVALID_IDEMPOTENCY_KEY: "Kunci idempotensi tidak valid. Muat ulang dialog lalu coba lagi.",
};

function mapOwnerRpcError(err: { message?: string; code?: string } | null): string {
  if (!err) return "Permintaan gagal diproses.";
  if (err.code === "PGRST202") {
    return "Migrasi database manajemen reseller & saldo (20261210180000) belum diterapkan di Supabase aktif.";
  }
  const clean = (err.message ?? "").replace(/^.*?:\s*/, "").trim();
  for (const [code, msg] of Object.entries(OWNER_ERROR_MAP)) {
    if (clean.includes(code)) return msg;
  }
  console.error("[admin-user-management] RPC error:", { code: err.code, message: err.message });
  return "Perubahan gagal disimpan. Muat ulang halaman lalu coba lagi.";
}

/** Muat data saldo, toko, status 2 opsi reseller, dan ringkasan PPOB untuk halaman `/admin/pengguna`. */
export const enrichAdminUsers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        userIds: z.array(uuidSchema).max(60),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    const { assertPermission } = await import("./authz.server");
    try {
      await assertPermission(ctx, "users.view");
    } catch {
      return { ok: false as const, error: OWNER_ERROR_MAP.FORBIDDEN, items: [] as AdminUserEnrichment[] };
    }

    if (data.userIds.length === 0) {
      return { ok: true as const, schemaReady: true, items: [] as AdminUserEnrichment[] };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data: raw, error } = await sb.rpc("admin_users_enrichment", {
      _actor_id: ctx.userId,
      _user_ids: data.userIds,
    });

    if (error) {
      if (error.code === "PGRST202") {
        return { ok: true as const, schemaReady: false, items: [] as AdminUserEnrichment[] };
      }
      return { ok: false as const, error: mapOwnerRpcError(error), items: [] as AdminUserEnrichment[] };
    }

    const parsed = z.array(enrichmentRowSchema).safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false as const,
        error: "Format data saldo & reseller pengguna tidak sesuai.",
        items: [] as AdminUserEnrichment[],
      };
    }

    return { ok: true as const, schemaReady: true, items: parsed.data };
  });

/** Edit profil pengguna + 2 opsi Reseller (Produk Digital & Produk Digiflazz) khusus Owner (Super Admin). */
export const ownerUpdateUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => ownerUpdateUserSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    const { loadAccess } = await import("./authz.server");
    const access = await loadAccess(ctx);
    if (!access.isSuperAdmin) {
      return { ok: false as const, error: OWNER_ERROR_MAP.OWNER_ONLY };
    }

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "admin.seller.decision");
    if (limited) return { ok: false as const, error: limited.error };

    if (
      data.digiflazzDiscountMode === "percent" &&
      typeof data.digiflazzDiscountValue === "number" &&
      data.digiflazzDiscountValue > 100
    ) {
      return { ok: false as const, error: "Diskon persentase tidak boleh lebih dari 100%." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data: result, error } = await sb.rpc("admin_owner_update_user", {
      _actor_id: ctx.userId,
      _target_user_id: data.targetUserId,
      _full_name: data.fullName !== undefined ? data.fullName : null,
      _phone: data.phone !== undefined ? data.phone : null,
      _digital_reseller_enabled:
        data.digitalResellerEnabled !== undefined ? data.digitalResellerEnabled : null,
      _digital_reseller_note:
        data.digitalResellerNote !== undefined ? data.digitalResellerNote : null,
      _digiflazz_reseller_enabled:
        data.digiflazzResellerEnabled !== undefined ? data.digiflazzResellerEnabled : null,
      _digiflazz_tier: data.digiflazzTier ?? null,
      _digiflazz_discount_mode: data.digiflazzDiscountMode ?? null,
      _digiflazz_discount_value:
        data.digiflazzDiscountValue !== undefined ? data.digiflazzDiscountValue : null,
      _digiflazz_daily_limit_idr:
        data.digiflazzDailyLimitIdr !== undefined ? data.digiflazzDailyLimitIdr : null,
      _digiflazz_note: data.digiflazzNote !== undefined ? data.digiflazzNote : null,
      _reason: data.reason,
    });

    if (error) {
      return { ok: false as const, error: mapOwnerRpcError(error) };
    }

    const syncedStore = Boolean((result as { synced_active_store?: boolean } | null)?.synced_active_store);
    return {
      ok: true as const,
      message: syncedStore
        ? "Data pengguna, akses reseller, dan izin toko seller berhasil diperbarui."
        : "Data pengguna dan konfigurasi reseller berhasil diperbarui.",
    };
  });

/** Penyesuaian Saldo Ebrystore pengguna (ledger-only, idempoten, fail-closed) khusus Owner (Super Admin). */
export const ownerAdjustUserBalance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => ownerAdjustBalanceSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    const { loadAccess } = await import("./authz.server");
    const access = await loadAccess(ctx);
    if (!access.isSuperAdmin) {
      return { ok: false as const, error: OWNER_ERROR_MAP.OWNER_ONLY };
    }

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "admin.payment.decision");
    if (limited) return { ok: false as const, error: limited.error };

    const amountNum = Number.parseInt(data.amountIdr, 10);
    if (!Number.isSafeInteger(amountNum) || amountNum < 0 || amountNum > 100_000_000) {
      return { ok: false as const, error: OWNER_ERROR_MAP.INVALID_AMOUNT };
    }
    if ((data.mode === "credit" || data.mode === "debit") && amountNum <= 0) {
      return { ok: false as const, error: "Nominal penambahan/pengurangan harus lebih dari Rp0." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data: res, error } = await sb.rpc("admin_owner_adjust_user_balance", {
      _actor_id: ctx.userId,
      _target_user_id: data.targetUserId,
      _mode: data.mode,
      _amount: amountNum,
      _reason: data.reason,
      _idempotency_key: data.idempotencyKey,
      _notify_user: data.notifyUser,
    });

    if (error) {
      return { ok: false as const, error: mapOwnerRpcError(error) };
    }

    const payload = res as {
      unchanged?: boolean;
      duplicate?: boolean;
      direction?: string;
      delta_idr?: string;
      balance_after_idr?: string;
    } | null;

    if (payload?.unchanged) {
      return {
        ok: true as const,
        balanceAfterIdr: payload.balance_after_idr ?? String(amountNum),
        message: "Saldo pengguna sudah sama dengan nominal target (tidak ada mutasi).",
      };
    }

    const afterFormatted = Number(payload?.balance_after_idr ?? 0).toLocaleString("id-ID");
    return {
      ok: true as const,
      balanceAfterIdr: payload?.balance_after_idr ?? "0",
      message: payload?.duplicate
        ? `Penyesuaian saldo sudah tercatat sebelumnya. Saldo akhir: Rp${afterFormatted}.`
        : `Saldo pengguna berhasil diperbarui. Saldo terbaru: Rp${afterFormatted}.`,
    };
  });

const candidateUserSchema = z.object({
  userId: uuidSchema,
  fullName: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  balanceIdr: z.string(),
  digiflazzResellerEnabled: z.boolean(),
});

export type DigiflazzResellerCandidate = z.infer<typeof candidateUserSchema>;

/** Pencarian cepat pengguna untuk ditambahkan sebagai Reseller Digiflazz langsung dari Tab Reseller. */
export const searchUsersForDigiflazzReseller = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        query: z.string().trim().max(120).default(""),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    const { loadAccess } = await import("./authz.server");
    const access = await loadAccess(ctx);
    if (!access.isSuperAdmin) {
      return { ok: false as const, error: OWNER_ERROR_MAP.OWNER_ONLY, items: [] as DigiflazzResellerCandidate[] };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const clean = sanitizeSearchTerm(data.query);
    let q = sb
      .from("profiles")
      .select("id, full_name, email, phone")
      .order("created_at", { ascending: false })
      .limit(12);
    if (clean) {
      q = q.or(`email.ilike.%${clean}%,full_name.ilike.%${clean}%,phone.ilike.%${clean}%`);
    }
    const { data: profiles, error } = await q;
    if (error) {
      return {
        ok: false as const,
        error: "Gagal mencari pengguna.",
        items: [] as DigiflazzResellerCandidate[],
      };
    }

    const ids = (profiles ?? []).map((p: { id: string }) => p.id);
    const enrichMap = new Map<string, AdminUserEnrichment>();
    if (ids.length > 0) {
      const { data: enrichRaw } = await sb.rpc("admin_users_enrichment", {
        _actor_id: ctx.userId,
        _user_ids: ids,
      });
      const parsed = z.array(enrichmentRowSchema).safeParse(enrichRaw);
      if (parsed.success) {
        for (const row of parsed.data) enrichMap.set(row.user_id, row);
      }
    }

    const items: DigiflazzResellerCandidate[] = (profiles ?? []).map((p: any) => {
      const e = enrichMap.get(p.id);
      return {
        userId: p.id as string,
        fullName: (p.full_name as string | null) ?? null,
        email: (p.email as string | null) ?? null,
        phone: (p.phone as string | null) ?? null,
        balanceIdr: e?.balance_idr ?? "0",
        digiflazzResellerEnabled: Boolean(e?.digiflazz_reseller_enabled),
      };
    });

    return { ok: true as const, items };
  });
